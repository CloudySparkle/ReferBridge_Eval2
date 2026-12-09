import React, { useState, useEffect } from 'react';
import { handoffService } from '../../services/handoffService';
import { hospitalService } from '../../services/hospitalService';
import { referralService } from '../../services/referralService';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

export default function PatientHandoffModal({ patient, onClose }) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [docs, setDocs] = useState([]);
  const [logs, setLogs] = useState([]);
  const [hospitals, setHospitals] = useState([]);
  const [referrals, setReferrals] = useState([]);
  const [shareHospitalId, setShareHospitalId] = useState('');
  const [uploading, setUploading] = useState(false);

  const actorEmail = user?.email || 'staff@referbridge.com';

  const loadHandoffData = async () => {
    if (!patient) return;
    await handoffService.logAccess({
      userId: user?.id,
      actorEmail,
      action: 'VIEW_PATIENT_HANDOFF',
      entityType: 'patient',
      entityId: patient.id,
      details: { patientIdentifier: patient.patient_identifier }
    });
    const [dList, lList, hList, rList] = await Promise.all([
      handoffService.getPatientDocuments(patient.id),
      handoffService.getAccessLogs(patient.id),
      hospitalService.getHospitals(),
      referralService.getReferrals()
    ]);
    setDocs(dList);
    setLogs(lList);
    setHospitals(hList);
    setReferrals(rList.filter((r) => r.patient_id === patient.id));
    if (hList.length > 0 && !shareHospitalId) setShareHospitalId(hList[0].id);
  };

  useEffect(() => {
    loadHandoffData();
  }, [patient?.id]);

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !patient) return;
    setUploading(true);
    try {
      await handoffService.uploadPatientDocument({
        patientId: patient.id,
        file,
        sharedWithHospitalId: shareHospitalId || null,
        actorEmail
      });
      showToast(`Document "${file.name}" securely attached for handoff`, 'success', '📎');
      await loadHandoffData();
    } catch (err) {
      showToast(err.message || 'Upload failed', 'danger', '✕');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleAcknowledge = async (docId) => {
    await handoffService.acknowledgeDocument(docId, actorEmail);
    showToast('Receiving hospital handoff acknowledged!', 'success', '✅');
    await loadHandoffData();
  };

  if (!patient) return null;

  return (
    <div className="rb-modal-backdrop" style={{ display: 'flex' }} onClick={onClose}>
      <div className="rb-modal" style={{ maxWidth: 720, width: '94%' }} onClick={(e) => e.stopPropagation()}>
        <div className="rb-modal-head">
          <h3>🔒 Secure Digital Handoff · {patient.full_name} ({patient.patient_identifier})</h3>
          <button type="button" className="rb-modal-close-btn" onClick={onClose}>✕</button>
        </div>

        <div className="rb-modal-body" style={{ display: 'grid', gap: 16, maxHeight: '72vh', overflowY: 'auto' }}>
          <div style={{ padding: 12, borderRadius: 10, background: 'rgba(34,200,255,0.06)', border: '1px solid rgba(34,200,255,0.2)', fontSize: 13 }}>
            <strong>Diagnosis:</strong> {patient.primary_condition}<br />
            <strong>Clinical History:</strong> {patient.medical_history || 'None recorded'}
          </div>

          {/* Upload & Share */}
          <div style={{ padding: 14, borderRadius: 12, background: 'rgba(15,23,42,0.75)', border: '1px solid rgba(148,163,184,0.2)' }}>
            <h4 style={{ marginBottom: 8, fontSize: 14, color: '#22c8ff' }}>Upload &amp; Share Clinical Document</h4>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <select value={shareHospitalId} onChange={(e) => setShareHospitalId(e.target.value)} style={{ flex: 1, minWidth: 180, padding: '8px 10px', borderRadius: 8, background: '#0b1526', color: '#fff', border: '1px solid rgba(148,163,184,0.25)' }}>
                {hospitals.map((h) => (
                  <option key={h.id} value={h.id}>Share with: {h.name}</option>
                ))}
              </select>
              <label style={{ padding: '8px 14px', borderRadius: 8, background: '#14e4b8', color: '#04121f', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                {uploading ? 'Uploading...' : '+ Attach PDF / Scan / Report'}
                <input type="file" hidden onChange={handleFileUpload} disabled={uploading} />
              </label>
            </div>
          </div>

          {/* Shared Documents */}
          <div>
            <h4 style={{ marginBottom: 8, fontSize: 14 }}>Shared Medical Documents ({docs.length})</h4>
            {docs.length === 0 ? (
              <p style={{ fontSize: 12, color: '#94a3b8' }}>No clinical documents attached yet.</p>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {docs.map((d) => (
                  <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', borderRadius: 10, background: 'rgba(15,23,42,0.65)', border: '1px solid rgba(148,163,184,0.15)', fontSize: 12 }}>
                    <div>
                      <strong>📄 {d.file_name}</strong>
                      <div style={{ color: '#94a3b8', fontSize: 11 }}>
                        Uploaded {new Date(d.created_at).toLocaleString()} · {d.acknowledged_at ? `✅ Acknowledged (${new Date(d.acknowledged_at).toLocaleTimeString()})` : '⏳ Pending Acknowledgement'}
                      </div>
                    </div>
                    {!d.acknowledged_at && (
                      <button type="button" onClick={() => handleAcknowledge(d.id)} style={{ padding: '6px 10px', borderRadius: 8, background: '#22c8ff', color: '#04121f', fontWeight: 700, border: 'none', fontSize: 11, cursor: 'pointer' }}>
                        Acknowledge Receipt
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Referral & Transfer History */}
          <div>
            <h4 style={{ marginBottom: 8, fontSize: 14 }}>Referral History ({referrals.length})</h4>
            {referrals.length === 0 ? (
              <p style={{ fontSize: 12, color: '#94a3b8' }}>No referrals recorded for this patient.</p>
            ) : (
              <div style={{ display: 'grid', gap: 6 }}>
                {referrals.map((r) => (
                  <div key={r.id} style={{ padding: '8px 12px', borderRadius: 8, background: 'rgba(15,23,42,0.55)', fontSize: 12 }}>
                    <strong>{r.referral_code}</strong> · {r.urgency} · Status: <span style={{ color: '#14e4b8' }}>{r.status}</span> · {r.receiving_hospital?.name || 'Receiving Hospital'}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Access Audit Logs */}
          <div>
            <h4 style={{ marginBottom: 8, fontSize: 14 }}>Access Audit Logs ({logs.length})</h4>
            <div style={{ display: 'grid', gap: 4, maxHeight: 120, overflowY: 'auto' }}>
              {logs.slice(0, 10).map((l) => (
                <div key={l.id} style={{ fontSize: 11, color: '#94a3b8', display: 'flex', justifyContent: 'space-between' }}>
                  <span>{l.action} · {l.actor_email}</span>
                  <span>{new Date(l.created_at).toLocaleTimeString()}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="rb-modal-foot">
          <button type="button" className="btn-ghost" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
