-- ============================================================================
-- REFERBRIDGE DATABASE  |  File 1 of 4  |  SCHEMA (tables, indexes, triggers)
-- Engine : PostgreSQL (Supabase)           Safe to re-run (idempotent)
-- This file is a consolidated copy of supabase/schema.sql +
-- supabase/migrations/002_final_eval_schema.sql. Originals are NOT modified.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ---------------------------------------------------------------------------
-- 1. HOSPITALS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hospitals (
    id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name                 TEXT NOT NULL,
    category             TEXT NOT NULL DEFAULT 'Private' CHECK (category IN ('Government','Private')),
    city                 TEXT NOT NULL CHECK (city IN ('Chandigarh','Mohali','Panchkula','Zirakpur')),
    district             TEXT,
    address              TEXT NOT NULL,
    latitude             DOUBLE PRECISION,
    longitude            DOUBLE PRECISION,
    phone                TEXT,
    website              TEXT,
    specialties          TEXT[] DEFAULT '{}',
    total_beds           INTEGER NOT NULL DEFAULT 0 CHECK (total_beds >= 0),
    available_beds       INTEGER NOT NULL DEFAULT 0 CHECK (available_beds >= 0),
    icu_beds_available   INTEGER NOT NULL DEFAULT 0 CHECK (icu_beds_available >= 0),
    picu_total           INTEGER NOT NULL DEFAULT 10 CHECK (picu_total >= 0),
    picu_available       INTEGER NOT NULL DEFAULT 3  CHECK (picu_available >= 0),
    trauma_total         INTEGER NOT NULL DEFAULT 12 CHECK (trauma_total >= 0),
    trauma_available     INTEGER NOT NULL DEFAULT 4  CHECK (trauma_available >= 0),
    emergency_total      INTEGER NOT NULL DEFAULT 15 CHECK (emergency_total >= 0),
    emergency_available  INTEGER NOT NULL DEFAULT 5  CHECK (emergency_available >= 0),
    emergency_services   BOOLEAN NOT NULL DEFAULT false,
    verification_status  TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending','verified','unverified')),
    is_active            BOOLEAN NOT NULL DEFAULT true,
    is_demo_availability BOOLEAN NOT NULL DEFAULT true,
    data_source          TEXT,
    last_verified_at     TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_hospitals_name     ON public.hospitals (name);
CREATE INDEX IF NOT EXISTS idx_hospitals_city     ON public.hospitals (city);
CREATE INDEX IF NOT EXISTS idx_hospitals_category ON public.hospitals (category);
CREATE INDEX IF NOT EXISTS idx_hospitals_active   ON public.hospitals (is_active);

-- ---------------------------------------------------------------------------
-- 2. PROFILES  (1-to-1 with Supabase auth.users)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
    id                      UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    display_name            TEXT,
    email                   TEXT,
    role                    TEXT NOT NULL DEFAULT 'hospital_staff'
                            CHECK (role IN ('admin','hospital_staff','doctor','dispatcher','driver')),
    hospital_id             UUID REFERENCES public.hospitals(id) ON DELETE SET NULL,
    account_approval_status TEXT NOT NULL DEFAULT 'approved'
                            CHECK (account_approval_status IN ('pending','approved','rejected')),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_profiles_hospital ON public.profiles (hospital_id);

-- ---------------------------------------------------------------------------
-- 3. PATIENTS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.patients (
    id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_identifier TEXT NOT NULL UNIQUE,
    full_name          TEXT NOT NULL,
    age                INTEGER CHECK (age >= 0 AND age <= 130),
    gender             TEXT CHECK (gender IN ('Male','Female','Other')),
    contact_number     TEXT,
    primary_condition  TEXT NOT NULL,
    medical_history    TEXT,
    created_by         UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_patients_identifier ON public.patients (patient_identifier);

-- ---------------------------------------------------------------------------
-- 4. REFERRALS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.referrals (
    id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    referral_code         TEXT NOT NULL UNIQUE,
    patient_id            UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    sending_hospital_id   UUID REFERENCES public.hospitals(id) ON DELETE SET NULL,
    receiving_hospital_id UUID REFERENCES public.hospitals(id) ON DELETE SET NULL,
    referral_reason       TEXT NOT NULL,
    urgency               TEXT NOT NULL DEFAULT 'High' CHECK (urgency IN ('Critical','High','Moderate','Low')),
    clinical_notes        TEXT,
    required_specialty    TEXT,
    rejection_reason      TEXT,
    status                TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN (
                              'Draft','Submitted','Pending','Accepted','Rejected','Cancelled',
                              'Ambulance Assigned','Patient Picked Up','In Transit','Arrived','Completed')),
    created_by            UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    acknowledged_by       UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    acknowledged_at       TIMESTAMPTZ,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_referrals_patient   ON public.referrals (patient_id);
CREATE INDEX IF NOT EXISTS idx_referrals_status    ON public.referrals (status);
CREATE INDEX IF NOT EXISTS idx_referrals_hospitals ON public.referrals (sending_hospital_id, receiving_hospital_id);

-- ---------------------------------------------------------------------------
-- 5. BED ALLOCATIONS (history of bed status changes)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bed_allocations (
    id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    hospital_id        UUID NOT NULL REFERENCES public.hospitals(id) ON DELETE CASCADE,
    department         TEXT NOT NULL CHECK (department IN ('icu','picu','general','trauma','emergency','neonatology')),
    bed_unit           TEXT NOT NULL,
    previous_status    TEXT,
    new_status         TEXT NOT NULL CHECK (new_status IN ('available','occupied','reserved')),
    patient_identifier TEXT,
    patient_name       TEXT,
    performed_by       TEXT,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_bed_allocations_hospital ON public.bed_allocations (hospital_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 6. PATIENT DOCUMENTS (digital handoff)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.patient_documents (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_id              UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    referral_id             UUID REFERENCES public.referrals(id) ON DELETE SET NULL,
    file_name               TEXT NOT NULL,
    file_type               TEXT,
    file_size               INTEGER,
    storage_path            TEXT NOT NULL,
    shared_with_hospital_id UUID REFERENCES public.hospitals(id) ON DELETE SET NULL,
    uploaded_by             UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    acknowledged_by         UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    acknowledged_at         TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_patient_docs_patient ON public.patient_documents (patient_id);

-- ---------------------------------------------------------------------------
-- 7. DRIVERS & AMBULANCES
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.drivers (
    id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id        UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    full_name      TEXT NOT NULL,
    phone          TEXT NOT NULL,
    license_number TEXT UNIQUE,
    status         TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','on_duty','off_duty')),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.ambulances (
    id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    ambulance_code   TEXT NOT NULL UNIQUE,
    vehicle_number   TEXT NOT NULL UNIQUE,
    ambulance_type   TEXT NOT NULL DEFAULT 'ALS' CHECK (ambulance_type IN ('ALS','BLS','Cardiac','Neonatal')),
    hospital_id      UUID REFERENCES public.hospitals(id) ON DELETE SET NULL,
    driver_id        UUID REFERENCES public.drivers(id) ON DELETE SET NULL,
    status           TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','assigned','en_route','maintenance')),
    current_lat      DOUBLE PRECISION,
    current_lng      DOUBLE PRECISION,
    gps_active       BOOLEAN NOT NULL DEFAULT false,
    last_location_at TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_ambulances_status ON public.ambulances (status);

-- ---------------------------------------------------------------------------
-- 8. TRANSFERS & LIVE GPS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.transfers (
    id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    transfer_code         TEXT NOT NULL UNIQUE,
    referral_id           UUID NOT NULL REFERENCES public.referrals(id) ON DELETE CASCADE,
    patient_id            UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    sending_hospital_id   UUID REFERENCES public.hospitals(id) ON DELETE SET NULL,
    receiving_hospital_id UUID REFERENCES public.hospitals(id) ON DELETE SET NULL,
    ambulance_id          UUID REFERENCES public.ambulances(id) ON DELETE SET NULL,
    driver_id             UUID REFERENCES public.drivers(id) ON DELETE SET NULL,
    status                TEXT NOT NULL DEFAULT 'Pending Dispatch' CHECK (status IN (
                              'Pending Dispatch','Ambulance Assigned','Driver En Route','Patient Picked Up',
                              'In Transit','Arrived','Completed','Delayed')),
    estimated_minutes     INTEGER,
    remaining_distance_km DOUBLE PRECISION,
    pickup_at             TIMESTAMPTZ,
    arrived_at            TIMESTAMPTZ,
    completed_at          TIMESTAMPTZ,
    handoff_acknowledged  BOOLEAN NOT NULL DEFAULT false,
    acknowledged_by       UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_transfers_status   ON public.transfers (status);
CREATE INDEX IF NOT EXISTS idx_transfers_referral ON public.transfers (referral_id);

CREATE TABLE IF NOT EXISTS public.ambulance_locations (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    ambulance_id    UUID NOT NULL REFERENCES public.ambulances(id) ON DELETE CASCADE,
    transfer_id     UUID REFERENCES public.transfers(id) ON DELETE SET NULL,
    latitude        DOUBLE PRECISION NOT NULL,
    longitude       DOUBLE PRECISION NOT NULL,
    speed_kmh       DOUBLE PRECISION,
    heading         DOUBLE PRECISION,
    accuracy_meters DOUBLE PRECISION,
    recorded_at     TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_amb_loc_ambulance ON public.ambulance_locations (ambulance_id, recorded_at DESC);

-- ---------------------------------------------------------------------------
-- 9. NOTIFICATIONS, CHAT HISTORY, AUDIT LOGS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id     UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    hospital_id UUID REFERENCES public.hospitals(id) ON DELETE CASCADE,
    type        TEXT NOT NULL DEFAULT 'info',
    title       TEXT NOT NULL,
    message     TEXT NOT NULL,
    is_read     BOOLEAN NOT NULL DEFAULT false,
    metadata    JSONB DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_notifications_read ON public.notifications (is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS public.chat_history (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id     UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    role        TEXT NOT NULL CHECK (role IN ('user','assistant','system')),
    content     TEXT NOT NULL,
    source_type TEXT DEFAULT 'ai_knowledge',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_chat_history_user ON public.chat_history (user_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.audit_logs (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id     UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    actor_email TEXT,
    action      TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id   TEXT,
    details     JSONB DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);

-- ---------------------------------------------------------------------------
-- 10. TRIGGERS: auto updated_at  +  auto profile on signup
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = timezone('utc'::text, now());
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['hospitals','profiles','patients','referrals','drivers','ambulances','transfers']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS set_updated_at_%1$s ON public.%1$s', t);
    EXECUTE format('CREATE TRIGGER set_updated_at_%1$s BEFORE UPDATE ON public.%1$s
                    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at()', t);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.profiles (id, display_name, email, role, account_approval_status)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email, '@', 1)),
        NEW.email,
        COALESCE(NEW.raw_user_meta_data->>'role', 'hospital_staff'),
        'approved'
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
-- ============================================================================
-- REFERBRIDGE DATABASE  |  File 2 of 4  |  SECURITY (RLS policies, storage, realtime)
-- Safe to re-run: every policy is dropped first.  Same rules as the original
-- schema.sql + 002 migration (nothing stricter, so the website behaves the same).
-- ============================================================================

ALTER TABLE public.hospitals           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referrals           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bed_allocations     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_documents   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drivers             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ambulances          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transfers           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ambulance_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_history        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs          ENABLE ROW LEVEL SECURITY;

-- Hospitals ------------------------------------------------------------------
DROP POLICY IF EXISTS "Allow public read on active hospitals" ON public.hospitals;
CREATE POLICY "Allow public read on active hospitals" ON public.hospitals FOR SELECT
  USING (is_active = true AND city IN ('Chandigarh','Mohali','Panchkula','Zirakpur'));
DROP POLICY IF EXISTS "Allow authenticated staff to insert hospitals" ON public.hospitals;
CREATE POLICY "Allow authenticated staff to insert hospitals" ON public.hospitals FOR INSERT TO authenticated
  WITH CHECK (city IN ('Chandigarh','Mohali','Panchkula','Zirakpur'));
DROP POLICY IF EXISTS "Allow authenticated staff to update hospitals" ON public.hospitals;
CREATE POLICY "Allow authenticated staff to update hospitals" ON public.hospitals FOR UPDATE TO authenticated USING (true);

-- Profiles -------------------------------------------------------------------
DROP POLICY IF EXISTS "Allow users to view profiles" ON public.profiles;
CREATE POLICY "Allow users to view profiles" ON public.profiles FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Allow users to update own profile" ON public.profiles;
CREATE POLICY "Allow users to update own profile" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id);

-- Patients -------------------------------------------------------------------
DROP POLICY IF EXISTS "Allow authenticated staff to view patients" ON public.patients;
CREATE POLICY "Allow authenticated staff to view patients" ON public.patients FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Allow authenticated staff to create patients" ON public.patients;
CREATE POLICY "Allow authenticated staff to create patients" ON public.patients FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS "Allow authenticated staff to update patients" ON public.patients;
CREATE POLICY "Allow authenticated staff to update patients" ON public.patients FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL);

-- Referrals ------------------------------------------------------------------
DROP POLICY IF EXISTS "Allow authenticated staff to view referrals" ON public.referrals;
CREATE POLICY "Allow authenticated staff to view referrals" ON public.referrals FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Allow authenticated staff to create referrals" ON public.referrals;
CREATE POLICY "Allow authenticated staff to create referrals" ON public.referrals FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS "Allow authenticated staff to update referrals" ON public.referrals;
CREATE POLICY "Allow authenticated staff to update referrals" ON public.referrals FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL);

-- Operational tables (read for all staff, write for any signed-in user) ----------
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['patient_documents','drivers','ambulances','transfers']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Authenticated read %1$s" ON public.%1$s', t);
    EXECUTE format('CREATE POLICY "Authenticated read %1$s" ON public.%1$s FOR SELECT TO authenticated USING (true)', t);
    EXECUTE format('DROP POLICY IF EXISTS "Authenticated write %1$s" ON public.%1$s', t);
    EXECUTE format('CREATE POLICY "Authenticated write %1$s" ON public.%1$s FOR ALL TO authenticated USING (auth.uid() IS NOT NULL)', t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "Authenticated read bed_allocations" ON public.bed_allocations;
CREATE POLICY "Authenticated read bed_allocations" ON public.bed_allocations FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Authenticated write bed_allocations" ON public.bed_allocations;
CREATE POLICY "Authenticated write bed_allocations" ON public.bed_allocations FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Authenticated read ambulance_locations" ON public.ambulance_locations;
CREATE POLICY "Authenticated read ambulance_locations" ON public.ambulance_locations FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Authenticated write ambulance_locations" ON public.ambulance_locations;
CREATE POLICY "Authenticated write ambulance_locations" ON public.ambulance_locations FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Authenticated read notifications" ON public.notifications;
CREATE POLICY "Authenticated read notifications" ON public.notifications FOR SELECT TO authenticated USING (user_id IS NULL OR user_id = auth.uid());
DROP POLICY IF EXISTS "Authenticated write notifications" ON public.notifications;
CREATE POLICY "Authenticated write notifications" ON public.notifications FOR ALL TO authenticated USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Users manage own chat_history" ON public.chat_history;
CREATE POLICY "Users manage own chat_history" ON public.chat_history FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Authenticated read audit_logs" ON public.audit_logs;
CREATE POLICY "Authenticated read audit_logs" ON public.audit_logs FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Authenticated insert audit_logs" ON public.audit_logs;
CREATE POLICY "Authenticated insert audit_logs" ON public.audit_logs FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);

-- Realtime (live ambulance GPS, notifications) -------------------------------
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['ambulances','ambulance_locations','transfers','notifications','hospitals']
  LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    EXCEPTION WHEN OTHERS THEN NULL;  -- already added / publication missing
    END;
  END LOOP;
END $$;

-- Storage bucket used by handoffService.js ('patient-documents') ---------------
DO $$
BEGIN
  INSERT INTO storage.buckets (id, name, public)
  VALUES ('patient-documents', 'patient-documents', true)
  ON CONFLICT (id) DO NOTHING;

  DROP POLICY IF EXISTS "patient-documents authenticated upload" ON storage.objects;
  CREATE POLICY "patient-documents authenticated upload" ON storage.objects
    FOR INSERT TO authenticated WITH CHECK (bucket_id = 'patient-documents');
  DROP POLICY IF EXISTS "patient-documents public read" ON storage.objects;
  CREATE POLICY "patient-documents public read" ON storage.objects
    FOR SELECT USING (bucket_id = 'patient-documents');
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Storage bucket step skipped: %', SQLERRM;
END $$;
-- ============================================================================
-- REFERBRIDGE DATABASE  |  File 3 of 4  |  SEED / SAMPLE DATA
-- Safe to re-run (ON CONFLICT ... DO NOTHING / DO UPDATE).
-- NOTE: the original supabase/schema.sql used patient ids starting with "p" and
-- referral ids starting with "r" - those are NOT valid UUIDs in PostgreSQL and
-- make the insert fail. Valid hex ids (b..., e...) are used here instead.
-- ============================================================================

-- 1. HOSPITALS (Tricity: Chandigarh / Mohali / Panchkula / Zirakpur) ----------
INSERT INTO public.hospitals (id, name, category, city, district, address, latitude, longitude, phone, website, specialties, total_beds, available_beds, icu_beds_available, emergency_services, verification_status, is_active, data_source, last_verified_at)
VALUES
  ('c1111111-1111-1111-1111-111111111111','PGIMER Chandigarh','Government','Chandigarh','Chandigarh UT','Sector 12, Chandigarh - 160012',30.7673,76.7770,'0172-2746018','https://pgimer.edu.in',ARRAY['Multi-Specialty','Trauma Center','Neurology','Cardiology','Oncology','Research'],1900,12,0,true,'verified',true,'pgimer.edu.in (official)','2025-01-01'),
  ('c2222222-2222-2222-2222-222222222222','GMCH Sector 32','Government','Chandigarh','Chandigarh UT','Sector 32-B, Chandigarh - 160047',30.7095,76.7725,'0172-2601023','https://gmch.gov.in',ARRAY['General Surgery','Emergency Medicine','Burn Unit','Orthopaedics'],900,45,2,true,'verified',true,'gmch.gov.in (official)','2025-01-01'),
  ('c3333333-3333-3333-3333-333333333333','Fortis Hospital Chandigarh','Private','Chandigarh','Chandigarh UT','Sector 62, Phase VIII, Mohali - 160062',30.7012,76.7342,'0172-4692222','https://fortishealthcare.com',ARRAY['Cardiology','Oncology','Neurosciences','Orthopaedics','Emergency Care'],262,24,6,true,'verified',true,'fortishealthcare.com (official)','2025-01-01'),
  ('c4444444-4444-4444-4444-444444444444','Civil Hospital Mohali','Government','Mohali','SAS Nagar','Phase 6, SAS Nagar, Mohali - 160055',30.7135,76.7160,'0172-2228010',null,ARRAY['General Medicine','Emergency','Maternity','Paediatrics'],200,18,2,true,'verified',true,'Punjab Health Dept','2025-01-01'),
  ('c5555555-5555-5555-5555-555555555555','Civil Hospital Panchkula','Government','Panchkula','Panchkula','Sector 6, Panchkula, Haryana - 134109',30.6956,76.8546,'0172-2560073',null,ARRAY['General Medicine','Emergency','Maternity','Paediatrics'],300,20,0,true,'verified',true,'Haryana Health Dept','2025-01-01'),
  ('c6666666-6666-6666-6666-666666666666','Lifeline Hospital Zirakpur','Private','Zirakpur','SAS Nagar','VIP Road, Zirakpur, Punjab - 140603',30.6425,76.8180,'+91 99150 99887',null,ARRAY['Trauma','Orthopaedics','Critical Care','General Surgery'],210,38,9,true,'verified',true,'Local Verification (2024)','2024-12-01'),
  ('c7777777-7777-7777-7777-777777777777','Max Super Speciality Hospital Chandigarh','Private','Chandigarh','Chandigarh UT','Industrial Area Ph-1, Chandigarh - 160002',30.7059,76.8037,'0172-6650000','https://maxhealthcare.in',ARRAY['Cardiology','Cancer Care','Neurology','Renal Sciences'],200,19,4,true,'verified',true,'maxhealthcare.in (official)','2025-01-01'),
  ('c8888888-8888-8888-8888-888888888888','Alchemist Hospital','Private','Mohali','SAS Nagar','Sector 21-A, SAS Nagar, Mohali - 160022',30.6980,76.7320,'0172-5095001','https://alchemisthospitals.com',ARRAY['Cardiology','Neurology','Vascular Surgery','Orthopaedics'],250,12,3,true,'verified',true,'alchemisthospitals.com (official)','2025-01-01'),
  ('c9999999-9999-9999-9999-999999999908','Alchemist Hospitals Panchkula','Private','Panchkula','Panchkula','Sector 21, Panchkula, Haryana - 134112',30.6865,76.8530,'+91 172-5095001','https://alchemisthospitals.com',ARRAY['Neurology','Cardiology','Stroke Center','ICU'],90,7,2,true,'verified',true,'alchemisthospitals.com (official)','2025-01-01'),
  ('c9999999-9999-9999-9999-999999999909','Paras Hospital Panchkula','Private','Panchkula','Panchkula','Sector 23-A, Panchkula, Haryana - 134112',30.6910,76.8600,'1800-1030-000','https://parashospitals.com',ARRAY['Emergency Care','Cardiology','Cancer Care','Neurosciences'],250,18,5,true,'verified',true,'parashospitals.com (official)','2025-01-01'),
  ('c9999999-9999-9999-9999-999999999912','Mukat Hospital Zirakpur','Private','Zirakpur','SAS Nagar','NH-22, Dhakoli, Zirakpur - 140603',30.6360,76.8120,'0172-4030000','https://mukathospital.com',ARRAY['Emergency','Trauma','Orthopaedics','Obstetrics'],175,25,4,true,'verified',true,'mukathospital.com (official)','2025-01-01'),
  ('c9999999-9999-9999-9999-999999999903','Ivy Hospital Mohali','Private','Mohali','SAS Nagar','Sector 71, Mohali - 160071',30.6936,76.7217,'0172-5200000','https://ivyhospitals.com',ARRAY['Cardiac Surgery','Neurosurgery','Orthopaedics','Urology'],200,15,5,true,'verified',true,'ivyhospitals.com (official)','2025-01-01')
ON CONFLICT (id) DO UPDATE SET
  category = EXCLUDED.category,
  city = EXCLUDED.city,
  district = EXCLUDED.district,
  website = EXCLUDED.website,
  emergency_services = EXCLUDED.emergency_services,
  verification_status = EXCLUDED.verification_status;

-- 2. PATIENTS ------------------------------------------------------------------
INSERT INTO public.patients (id, patient_identifier, full_name, age, gender, contact_number, primary_condition, medical_history)
VALUES
  ('b1111111-1111-1111-1111-111111111111','PT-2291','Harpreet Singh',54,'Male','+91 98721 11001','Acute Myocardial Infarction','Hypertension, Type 2 Diabetes'),
  ('b2222222-2222-2222-2222-222222222222','PT-2292','Rajesh Sharma',29,'Male','+91 98144 22002','Compound Femur Fracture','No prior surgeries'),
  ('b3333333-3333-3333-3333-333333333333','PT-2293','Kamla Devi',67,'Female','+91 98881 33003','Suspected Ischemic Stroke','Atrial Fibrillation, Stent in 2021'),
  ('b4444444-4444-4444-4444-444444444444','PT-2294','Baby Ananya',8,'Female','+91 99151 44004','Severe Dehydration','Recent viral gastroenteritis'),
  ('b5555555-5555-5555-5555-555555555555','PT-2295','Manish Verma',41,'Male','+91 98555 55005','Acute Appendicitis','No known allergies')
ON CONFLICT (id) DO NOTHING;

-- 3. REFERRALS -----------------------------------------------------------------
INSERT INTO public.referrals (id, referral_code, patient_id, sending_hospital_id, receiving_hospital_id, referral_reason, urgency, clinical_notes, required_specialty, rejection_reason, status)
VALUES
  ('e1111111-1111-1111-1111-111111111111','REQ-101','b1111111-1111-1111-1111-111111111111','c3333333-3333-3333-3333-333333333333','c1111111-1111-1111-1111-111111111111','Emergency Cath Lab transfer needed','Critical','STEMI on ECG. Nitroglycerin started.','Cardiology',NULL,'Accepted'),
  ('e2222222-2222-2222-2222-222222222222','REQ-102','b2222222-2222-2222-2222-222222222222','c4444444-4444-4444-4444-444444444444','c2222222-2222-2222-2222-222222222222','Complex orthopedic trauma surgery','High','Stabilized with traction. ORIF required.','Orthopaedics','No OT slot available today','Rejected'),
  ('e3333333-3333-3333-3333-333333333333','REQ-103','b3333333-3333-3333-3333-333333333333','c5555555-5555-5555-5555-555555555555','c3333333-3333-3333-3333-333333333333','Stroke center evaluation & tPA','Critical','Onset 90 minutes ago. NIHSS 14.','Neurology',NULL,'Pending'),
  ('e4444444-4444-4444-4444-444444444444','REQ-104','b4444444-4444-4444-4444-444444444444','c6666666-6666-6666-6666-666666666666','c4444444-4444-4444-4444-444444444444','Pediatric ICU bed reservation','Moderate','Severe electrolyte imbalance.','Paediatrics',NULL,'Pending'),
  ('e5555555-5555-5555-5555-555555555555','REQ-105','b5555555-5555-5555-5555-555555555555','c7777777-7777-7777-7777-777777777777','c6666666-6666-6666-6666-666666666666','Emergency appendectomy transfer','High','Ultrasound confirmed appendicitis.','General Surgery',NULL,'Pending')
ON CONFLICT (id) DO NOTHING;

-- 4. DRIVERS & AMBULANCES ------------------------------------------------------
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

-- 5. TRANSFER (for the accepted referral REQ-101) + live GPS trail --------------
INSERT INTO public.transfers (id, transfer_code, referral_id, patient_id, sending_hospital_id, receiving_hospital_id, ambulance_id, driver_id, status, estimated_minutes, remaining_distance_km)
VALUES
  ('f1111111-1111-1111-1111-111111111111','TRF-501','e1111111-1111-1111-1111-111111111111','b1111111-1111-1111-1111-111111111111','c3333333-3333-3333-3333-333333333333','c1111111-1111-1111-1111-111111111111','a1111111-1111-1111-1111-111111111111','d1111111-1111-1111-1111-111111111111','In Transit',14,6.8)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.ambulance_locations (id, ambulance_id, transfer_id, latitude, longitude, speed_kmh, heading, accuracy_meters, recorded_at)
VALUES
  ('aa000001-0000-0000-0000-000000000001','a1111111-1111-1111-1111-111111111111','f1111111-1111-1111-1111-111111111111',30.7012,76.7342,48,95,8, now() - interval '6 minutes'),
  ('aa000001-0000-0000-0000-000000000002','a1111111-1111-1111-1111-111111111111','f1111111-1111-1111-1111-111111111111',30.7150,76.7520,52,80,6, now() - interval '3 minutes'),
  ('aa000001-0000-0000-0000-000000000003','a1111111-1111-1111-1111-111111111111','f1111111-1111-1111-1111-111111111111',30.7333,76.7794,41,70,7, now())
ON CONFLICT (id) DO NOTHING;

-- 6. BED ALLOCATION HISTORY -----------------------------------------------------
INSERT INTO public.bed_allocations (id, hospital_id, department, bed_unit, previous_status, new_status, patient_identifier, patient_name, performed_by)
VALUES
  ('bb000001-0000-0000-0000-000000000001','c1111111-1111-1111-1111-111111111111','icu','ICU-04','available','occupied','PT-2291','Harpreet Singh','admin@referbridge.com'),
  ('bb000001-0000-0000-0000-000000000002','c3333333-3333-3333-3333-333333333333','icu','ICU-02','occupied','available',NULL,NULL,'staff@referbridge.com'),
  ('bb000001-0000-0000-0000-000000000003','c4444444-4444-4444-4444-444444444444','picu','PICU-01','available','reserved','PT-2294','Baby Ananya','staff@referbridge.com'),
  ('bb000001-0000-0000-0000-000000000004','c6666666-6666-6666-6666-666666666666','general','GEN-12','available','reserved','PT-2295','Manish Verma','staff@referbridge.com')
ON CONFLICT (id) DO NOTHING;

-- 7. DIGITAL HANDOFF DOCUMENTS --------------------------------------------------
INSERT INTO public.patient_documents (id, patient_id, referral_id, file_name, file_type, file_size, storage_path, shared_with_hospital_id, acknowledged_at)
VALUES
  ('dc000001-0000-0000-0000-000000000001','b1111111-1111-1111-1111-111111111111','e1111111-1111-1111-1111-111111111111','ECG_Report_PT2291.pdf','application/pdf',182340,'patients/b1111111/ECG_Report_PT2291.pdf','c1111111-1111-1111-1111-111111111111',now()),
  ('dc000001-0000-0000-0000-000000000002','b3333333-3333-3333-3333-333333333333','e3333333-3333-3333-3333-333333333333','CT_Head_PT2293.pdf','application/pdf',524288,'patients/b3333333/CT_Head_PT2293.pdf','c3333333-3333-3333-3333-333333333333',NULL)
ON CONFLICT (id) DO NOTHING;

-- 8. NOTIFICATIONS & AUDIT LOGS --------------------------------------------------
INSERT INTO public.notifications (id, hospital_id, type, title, message, is_read, metadata)
VALUES
  ('a0000001-0000-0000-0000-000000000001','c1111111-1111-1111-1111-111111111111','referral','New critical referral','REQ-101 (STEMI) accepted - ambulance AMB-101 dispatched.',false,'{"referral_code":"REQ-101"}'),
  ('a0000001-0000-0000-0000-000000000002','c3333333-3333-3333-3333-333333333333','referral','Referral awaiting response','REQ-103 (Stroke) is pending your decision.',false,'{"referral_code":"REQ-103"}'),
  ('a0000001-0000-0000-0000-000000000003','c2222222-2222-2222-2222-222222222222','referral','Referral rejected','REQ-102 was rejected: no OT slot available.',true,'{"referral_code":"REQ-102"}')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.audit_logs (id, actor_email, action, entity_type, entity_id, details)
VALUES
  ('a1000001-0000-0000-0000-000000000001','staff@referbridge.com','UPLOAD_DOCUMENT','patient','b1111111-1111-1111-1111-111111111111','{"fileName":"ECG_Report_PT2291.pdf"}'),
  ('a1000001-0000-0000-0000-000000000002','admin@referbridge.com','ACKNOWLEDGE_HANDOFF','patient','b1111111-1111-1111-1111-111111111111','{"hospital":"PGIMER Chandigarh"}')
ON CONFLICT (id) DO NOTHING;
