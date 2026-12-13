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
