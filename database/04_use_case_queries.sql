-- ============================================================================
-- REFERBRIDGE DATABASE  |  File 4 of 4  |  USE-CASE QUERIES (for documentation)
-- Run AFTER files 01-03. Each query was executed and verified on PostgreSQL.
-- UC8 / UC9 modify data (UC9 can only be run once because REQ-201 is unique).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- UC1: View available hospitals in a city
-- Problem : A coordinator wants to see all active hospitals in Mohali with free beds so that a patient can be directed to the nearest facility with capacity.
-- Concept : Filtering (WHERE) and sorting (ORDER BY)
-- ---------------------------------------------------------------------------
SELECT name, category, city, total_beds, available_beds, icu_beds_available
FROM public.hospitals
WHERE city = 'Mohali' AND is_active = true AND available_beds > 0
ORDER BY available_beds DESC;

-- ---------------------------------------------------------------------------
-- UC2: AI Smart Match - find a cardiology hospital with ICU capacity
-- Problem : For a critical cardiac patient, list verified emergency hospitals that offer Cardiology and have at least one ICU bed free, best capacity first.
-- Concept : Array search (ANY), multiple conditions
-- ---------------------------------------------------------------------------
SELECT name, city, icu_beds_available, available_beds
FROM public.hospitals
WHERE 'Cardiology' = ANY(specialties)
  AND emergency_services = true
  AND verification_status = 'verified'
  AND icu_beds_available > 0
ORDER BY icu_beds_available DESC, available_beds DESC;

-- ---------------------------------------------------------------------------
-- UC3: Referral register with patient and hospital details
-- Problem : Show every referral together with the patient name, condition, the sending hospital and the receiving hospital.
-- Concept : Multi-table JOIN (INNER and LEFT)
-- ---------------------------------------------------------------------------
SELECT r.referral_code, p.full_name AS patient, p.primary_condition,
       sh.name AS sending_hospital, rh.name AS receiving_hospital,
       r.urgency, r.status
FROM public.referrals r
JOIN public.patients  p  ON p.id  = r.patient_id
LEFT JOIN public.hospitals sh ON sh.id = r.sending_hospital_id
LEFT JOIN public.hospitals rh ON rh.id = r.receiving_hospital_id
ORDER BY r.referral_code;

-- ---------------------------------------------------------------------------
-- UC4: Priority queue of pending referrals
-- Problem : The receiving hospital needs its pending referrals sorted so that Critical cases appear first, then High, Moderate and Low.
-- Concept : CASE expression for custom ordering
-- ---------------------------------------------------------------------------
SELECT r.referral_code, p.full_name AS patient, r.urgency, r.referral_reason,
       rh.name AS receiving_hospital
FROM public.referrals r
JOIN public.patients  p  ON p.id  = r.patient_id
JOIN public.hospitals rh ON rh.id = r.receiving_hospital_id
WHERE r.status = 'Pending'
ORDER BY CASE r.urgency
           WHEN 'Critical' THEN 1 WHEN 'High' THEN 2
           WHEN 'Moderate' THEN 3 ELSE 4 END,
         r.created_at;

-- ---------------------------------------------------------------------------
-- UC5: Referral status summary per receiving hospital
-- Problem : Management wants to know how many referrals each hospital received and how many of them were accepted, rejected or are still pending.
-- Concept : Aggregation (COUNT, FILTER, GROUP BY)
-- ---------------------------------------------------------------------------
SELECT h.name AS receiving_hospital,
       COUNT(*)                                          AS total_referrals,
       COUNT(*) FILTER (WHERE r.status = 'Accepted')    AS accepted,
       COUNT(*) FILTER (WHERE r.status = 'Rejected')    AS rejected,
       COUNT(*) FILTER (WHERE r.status = 'Pending')     AS pending
FROM public.referrals r
JOIN public.hospitals h ON h.id = r.receiving_hospital_id
GROUP BY h.name
ORDER BY total_referrals DESC, h.name;

-- ---------------------------------------------------------------------------
-- UC6: City-wise bed occupancy analytics
-- Problem : Calculate the total beds, available beds and occupancy percentage for each city of the Chandigarh Tricity network.
-- Concept : GROUP BY, HAVING, arithmetic on aggregates
-- ---------------------------------------------------------------------------
SELECT city,
       COUNT(*)                         AS hospitals,
       SUM(total_beds)                  AS total_beds,
       SUM(available_beds)              AS available_beds,
       ROUND(100.0 * (SUM(total_beds) - SUM(available_beds)) / SUM(total_beds), 1) AS occupancy_pct
FROM public.hospitals
WHERE is_active = true
GROUP BY city
HAVING SUM(total_beds) > 0
ORDER BY occupancy_pct DESC;

-- ---------------------------------------------------------------------------
-- UC7: Live ambulance tracking - latest GPS point
-- Problem : For every ambulance that has sent GPS data, show its most recent location, speed and the transfer it is serving.
-- Concept : DISTINCT ON - latest row per group
-- ---------------------------------------------------------------------------
SELECT DISTINCT ON (l.ambulance_id)
       a.ambulance_code, d.full_name AS driver, t.transfer_code,
       l.latitude, l.longitude, l.speed_kmh, t.status
FROM public.ambulance_locations l
JOIN public.ambulances a ON a.id = l.ambulance_id
LEFT JOIN public.drivers   d ON d.id = a.driver_id
LEFT JOIN public.transfers t ON t.id = l.transfer_id
ORDER BY l.ambulance_id, l.recorded_at DESC;

-- ---------------------------------------------------------------------------
-- UC8: Accept a referral (status update with trigger)
-- Problem : The receiving hospital accepts referral REQ-103. The status must change to Accepted and the updated_at column must refresh automatically through the trigger.
-- Concept : UPDATE ... RETURNING and BEFORE UPDATE trigger
-- ---------------------------------------------------------------------------
UPDATE public.referrals
SET status = 'Accepted'
WHERE referral_code = 'REQ-103'
RETURNING referral_code, status, (updated_at > created_at) AS updated_at_refreshed;

-- ---------------------------------------------------------------------------
-- UC9: Register a new patient and raise a referral (transaction)
-- Problem : Register a new patient and raise an emergency referral for her in one atomic step; if either insert fails nothing must be saved.
-- Concept : INSERT ... SELECT, transactions (BEGIN / COMMIT)
-- ---------------------------------------------------------------------------
BEGIN;
  INSERT INTO public.patients (patient_identifier, full_name, age, gender, primary_condition)
  VALUES ('PT-3001', 'Gurpreet Kaur', 36, 'Female', 'Severe Preeclampsia');

  INSERT INTO public.referrals (referral_code, patient_id, sending_hospital_id,
                                receiving_hospital_id, referral_reason, urgency)
  SELECT 'REQ-201', p.id, 'c4444444-4444-4444-4444-444444444444',
         'c1111111-1111-1111-1111-111111111111',
         'High-risk obstetric care', 'Critical'
  FROM public.patients p WHERE p.patient_identifier = 'PT-3001';
COMMIT;

SELECT r.referral_code, p.full_name, r.urgency, r.status
FROM public.referrals r JOIN public.patients p ON p.id = r.patient_id
WHERE r.referral_code = 'REQ-201';

-- ---------------------------------------------------------------------------
-- UC10: Unread notifications and handoff acknowledgement
-- Problem : Show each hospital's unread notifications together with the number of handoff documents that are still waiting for acknowledgement.
-- Concept : Correlated sub-queries and EXISTS
-- ---------------------------------------------------------------------------
SELECT h.name AS hospital,
       (SELECT COUNT(*) FROM public.notifications n
         WHERE n.hospital_id = h.id AND n.is_read = false)        AS unread_notifications,
       (SELECT COUNT(*) FROM public.patient_documents d
         WHERE d.shared_with_hospital_id = h.id
           AND d.acknowledged_at IS NULL)                         AS docs_awaiting_ack
FROM public.hospitals h
WHERE EXISTS (SELECT 1 FROM public.notifications n WHERE n.hospital_id = h.id)
   OR EXISTS (SELECT 1 FROM public.patient_documents d WHERE d.shared_with_hospital_id = h.id)
ORDER BY h.name;
