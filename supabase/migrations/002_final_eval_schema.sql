-- ============================================================================
-- REFERBRIDGE — FINAL EVALUATION MIGRATION (002_final_eval_schema.sql)
-- STRICT ADD-ONLY MIGRATION: Preserves all existing tables, columns, and rows.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. EXTEND EXISTING TABLES (hospitals, profiles, referrals)
-- ----------------------------------------------------------------------------
ALTER TABLE public.hospitals ADD COLUMN IF NOT EXISTS picu_total INTEGER NOT NULL DEFAULT 10 CHECK (picu_total >= 0);
ALTER TABLE public.hospitals ADD COLUMN IF NOT EXISTS picu_available INTEGER NOT NULL DEFAULT 3 CHECK (picu_available >= 0);
ALTER TABLE public.hospitals ADD COLUMN IF NOT EXISTS trauma_total INTEGER NOT NULL DEFAULT 12 CHECK (trauma_total >= 0);
ALTER TABLE public.hospitals ADD COLUMN IF NOT EXISTS trauma_available INTEGER NOT NULL DEFAULT 4 CHECK (trauma_available >= 0);
ALTER TABLE public.hospitals ADD COLUMN IF NOT EXISTS emergency_total INTEGER NOT NULL DEFAULT 15 CHECK (emergency_total >= 0);
ALTER TABLE public.hospitals ADD COLUMN IF NOT EXISTS emergency_available INTEGER NOT NULL DEFAULT 5 CHECK (emergency_available >= 0);
ALTER TABLE public.hospitals ADD COLUMN IF NOT EXISTS is_demo_availability BOOLEAN NOT NULL DEFAULT true;

-- Allow 'driver' role in profiles
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('admin', 'hospital_staff', 'doctor', 'dispatcher', 'driver'));

-- Extend referrals with specialty, rejection reason, handoff ack, and full lifecycle statuses
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS required_specialty TEXT;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS acknowledged_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ;

ALTER TABLE public.referrals DROP CONSTRAINT IF EXISTS referrals_status_check;
ALTER TABLE public.referrals ADD CONSTRAINT referrals_status_check
  CHECK (status IN (
    'Draft', 'Submitted', 'Pending', 'Accepted', 'Rejected', 'Cancelled',
    'Ambulance Assigned', 'Patient Picked Up', 'In Transit', 'Arrived', 'Completed'
  ));

-- ----------------------------------------------------------------------------
-- 2. BED ALLOCATION HISTORY
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bed_allocations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    hospital_id UUID NOT NULL REFERENCES public.hospitals(id) ON DELETE CASCADE,
    department TEXT NOT NULL CHECK (department IN ('icu', 'picu', 'general', 'trauma', 'emergency', 'neonatology')),
    bed_unit TEXT NOT NULL,
    previous_status TEXT,
    new_status TEXT NOT NULL CHECK (new_status IN ('available', 'occupied', 'reserved')),
    patient_identifier TEXT,
    patient_name TEXT,
    performed_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_bed_allocations_hospital ON public.bed_allocations (hospital_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. PATIENT DOCUMENTS & DIGITAL HANDOFF ACCESS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.patient_documents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    referral_id UUID REFERENCES public.referrals(id) ON DELETE SET NULL,
    file_name TEXT NOT NULL,
    file_type TEXT,
    file_size INTEGER,
    storage_path TEXT NOT NULL,
    shared_with_hospital_id UUID REFERENCES public.hospitals(id) ON DELETE SET NULL,
    uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    acknowledged_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    acknowledged_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_patient_docs_patient ON public.patient_documents (patient_id);

-- ----------------------------------------------------------------------------
-- 4. DRIVERS & AMBULANCES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.drivers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    license_number TEXT UNIQUE,
    status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'on_duty', 'off_duty')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.ambulances (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    ambulance_code TEXT NOT NULL UNIQUE,
    vehicle_number TEXT NOT NULL UNIQUE,
    ambulance_type TEXT NOT NULL DEFAULT 'ALS' CHECK (ambulance_type IN ('ALS', 'BLS', 'Cardiac', 'Neonatal')),
    hospital_id UUID REFERENCES public.hospitals(id) ON DELETE SET NULL,
    driver_id UUID REFERENCES public.drivers(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'assigned', 'en_route', 'maintenance')),
    current_lat DOUBLE PRECISION,
    current_lng DOUBLE PRECISION,
    gps_active BOOLEAN NOT NULL DEFAULT false,
    last_location_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_ambulances_status ON public.ambulances (status);

-- ----------------------------------------------------------------------------
-- 5. PATIENT TRANSFERS & LIVE AMBULANCE GPS LOCATIONS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.transfers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    transfer_code TEXT NOT NULL UNIQUE,
    referral_id UUID NOT NULL REFERENCES public.referrals(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    sending_hospital_id UUID REFERENCES public.hospitals(id) ON DELETE SET NULL,
    receiving_hospital_id UUID REFERENCES public.hospitals(id) ON DELETE SET NULL,
    ambulance_id UUID REFERENCES public.ambulances(id) ON DELETE SET NULL,
    driver_id UUID REFERENCES public.drivers(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'Pending Dispatch' CHECK (
      status IN ('Pending Dispatch', 'Ambulance Assigned', 'Driver En Route', 'Patient Picked Up', 'In Transit', 'Arrived', 'Completed', 'Delayed')
    ),
    estimated_minutes INTEGER,
    remaining_distance_km DOUBLE PRECISION,
    pickup_at TIMESTAMPTZ,
    arrived_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    handoff_acknowledged BOOLEAN NOT NULL DEFAULT false,
    acknowledged_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_transfers_status ON public.transfers (status);
CREATE INDEX IF NOT EXISTS idx_transfers_referral ON public.transfers (referral_id);

CREATE TABLE IF NOT EXISTS public.ambulance_locations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    ambulance_id UUID NOT NULL REFERENCES public.ambulances(id) ON DELETE CASCADE,
    transfer_id UUID REFERENCES public.transfers(id) ON DELETE SET NULL,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    speed_kmh DOUBLE PRECISION,
    heading DOUBLE PRECISION,
    accuracy_meters DOUBLE PRECISION,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_amb_loc_ambulance ON public.ambulance_locations (ambulance_id, recorded_at DESC);

-- ----------------------------------------------------------------------------
-- 6. REAL-TIME NOTIFICATIONS, CHAT HISTORY & AUDIT LOGS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    hospital_id UUID REFERENCES public.hospitals(id) ON DELETE CASCADE,
    type TEXT NOT NULL DEFAULT 'info',
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT false,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_notifications_read ON public.notifications (is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS public.chat_history (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
    content TEXT NOT NULL,
    source_type TEXT DEFAULT 'ai_knowledge',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_chat_history_user ON public.chat_history (user_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    actor_email TEXT,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    details JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);

-- ----------------------------------------------------------------------------
-- 7. UPDATED_AT TRIGGERS
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS set_updated_at_drivers ON public.drivers;
CREATE TRIGGER set_updated_at_drivers BEFORE UPDATE ON public.drivers FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
DROP TRIGGER IF EXISTS set_updated_at_ambulances ON public.ambulances;
CREATE TRIGGER set_updated_at_ambulances BEFORE UPDATE ON public.ambulances FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
DROP TRIGGER IF EXISTS set_updated_at_transfers ON public.transfers;
CREATE TRIGGER set_updated_at_transfers BEFORE UPDATE ON public.transfers FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ----------------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY POLICIES
-- ----------------------------------------------------------------------------
ALTER TABLE public.bed_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ambulances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ambulance_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated read bed_allocations" ON public.bed_allocations FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated write bed_allocations" ON public.bed_allocations FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "Authenticated read patient_documents" ON public.patient_documents FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated write patient_documents" ON public.patient_documents FOR ALL TO authenticated USING (auth.uid() IS NOT NULL);

CREATE POLICY "Authenticated read drivers" ON public.drivers FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated write drivers" ON public.drivers FOR ALL TO authenticated USING (auth.uid() IS NOT NULL);

CREATE POLICY "Authenticated read ambulances" ON public.ambulances FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated write ambulances" ON public.ambulances FOR ALL TO authenticated USING (auth.uid() IS NOT NULL);

CREATE POLICY "Authenticated read transfers" ON public.transfers FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated write transfers" ON public.transfers FOR ALL TO authenticated USING (auth.uid() IS NOT NULL);

CREATE POLICY "Authenticated read ambulance_locations" ON public.ambulance_locations FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated write ambulance_locations" ON public.ambulance_locations FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "Authenticated read notifications" ON public.notifications FOR SELECT TO authenticated USING (user_id IS NULL OR user_id = auth.uid());
CREATE POLICY "Authenticated write notifications" ON public.notifications FOR ALL TO authenticated USING (auth.uid() IS NOT NULL);

CREATE POLICY "Users manage own chat_history" ON public.chat_history FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY "Authenticated read audit_logs" ON public.audit_logs FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated insert audit_logs" ON public.audit_logs FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);

-- ----------------------------------------------------------------------------
-- 9. SUPABASE REALTIME PUBLICATION
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.ambulances;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.ambulance_locations;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.transfers;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.hospitals;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- ----------------------------------------------------------------------------
-- 10. SEED DRIVERS & AMBULANCES
-- ----------------------------------------------------------------------------
INSERT INTO public.drivers (id, full_name, phone, license_number, status)
VALUES
  ('d1111111-1111-1111-1111-111111111111', 'Balwinder Singh', '+91 98140 55101', 'PB-65-DL-8821', 'on_duty'),
  ('d2222222-2222-2222-2222-222222222222', 'Ramesh Kumar', '+91 98761 55102', 'CH-01-DL-4410', 'available'),
  ('d3333333-3333-3333-3333-333333333333', 'Sukhdev Gill', '+91 98155 55103', 'HR-03-DL-9912', 'available')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.ambulances (id, ambulance_code, vehicle_number, ambulance_type, hospital_id, driver_id, status, current_lat, current_lng, gps_active)
VALUES
  ('a1111111-1111-1111-1111-111111111111', 'AMB-101', 'CH-01-GA-1081', 'Cardiac', 'c1111111-1111-1111-1111-111111111111', 'd1111111-1111-1111-1111-111111111111', 'assigned', 30.7333, 76.7794, false),
  ('a2222222-2222-2222-2222-222222222222', 'AMB-102', 'PB-65-G-2044', 'ALS', 'c3333333-3333-3333-3333-333333333333', 'd2222222-2222-2222-2222-222222222222', 'available', 30.7012, 76.7342, false),
  ('a3333333-3333-3333-3333-333333333333', 'AMB-103', 'HR-03-GV-9012', 'BLS', 'c5555555-5555-5555-5555-555555555555', 'd3333333-3333-3333-3333-333333333333', 'available', 30.6956, 76.8546, false)
ON CONFLICT (id) DO NOTHING;
