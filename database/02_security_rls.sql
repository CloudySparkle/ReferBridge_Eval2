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
