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
