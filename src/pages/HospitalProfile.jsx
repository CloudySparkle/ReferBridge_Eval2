import React, { useState, useEffect } from 'react';
import Topbar from '../components/layout/Topbar';
import { hospitalService } from '../services/hospitalService';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function HospitalProfile() {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [hospitals, setHospitals] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: 'ReferBridge General Hospital',
    city: 'Chandigarh',
    category: 'Government',
    address: 'Sector 12, Chandigarh',
    phone: '+91 98765 43210',
    specialties: 'Cardiology, Neurology, Orthopedics, Trauma',
    total_beds: 120,
    available_beds: 42,
    total_icu: 20,
    icu_beds_available: 6,
    emergency_services: true
  });

  useEffect(() => {
    hospitalService.getHospitals().then((list) => {
      setHospitals(list);
      const initial = list.find((h) => h.id === profile?.hospital_id) || list[0];
      if (initial) {
        setSelectedId(initial.id);
        hydrateForm(initial);
      }
    });
  }, [profile?.hospital_id]);

  const hydrateForm = (h) => {
    const totalIcu = h.total_icu || Math.max(h.icu_beds_available || 0, Math.round((h.total_beds || 100) * 0.12));
    setForm({
      name: h.name || '',
      city: h.city || 'Chandigarh',
      category: h.category || 'Private',
      address: h.address || '',
      phone: h.phone || '',
      specialties: Array.isArray(h.specialties) ? h.specialties.join(', ') : (h.specialties || ''),
      total_beds: h.total_beds || 0,
      available_beds: h.available_beds || 0,
      total_icu: totalIcu,
      icu_beds_available: h.icu_beds_available || 0,
      emergency_services: Boolean(h.emergency_services)
    });
  };

  const handleSelectHospital = (id) => {
    setSelectedId(id);
    const found = hospitals.find((h) => h.id === id);
    if (found) hydrateForm(found);
  };

  const occupiedBeds = Math.max(0, Number(form.total_beds) - Number(form.available_beds));
  const occupiedIcu = Math.max(0, Number(form.total_icu) - Number(form.icu_beds_available));
  const occupancyPct = form.total_beds > 0 ? Math.min(100, Math.round((occupiedBeds / form.total_beds) * 100)) : 0;

  const handleSave = async (e) => {
    e.preventDefault();
    if (!selectedId) return;
    setSaving(true);
    try {
      const updated = await hospitalService.updateHospital(selectedId, {
        name: form.name.trim(),
        city: form.city,
        category: form.category,
        address: form.address.trim(),
        phone: form.phone.trim(),
        specialties: form.specialties.split(',').map((s) => s.trim()).filter(Boolean),
        total_beds: Number(form.total_beds),
        available_beds: Math.min(Number(form.total_beds), Math.max(0, Number(form.available_beds))),
        icu_beds_available: Math.min(Number(form.total_icu), Math.max(0, Number(form.icu_beds_available))),
        emergency_services: form.emergency_services
      });
      setHospitals((prev) => prev.map((h) => (h.id === selectedId ? { ...h, ...updated } : h)));
      showToast('Hospital profile & capacity settings broadcasted live!', 'success', '💾');
    } catch (err) {
      showToast(err.message || 'Failed to update hospital profile', 'danger', '✕');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Topbar
        eyebrow="FACILITY CONFIGURATION"
        title="Hospital Profile & Capacity Settings"
        rightContent={
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <select
              value={selectedId}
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
              <span>{form.available_beds > 0 ? 'Available' : 'Full'}</span>
            </div>
          </div>
        }
      />

      <div style={{ padding: '0 32px 32px' }}>
        <div className="profile-layout fade-in-up">
          {/* Edit Profile Form Card */}
          <section className="form-card">
            <div className="form-header">
              <div className="form-icon">🏥</div>
              <div>
                <h3>Hospital Facility Details</h3>
                <p>Update hospital identity, emergency dispatch contact, and baseline bed quotas.</p>
              </div>
            </div>

            <form onSubmit={handleSave} noValidate>
              <div className="field-row">
                <div className="field">
                  <label htmlFor="hospitalName">Hospital / Facility Name</label>
                  <input id="hospitalName" type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
                </div>
                <div className="field">
                  <label htmlFor="hospitalId">Hospital Registry ID</label>
                  <input id="hospitalId" type="text" readOnly value={selectedId ? selectedId.slice(0, 8).toUpperCase() : 'RB-1001'} style={{ opacity: 0.75 }} />
                </div>
              </div>

              <div className="field-row">
                <div className="field">
                  <label htmlFor="city">City (Permitted Tricity Zone)</label>
                  <select id="city" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })}>
                    <option value="Chandigarh">Chandigarh</option>
                    <option value="Mohali">Mohali</option>
                    <option value="Panchkula">Panchkula</option>
                    <option value="Zirakpur">Zirakpur</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="category">Hospital Type</label>
                  <select id="category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                    <option value="Government">Government</option>
                    <option value="Private">Private</option>
                  </select>
                </div>
              </div>

              <div className="field-row">
                <div className="field">
                  <label htmlFor="location">Facility Location &amp; Address</label>
                  <input id="location" type="text" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} required />
                </div>
                <div className="field">
                  <label htmlFor="contact">Emergency Hotline / Contact</label>
                  <input id="contact" type="text" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required />
                </div>
              </div>

              <div className="field">
                <label htmlFor="specialties">Specialized Medical Departments (comma-separated)</label>
                <input id="specialties" type="text" value={form.specialties} onChange={(e) => setForm({ ...form, specialties: e.target.value })} required />
              </div>

              <h4 className="subhead">Baseline Ward &amp; Critical Care Capacity</h4>

              <div className="field-row">
                <div className="field">
                  <label htmlFor="totalBeds">Total Hospital Beds</label>
                  <input id="totalBeds" type="number" min="1" max="5000" value={form.total_beds} onChange={(e) => setForm({ ...form, total_beds: Number(e.target.value) })} required />
                </div>
                <div className="field">
                  <label htmlFor="occupiedBeds">Currently Occupied Beds</label>
                  <input
                    id="occupiedBeds"
                    type="number"
                    min="0"
                    max={form.total_beds}
                    value={occupiedBeds}
                    onChange={(e) => {
                      const occ = Math.min(form.total_beds, Math.max(0, Number(e.target.value)));
                      setForm({ ...form, available_beds: form.total_beds - occ });
                    }}
                    required
                  />
                </div>
              </div>

              <div className="field-row">
                <div className="field">
                  <label htmlFor="totalICU">Total ICU Beds</label>
                  <input id="totalICU" type="number" min="0" max="500" value={form.total_icu} onChange={(e) => setForm({ ...form, total_icu: Number(e.target.value) })} required />
                </div>
                <div className="field">
                  <label htmlFor="occupiedICU">Currently Occupied ICU Beds</label>
                  <input
                    id="occupiedICU"
                    type="number"
                    min="0"
                    max={form.total_icu}
                    value={occupiedIcu}
                    onChange={(e) => {
                      const occ = Math.min(form.total_icu, Math.max(0, Number(e.target.value)));
                      setForm({ ...form, icu_beds_available: form.total_icu - occ });
                    }}
                    required
                  />
                </div>
              </div>

              <div className="field" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                <input
                  id="emergencyToggle"
                  type="checkbox"
                  checked={form.emergency_services}
                  onChange={(e) => setForm({ ...form, emergency_services: e.target.checked })}
                  style={{ width: 18, height: 18 }}
                />
                <label htmlFor="emergencyToggle" style={{ margin: 0, cursor: 'pointer' }}>24/7 Emergency &amp; Trauma Services Active</label>
              </div>

              <button type="submit" className="btn-primary btn-ripple" disabled={saving}>
                <span>{saving ? 'Saving...' : 'Save Profile & Broadcast Updates'}</span>
                <span style={{ fontSize: 16 }}>💾</span>
              </button>
            </form>
          </section>

          {/* Live Calculated Summary Preview Sidebar */}
          <aside className="summary-card">
            <div className="summary-badge">
              <span className="live-radar-dot" />
              <span>LIVE PREVIEW</span>
            </div>

            <h3>{form.name || 'Hospital Name'}</h3>
            <p className="summary-sub">Registry ID: {selectedId ? selectedId.slice(0, 8).toUpperCase() : 'RB-1001'} · {form.category}</p>

            <div className="summary-meta-block">
              <div className="summary-meta-item">
                <span>📍 Location</span>
                <strong>{form.address}, {form.city}</strong>
              </div>
              <div className="summary-meta-item">
                <span>📞 Emergency Contact</span>
                <strong>{form.phone || 'Not set'}</strong>
              </div>
              <div className="summary-meta-item">
                <span>🏥 Specialties</span>
                <strong>{form.specialties || 'General Medicine'}</strong>
              </div>
            </div>

            <div className="summary-stats-block">
              <div className="sum-stat">
                <span>Total Capacity</span>
                <strong>{form.total_beds}</strong>
              </div>
              <div className="sum-stat green">
                <span>Available Beds</span>
                <strong style={{ color: 'var(--rb-green)' }}>{form.available_beds}</strong>
              </div>
              <div className="sum-stat">
                <span>Total ICU</span>
                <strong>{form.total_icu}</strong>
              </div>
              <div className="sum-stat cyan">
                <span>Available ICU</span>
                <strong style={{ color: 'var(--rb-cyan)' }}>{form.icu_beds_available}</strong>
              </div>
            </div>

            <div className="occupancy-gauge-wrap">
              <div className="occupancy-labels">
                <span>Occupancy Rate</span>
                <strong>{occupancyPct}%</strong>
              </div>
              <div className="occupancy-track">
                <div className="occupancy-bar" style={{ width: `${occupancyPct}%` }} />
              </div>
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}
