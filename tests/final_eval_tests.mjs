// ============================================================================
// REFERBRIDGE FINAL EVALUATION AUTOMATED TEST SUITE
// Verifies AI Matching, Bed Management, Digital Handoff, Transfer Tracking,
// Live Ambulance GPS, Notifications, and AI Copilot DB-Connected NLU
// ============================================================================

import assert from 'assert';
import { matchingService } from '../src/services/matchingService.js';
import { bedService } from '../src/services/bedService.js';
import { handoffService } from '../src/services/handoffService.js';
import { ambulanceService } from '../src/services/ambulanceService.js';
import { transferService } from '../src/services/transferService.js';
import { notificationService } from '../src/services/notificationService.js';
import { aiService } from '../src/services/aiService.js';
import { hospitalService } from '../src/services/hospitalService.js';
import { referralService } from '../src/services/referralService.js';

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✓ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✕ FAIL: ${name}`);
    console.error(`    ${err.message}`);
    failed++;
  }
}

console.log('====================================================');
console.log('REFERBRIDGE FINAL EVALUATION AUTOMATED VERIFICATION');
console.log('====================================================\n');

console.log('1. AI Smart Hospital Matching:');
await test('Rank hospitals by specialty, ICU availability, and distance', async () => {
  const ranked = await matchingService.recommendHospitals({
    requiredSpecialty: 'Cardiology',
    urgency: 'Critical',
    needsIcu: true
  });
  assert(ranked.length >= 5, 'Should return ranked hospitals');
  assert(ranked[0].score >= ranked[1].score, 'Should be sorted descending by score');
  assert(Array.isArray(ranked[0].reasons) && ranked[0].reasons.length > 0, 'Should include transparent reasons');
});

await test('Filter matching recommendations by Tricity city', async () => {
  const ranked = await matchingService.recommendHospitals({ preferredCity: 'Mohali' });
  assert(ranked.some((r) => r.hospital.city === 'Mohali'), 'Should include Mohali hospitals');
});

console.log('\n2. Advanced Bed Management & Duplicate Prevention:');
await test('Initialize department bed units and adjust occupancy', async () => {
  const hospitals = await hospitalService.getHospitals();
  const hosp = hospitals[0];
  const units = bedService.getHospitalUnits(hosp);
  assert(units.icu && units.picu && units.general && units.trauma && units.emergency, 'All 5 departments should exist');
  const firstAvail = units.icu.find((u) => u.status === 'available') || units.general.find((u) => u.status === 'available');
  assert(firstAvail, 'Should have at least one available bed');
  const dept = firstAvail.id.startsWith('ICU') ? 'icu' : 'general';
  await bedService.updateUnitStatus(hosp, dept, firstAvail.id, 'occupied', { patientId: 'PT-9001', patientName: 'Test Patient' }, 'Tester');
  const hist = await bedService.getAllocationHistory(hosp.id);
  assert(hist.length > 0 && hist[0].patient_identifier === 'PT-9001', 'Should log allocation history');
});

await test('Prevent duplicate bed allocation for same patient', async () => {
  const hospitals = await hospitalService.getHospitals();
  const hosp = hospitals[0];
  const units = bedService.getHospitalUnits(hosp);
  const avail = units.general.find((u) => u.status === 'available');
  assert(avail, 'Need an available general bed');
  let blocked = false;
  try {
    await bedService.updateUnitStatus(hosp, 'general', avail.id, 'occupied', { patientId: 'PT-9001', patientName: 'Test Patient' }, 'Tester');
  } catch (e) {
    blocked = e.message.includes('Duplicate allocation prevented');
  }
  assert(blocked, 'Duplicate allocation must be blocked');
});

console.log('\n3. Patient Digital Handoff & Audit Logs:');
await test('Attach document, acknowledge receipt, and record access audit log', async () => {
  const doc = await handoffService.uploadPatientDocument({
    patientId: 'p1111111-1111-1111-1111-111111111111',
    file: { name: 'ecg_report.pdf', type: 'application/pdf', size: 20480 },
    sharedWithHospitalId: 'c1111111-1111-1111-1111-111111111111',
    actorEmail: 'doctor@fortis.com'
  });
  assert(doc.id && doc.file_name === 'ecg_report.pdf', 'Document should be stored');
  await handoffService.acknowledgeDocument(doc.id, 'icu@pgimer.edu.in');
  const docs = await handoffService.getPatientDocuments('p1111111-1111-1111-1111-111111111111');
  assert(docs[0].acknowledged_at, 'Document should be marked acknowledged');
  const logs = await handoffService.getAccessLogs();
  assert(logs.length >= 2, 'Audit logs should be recorded');
});

console.log('\n4. Live Ambulance GPS & Patient Transfer Tracking:');
await test('Create transfer, assign ambulance, update live GPS, and complete', async () => {
  const [refs, ambs, hosps] = await Promise.all([
    referralService.getReferrals(),
    ambulanceService.getAmbulances(),
    hospitalService.getHospitals()
  ]);
  const availAmb = ambs.find((a) => a.status === 'available') || ambs[0];
  const trf = await transferService.createTransferFromReferral(refs[0], availAmb, hosps);
  assert(trf.transfer_code.startsWith('TRF-'), 'Transfer code should be generated');

  const loc = await ambulanceService.updateLiveLocation(availAmb.id, {
    latitude: 30.7410,
    longitude: 76.7680,
    speed_kmh: 42,
    transferId: trf.id,
    gps_active: true
  });
  assert(loc.latitude === 30.7410, 'Live GPS coordinate should be recorded');

  const done = await transferService.updateTransfer(trf.id, { status: 'Completed', handoff_acknowledged: true });
  assert.strictEqual(done.status, 'Completed', 'Transfer should transition to Completed');
});

console.log('\n5. Real-Time Notifications:');
await test('Create notification and mark as read', async () => {
  const notif = await notificationService.createNotification({
    type: 'referral_new',
    title: 'Test Emergency Referral',
    message: 'Critical cardiac transfer created'
  });
  assert(notif.id && notif.is_read === false, 'New notification should be unread');
  const updated = await notificationService.markAsRead(notif.id);
  const found = updated.find((n) => n.id === notif.id);
  assert.strictEqual(found.is_read, true, 'Notification should be marked read');
});

console.log('\n6. ReferBridge AI Copilot (DB-Connected & Multilingual):');
await test('Answer Mohali ICU bed availability from database', async () => {
  const res = await aiService.askCopilot('Find hospitals in Mohali with available ICU beds');
  assert(res.text.includes('Mohali'), 'Should return Mohali hospitals');
  assert(res.source.includes('Database'), 'Should indicate live database source');
});

await test('Answer Hinglish pending referrals query', async () => {
  const res = await aiService.askCopilot('Kitne referrals pending hain?');
  assert(res.text.includes('Pending') || res.text.includes('Referrals'), 'Should return referral counts');
});

await test('Answer ambulance AMB-101 status query', async () => {
  const res = await aiService.askCopilot('What is the current status of ambulance AMB-101?');
  assert(res.text.includes('AMB-101'), 'Should return AMB-101 status');
});

console.log('\n====================================================');
console.log(`SUMMARY: ${passed} PASSED, ${failed} FAILED`);
console.log('====================================================');
if (failed > 0) process.exit(1);
