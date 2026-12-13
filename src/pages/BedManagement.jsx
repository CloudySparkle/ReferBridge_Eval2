import React, { useState, useEffect, useMemo } from 'react';
import Topbar from '../components/layout/Topbar';
import { hospitalService } from '../services/hospitalService';
import { bedService, DEPARTMENTS } from '../services/bedService';
import { patientService } from '../services/patientService';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function BedManagement() {
  const { profile } = useAuth();
  const { showToast } = useToast();

  const [hospitals, setHospitals] = useState([]);
  const [selectedHospitalId, setSelectedHospitalId] = useState('');
  const [unitsMap, setUnitsMap] = useState({});
  const [activeDept, setActiveDept] = useState('icu');
  const [selectedUnit, setSelectedUnit] = useState(null);
  const [patients, setPatients] = useState([]);
  const [assignPatientId, setAssignPatientId] = useState('');
  const [history, setHistory] = useState([]);

  const loadAll = async () => {
    const [hList, pList] = await Promise.all([
      hospitalService.getHospitals(),
      patientService.getPatients()
    ]);
    setHospitals(hList);
    setPatients(pList);

    const target =
      hList.find((h) => h.id === (selectedHospitalId || profile?.hospital_id)) || hList[0];
    if (target) {
      setSelectedHospitalId(target.id);
      setUnitsMap(bedService.getHospitalUnits(target));
      const hist = await bedService.getAllocationHistory(target.id);
      setHistory(hist);
    }
  };

  useEffect(() => {
    loadAll();
  }, [profile?.hospital_id]);

  const currentHospital = useMemo(
    () => hospitals.find((h) => h.id === selectedHospitalId) || hospitals[0],
    [hospitals, selectedHospitalId]
  );

  const handleSelectHospital = async (id) => {
    setSelectedHospitalId(id);
    const h = hospitals.find((item) => item.id === id);
    if (h) {
      setUnitsMap(bedService.getHospitalUnits(h));
      setSelectedUnit(null);
      setHistory(await bedService.getAllocationHistory(h.id));
    }
  };

  const getDeptStats = (key) => {
    const list = unitsMap[key] || [];
    const total = list.length;
    const available = list.filter((u) => u.status === 'available').length;
    const occupied = list.filter((u) => u.status === 'occupied').length;
    const reserved = list.filter((u) => u.status === 'reserved').length;
    const pct = total > 0 ? Math.round((occupied / total) * 100) : 0;
    return { total, available, occupied, reserved, pct };
  };

  const overallStats = useMemo(() => {
    const all = Object.values(unitsMap).flat();
    const total = all.length;
    const available = all.filter((u) => u.status === 'available').length;
    const occupied = all.filter((u) => u.status === 'occupied').length;
    const pct = total > 0 ? Math.round((occupied / total) * 100) : 0;
    return { total, available, occupied, pct };
  }, [unitsMap]);

  const handleStepper = async (deptKey, delta) => {
    if (!currentHospital) return;
    try {
      const updated = await bedService.adjustDepartmentOccupancy(
        currentHospital,
        deptKey,
        delta,
        profile?.display_name || 'Admin'
      );
      setUnitsMap({ ...updated });
      setHistory(await bedService.getAllocationHistory(currentHospital.id));
      showToast(`${deptKey.toUpperCase()} capacity updated & synced`, 'success', '🛏️');
    } catch (err) {
      showToast(err.message, 'warning', '⚠');
    }
  };

  const handleUnitUpdate = async (unit, nextStatus) => {
    if (!currentHospital) return;
    try {
      const pt = patients.find((p) => p.id === assignPatientId);
      const patientInfo =
        nextStatus === 'occupied' && pt
          ? { patientId: pt.patient_identifier, patientName: pt.full_name }
          : null;
      const updated = await bedService.updateUnitStatus(
        currentHospital,
        activeDept,
        unit.id,
        nextStatus,
        patientInfo,
        profile?.display_name || 'Admin'
      );
      setUnitsMap({ ...updated });
      const refreshedUnit = updated[activeDept].find((u) => u.id === unit.id);
      setSelectedUnit(refreshedUnit || null);
      setHistory(await bedService.getAllocationHistory(currentHospital.id));
      showToast(`Bed ${unit.id} marked ${nextStatus}`, 'success', '✅');
    } catch (err) {
      showToast(err.message, 'danger', '✕');
    }
  };

  const genStats = getDeptStats('general');
  const icuStats = getDeptStats('icu');
  const picuStats = getDeptStats('picu');
  const traumaStats = getDeptStats('trauma');
  const emergencyStats = getDeptStats('emergency');
  const activeUnits = unitsMap[activeDept] || [];

  return (
    <>
      <Topbar
        eyebrow="CAPACITY MANAGEMENT"
        title="Live Bed & Ward Allocation"
        rightContent={
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <select
              value={selectedHospitalId}
              onChange={(e) => handleSelectHospital(e.target.value)}
              style={{
                padding: '8px 12px',
                borderRadius: 10,
                background: 'rgba(15, 23, 42, 0.85)',
                color: '#e2e8f0',
                border: '1px solid rgba(34, 200, 255, 0.25)',
                fontSize: 13
              }}
            >
              {hospitals.map((h) => (
                <option key={h.id} value={h.id}>{h.name} ({h.city})</option>
              ))}
            </select>
            <div className="status-badge">
              <span className="status-dot" />
              <span>{overallStats.available > 0 ? 'Available' : 'Full'}</span>
            </div>
          </div>
        }
      />

      <div style={{ padding: '0 32px 32px' }}>
        {/* Hospital Overview Banner */}
        <section className="hospital-overview fade-in-up">
          <div className="overview-main">
            <div className="overview-icon">🛏️</div>
            <div>
              <p className="overview-kicker">LIVE CAPACITY STATUS · {overallStats.pct}% OCCUPIED</p>
              <h2>{currentHospital?.name || 'ReferBridge Hospital'}</h2>
              <p className="overview-meta">
                <span>{currentHospital?.address || 'Chandigarh'}</span>
                <span>·</span>
                <span>{(currentHospital?.specialties || []).slice(0, 4).join(', ')}</span>
              </p>
            </div>
          </div>
          <div className="overview-stats">
            <div className="ov-stat-card"><span>General</span><b>{genStats.total}</b></div>
            <div className="ov-stat-card"><span>ICU / PICU</span><b>{icuStats.total + picuStats.total}</b></div>
            <div className="ov-stat-card"><span>Available Now</span><b className="green">{overallStats.available} beds</b></div>
            <div className="ov-stat-card"><span>Occupancy</span><b className="updated">{overallStats.pct}%</b></div>
          </div>
        </section>

        {/* Stepper Adjusters */}
        <section className="beds-grid fade-in-up">
          {/* General Ward */}
          <div className="bed-card">
            <div className="bed-card-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 20 }}>🛏️</span>
                <h3>General Ward Beds</h3>
              </div>
              <span className="bed-total">Total: {genStats.total}</span>
            </div>
            <div className="counter-row">
              <button className="counter-btn minus btn-ripple" onClick={() => handleStepper('general', -1)}>-</button>
              <div className="counter-value"><span>{genStats.occupied}</span><p>Occupied</p></div>
              <button className="counter-btn plus btn-ripple" onClick={() => handleStepper('general', 1)}>+</button>
            </div>
            <div className="progress-track"><div className="progress-fill" style={{ width: `${genStats.pct}%` }} /></div>
            <div className="bed-stats-row">
              <div><p className="bed-stat-label">Available</p><p className="bed-stat-value green">{genStats.available}</p></div>
              <div><p className="bed-stat-label">Occupied</p><p className="bed-stat-value">{genStats.occupied}</p></div>
              <div><p className="bed-stat-label">Occupancy</p><p className="bed-stat-value">{genStats.pct}%</p></div>
            </div>
          </div>

          {/* ICU / Critical Beds */}
          <div className="bed-card icu">
            <div className="bed-card-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 20, color: 'var(--rb-cyan)' }}>🫀</span>
                <h3>ICU / Critical Beds</h3>
              </div>
              <span className="bed-total">Total: {icuStats.total}</span>
            </div>
            <div className="counter-row">
              <button className="counter-btn minus btn-ripple" onClick={() => handleStepper('icu', -1)}>-</button>
              <div className="counter-value"><span>{icuStats.occupied}</span><p>Occupied</p></div>
              <button className="counter-btn plus btn-ripple" onClick={() => handleStepper('icu', 1)}>+</button>
            </div>
            <div className="progress-track"><div className="progress-fill cyan" style={{ width: `${icuStats.pct}%` }} /></div>
            <div className="bed-stats-row">
              <div><p className="bed-stat-label">Available</p><p className="bed-stat-value cyan">{icuStats.available}</p></div>
              <div><p className="bed-stat-label">Occupied</p><p className="bed-stat-value">{icuStats.occupied}</p></div>
              <div><p className="bed-stat-label">Occupancy</p><p className="bed-stat-value">{icuStats.pct}%</p></div>
            </div>
          </div>
        </section>

        {/* Department Summary Cards (PICU, Trauma, Emergency) */}
        <section className="capacity-overview fade-in-up">
          <div className="capacity-card">
            <div className="capacity-icon picu">👶</div>
            <div>
              <span>PICU Available / Total</span>
              <strong>{picuStats.available} / {picuStats.total}</strong>
            </div>
          </div>
          <div className="capacity-card">
            <div className="capacity-icon">🩹</div>
            <div>
              <span>Trauma Available / Total</span>
              <strong>{traumaStats.available} / {traumaStats.total}</strong>
            </div>
          </div>
          <div className="capacity-card">
            <div className="capacity-icon icu">🚨</div>
            <div>
              <span>Emergency Bay Available</span>
              <strong>{emergencyStats.available} / {emergencyStats.total}</strong>
            </div>
          </div>
          <div className="capacity-card availability">
            <div>
              <span>Overall Available</span>
              <strong>{overallStats.available}</strong>
            </div>
            <small><span className="live-radar-dot" /> Duplicate-safe allocation active</small>
          </div>
        </section>

        {/* Interactive Bed Theatre Map */}
        <section className="theatre-panel fade-in-up">
          <div className="theatre-heading">
            <div>
              <p className="eyebrow">THEATRE MAP MATRIX</p>
              <h2>Interactive Specialty Bed Grid</h2>
              <p>Click any bed unit to assign a patient, reserve for sanitization, or release.</p>
            </div>
            <div className="theatre-legend">
              <span><i className="legend-dot available" /> Available</span>
              <span><i className="legend-dot occupied" /> Occupied</span>
              <span><i className="legend-dot reserved" /> Reserved / Sanitizing</span>
            </div>
          </div>

          <div className="department-tabs">
            {DEPARTMENTS.map((d) => {
              const st = getDeptStats(d.key);
              return (
                <button
                  key={d.key}
                  type="button"
                  className={`department-tab ${activeDept === d.key ? 'active' : ''}`}
                  onClick={() => { setActiveDept(d.key); setSelectedUnit(null); }}
                >
                  {d.label} ({st.available}/{st.total})
                </button>
              );
            })}
          </div>

          {(() => {
            const total = activeUnits.length;
            const free = activeUnits.filter((u) => u.status === 'available').length;
            const occ = activeUnits.filter((u) => u.status === 'occupied').length;
            const rsv = activeUnits.filter((u) => u.status === 'reserved').length;
            const perRow = total <= 12 ? 4 : total <= 30 ? 5 : 10;
            const letter = (i) => (i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(65 + Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));
            const rows = [];
            for (let i = 0; i < total; i += perRow) rows.push(activeUnits.slice(i, i + perRow));
            const label = DEPARTMENTS.find((d) => d.key === activeDept)?.label || '';
            return (
              <>
                <div className="theatre-summary">
                  <div className="theatre-stat total"><strong>{total}</strong><span>Total Capacity</span></div>
                  <div className="theatre-stat free"><strong>{free}</strong><span>Available</span></div>
                  <div className="theatre-stat occupied"><strong>{occ}</strong><span>Occupied</span></div>
                  <div className="theatre-stat reserved"><strong>{rsv}</strong><span>Reserved</span></div>
                </div>
                <div className="bed-theatre">
                  <div className="theatre-stage">
                    <div className="theatre-arch">
                      <div className="arch-title">{label.toUpperCase()} · PATIENT MATRIX</div>
                      <div className="arch-line" />
                    </div>
                    <div className="theatre-seating">
                      {rows.map((row, r) => (
                        <div className="bed-row" key={r}>
                          <span className="row-letter">{letter(r)}</span>
                          {Array.from({ length: perRow }).map((_, j) => {
                            const unit = row[j];
                            if (!unit) return <span key={j} className="theatre-bed-spacer" />;
                            const cls = unit.status === 'available' ? 'free' : unit.status;
                            return (
                              <button
                                key={unit.id}
                                type="button"
                                className={`theatre-bed ${cls} ${selectedUnit?.id === unit.id ? 'selected' : ''}`}
                                onClick={() => setSelectedUnit(unit)}
                                title={`${unit.id} · ${unit.status.toUpperCase()}${unit.patientName ? ` · ${unit.patientName}` : ''}`}
                              >
                                <i className="bed-head" />
                                <span className="bed-number">{letter(r)}{j + 1}</span>
                              </button>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            );
          })()}

          {selectedUnit ? (
            <div className="bed-details" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 16 }}>
              <div>
                <strong>Unit {selectedUnit.id} · Status: {selectedUnit.status.toUpperCase()}</strong>
                <span>
                  {selectedUnit.patientId
                    ? `Assigned to ${selectedUnit.patientName} (${selectedUnit.patientId})`
                    : 'Ready for incoming referral or inpatient admission.'}
                </span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                <select
                  value={assignPatientId}
                  onChange={(e) => setAssignPatientId(e.target.value)}
                  style={{ padding: '8px 10px', borderRadius: 8, background: '#0f172a', color: '#fff', border: '1px solid rgba(148,163,184,0.3)' }}
                >
                  <option value="">-- Select Patient (Optional) --</option>
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>{p.patient_identifier} · {p.full_name}</option>
                  ))}
                </select>
                <button type="button" className="btn-hero-primary" style={{ padding: '8px 14px', fontSize: 12 }} onClick={() => handleUnitUpdate(selectedUnit, 'occupied')}>
                  Assign / Occupy
                </button>
                <button type="button" className="btn-hero-secondary" style={{ padding: '8px 14px', fontSize: 12 }} onClick={() => handleUnitUpdate(selectedUnit, 'reserved')}>
                  Reserve / Sanitize
                </button>
                <button type="button" className="btn-hero-secondary" style={{ padding: '8px 14px', fontSize: 12, borderColor: '#14e4b8', color: '#14e4b8' }} onClick={() => handleUnitUpdate(selectedUnit, 'available')}>
                  Release Bed
                </button>
              </div>
            </div>
          ) : (
            <div className="bed-details">
              <div className="bed-detail-icon">🛏️</div>
              <div>
                <strong>Select a bed from the grid above</strong>
                <span>Click any bed unit to view live patient assignment and change allocation status.</span>
              </div>
            </div>
          )}
        </section>

        {/* Bed Allocation History */}
        <section className="theatre-panel fade-in-up" style={{ marginTop: 24 }}>
          <div className="theatre-heading">
            <div>
              <p className="eyebrow">AUDIT TRAIL</p>
              <h2>Recent Bed Allocation History</h2>
            </div>
          </div>
          {history.length === 0 ? (
            <p style={{ color: 'var(--rb-text-muted)', fontSize: 13 }}>No allocation changes recorded in this session yet. Adjust a bed above to log an entry.</p>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {history.slice(0, 8).map((h) => (
                <div key={h.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 14px', borderRadius: 10, background: 'rgba(15,23,42,0.55)', border: '1px solid rgba(148,163,184,0.12)', fontSize: 13 }}>
                  <span>
                    <strong style={{ color: 'var(--rb-cyan)' }}>{h.bed_unit}</strong> ({h.department.toUpperCase()}) · {h.previous_status} → <strong>{h.new_status}</strong>
                    {h.patient_identifier ? ` · ${h.patient_identifier}` : ''}
                  </span>
                  <span style={{ color: 'var(--rb-text-muted)' }}>{h.performed_by} · {new Date(h.created_at).toLocaleTimeString()}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
