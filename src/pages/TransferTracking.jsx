import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import Topbar from '../components/layout/Topbar';
import { transferService, TRANSFER_STEPS } from '../services/transferService';
import { referralService } from '../services/referralService';
import { ambulanceService } from '../services/ambulanceService';
import { hospitalService } from '../services/hospitalService';
import { useToast } from '../context/ToastContext';

export default function TransferTracking() {
  const { showToast } = useToast();
  const [transfers, setTransfers] = useState([]);
  const [acceptedReferrals, setAcceptedReferrals] = useState([]);
  const [ambulances, setAmbulances] = useState([]);
  const [hospitals, setHospitals] = useState([]);
  const [selectedReferralId, setSelectedReferralId] = useState('');
  const [selectedAmbulanceId, setSelectedAmbulanceId] = useState('');

  const loadData = async () => {
    const [tList, rList, aList, hList] = await Promise.all([
      transferService.getTransfers(),
      referralService.getReferrals(),
      ambulanceService.getAmbulances(),
      hospitalService.getHospitals()
    ]);
    setTransfers(tList);
    const existingRefIds = new Set(tList.map((t) => t.referral_id));
    setAcceptedReferrals(rList.filter((r) => r.status === 'Accepted' && !existingRefIds.has(r.id)));
    setAmbulances(aList);
    setHospitals(hList);
  };

  useEffect(() => {
    loadData();
    const unsub = ambulanceService.subscribeToLiveUpdates(() => loadData());
    return unsub;
  }, []);

  const handleCreateTransfer = async (e) => {
    e.preventDefault();
    const ref = acceptedReferrals.find((r) => r.id === selectedReferralId);
    if (!ref) {
      showToast('Select an accepted referral first', 'warning', '⚠');
      return;
    }
    const amb = ambulances.find((a) => a.id === selectedAmbulanceId) || null;
    await transferService.createTransferFromReferral(ref, amb, hospitals);
    showToast(`Transfer created for ${ref.referral_code}`, 'success', '🚑');
    setSelectedReferralId('');
    setSelectedAmbulanceId('');
    loadData();
  };

  const handleAssignAmb = async (transferId, ambId) => {
    const amb = ambulances.find((a) => a.id === ambId);
    if (!amb) return;
    await transferService.assignAmbulance(transferId, amb);
    showToast(`Assigned ${amb.ambulance_code} to transfer`, 'success', '🚑');
    loadData();
  };

  const handleConfirmArrivalAndComplete = async (trf) => {
    await transferService.updateTransfer(trf.id, {
      status: 'Completed',
      handoff_acknowledged: true
    });
    showToast(`Transfer ${trf.transfer_code} completed & handoff acknowledged!`, 'success', '✅');
    loadData();
  };

  return (
    <>
      <Topbar
        eyebrow="PATIENT JOURNEY MONITOR"
        title="Live Patient Transfer Tracking"
        rightContent={
          <div style={{ display: 'flex', gap: 10 }}>
            <Link to="/ambulances" className="topbar-cmd-chip" style={{ textDecoration: 'none' }}>
              🚑 Live GPS Map
            </Link>
            <Link to="/driver" className="topbar-cmd-chip" style={{ textDecoration: 'none' }}>
              🧑‍✈️ Driver Portal
            </Link>
          </div>
        }
      />

      <div style={{ padding: '0 32px 32px', display: 'grid', gap: 20 }}>
        {/* Create Transfer from Accepted Referral */}
        <section className="chart-card fade-in-up">
          <h3 style={{ marginBottom: 10, fontSize: 15 }}>Dispatch New Transfer from Accepted Referral</h3>
          <form onSubmit={handleCreateTransfer} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              value={selectedReferralId}
              onChange={(e) => setSelectedReferralId(e.target.value)}
              style={{ flex: 2, minWidth: 220, padding: '10px 12px', borderRadius: 10, background: '#0b1526', color: '#fff', border: '1px solid rgba(34,200,255,0.25)' }}
            >
              <option value="">-- Select Accepted Referral ({acceptedReferrals.length} ready) --</option>
              {acceptedReferrals.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.referral_code} · {r.patient?.full_name} ({r.urgency}) → {r.receiving_hospital?.name}
                </option>
              ))}
            </select>
            <select
              value={selectedAmbulanceId}
              onChange={(e) => setSelectedAmbulanceId(e.target.value)}
              style={{ flex: 1, minWidth: 180, padding: '10px 12px', borderRadius: 10, background: '#0b1526', color: '#fff', border: '1px solid rgba(34,200,255,0.25)' }}
            >
              <option value="">-- Assign Ambulance (Optional) --</option>
              {ambulances.filter((a) => a.status === 'available').map((a) => (
                <option key={a.id} value={a.id}>
                  {a.ambulance_code} ({a.ambulance_type}) · {a.driver?.full_name}
                </option>
              ))}
            </select>
            <button type="submit" className="btn-hero-primary" style={{ padding: '10px 18px', fontSize: 13 }}>
              + Create Transfer
            </button>
          </form>
        </section>

        {/* Active & Historical Transfers */}
        {transfers.map((trf) => {
          const stepIdx = Math.max(0, TRANSFER_STEPS.indexOf(trf.status));
          return (
            <section key={trf.id} className="chart-card fade-in-up">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <strong style={{ fontSize: 16, color: '#22c8ff' }}>{trf.transfer_code}</strong>
                    <span style={{ fontSize: 12, padding: '3px 10px', borderRadius: 999, background: trf.status === 'Completed' ? 'rgba(20,228,184,0.15)' : 'rgba(34,200,255,0.15)', color: trf.status === 'Completed' ? '#14e4b8' : '#22c8ff', fontWeight: 700 }}>
                      {trf.status}
                    </span>
                    {trf.estimated_minutes > 30 && trf.status !== 'Completed' && (
                      <span style={{ fontSize: 11, padding: '3px 8px', borderRadius: 999, background: 'rgba(248,113,113,0.18)', color: '#f87171' }}>
                        ⚠ Delayed Arrival Alert
                      </span>
                    )}
                  </div>
                  <p style={{ fontSize: 13, color: '#e2e8f0', marginTop: 4 }}>
                    Patient: <strong>{trf.patient_name}</strong> ({trf.patient_identifier}) · {trf.condition}
                  </p>
                  <p style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
                    From: <strong>{trf.sending_hospital_name}</strong> → To: <strong>{trf.receiving_hospital_name}</strong>
                  </p>
                </div>

                <div style={{ textAlign: 'right', fontSize: 12 }}>
                  <div>Ambulance: <strong style={{ color: '#14e4b8' }}>{trf.ambulance_code || 'Unassigned'}</strong></div>
                  <div>Driver: <strong>{trf.driver_name || 'Pending'}</strong> {trf.driver_phone ? `(${trf.driver_phone})` : ''}</div>
                  {trf.remaining_distance_km != null && trf.status !== 'Completed' && (
                    <div style={{ color: '#f5b738', marginTop: 2 }}>
                      ETA: ~{trf.estimated_minutes} min · {trf.remaining_distance_km} km remaining
                    </div>
                  )}
                </div>
              </div>

              {/* Transfer Timeline */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 6, marginBottom: 14 }}>
                {TRANSFER_STEPS.map((st, idx) => {
                  const done = idx <= stepIdx;
                  return (
                    <div key={st} style={{
                      padding: '8px 10px',
                      borderRadius: 8,
                      fontSize: 11,
                      fontWeight: 600,
                      textAlign: 'center',
                      background: done ? 'rgba(20, 228, 184, 0.14)' : 'rgba(15, 23, 42, 0.6)',
                      border: done ? '1px solid rgba(20, 228, 184, 0.45)' : '1px solid rgba(148, 163, 184, 0.15)',
                      color: done ? '#14e4b8' : '#64748b'
                    }}>
                      {done ? '✓ ' : ''}{st}
                    </div>
                  );
                })}
              </div>

              {/* Actions */}
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                {!trf.ambulance_id && (
                  <select
                    defaultValue=""
                    onChange={(e) => e.target.value && handleAssignAmb(trf.id, e.target.value)}
                    style={{ padding: '7px 10px', borderRadius: 8, background: '#0b1526', color: '#fff', border: '1px solid rgba(34,200,255,0.3)', fontSize: 12 }}
                  >
                    <option value="">Assign Available Ambulance...</option>
                    {ambulances.filter((a) => a.status === 'available').map((a) => (
                      <option key={a.id} value={a.id}>{a.ambulance_code} · {a.driver?.full_name}</option>
                    ))}
                  </select>
                )}

                {trf.status !== 'Completed' && (
                  <button
                    type="button"
                    onClick={() => handleConfirmArrivalAndComplete(trf)}
                    style={{ padding: '8px 14px', borderRadius: 8, background: '#14e4b8', color: '#04121f', fontWeight: 700, border: 'none', fontSize: 12, cursor: 'pointer' }}
                  >
                    ✓ Confirm Arrival &amp; Complete Handoff
                  </button>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
