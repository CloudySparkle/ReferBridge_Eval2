import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import Topbar from '../components/layout/Topbar';
import { ambulanceService } from '../services/ambulanceService';
import { transferService } from '../services/transferService';
import { hospitalService } from '../services/hospitalService';
import { useToast } from '../context/ToastContext';

export default function AmbulanceTracking() {
  const { showToast } = useToast();
  const [ambulances, setAmbulances] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [hospitals, setHospitals] = useState([]);
  const [selectedAmbId, setSelectedAmbId] = useState('');
  const [routeInfo, setRouteInfo] = useState(null);
  const [mapReady, setMapReady] = useState(false);

  // Add ambulance form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newAmb, setNewAmb] = useState({ ambulance_code: '', vehicle_number: '', ambulance_type: 'ALS', driver_id: '' });

  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const routeLayerRef = useRef(null);

  const loadAll = async () => {
    const [aList, dList, tList, hList] = await Promise.all([
      ambulanceService.getAmbulances(),
      ambulanceService.getDrivers(),
      transferService.getTransfers(),
      hospitalService.getHospitals()
    ]);
    setAmbulances(aList);
    setDrivers(dList);
    setTransfers(tList);
    setHospitals(hList);
    if (!selectedAmbId && aList.length > 0) setSelectedAmbId(aList[0].id);
  };

  useEffect(() => {
    loadAll();
    const unsub = ambulanceService.subscribeToLiveUpdates(() => {
      loadAll();
    });
    return unsub;
  }, []);

  // Load Leaflet assets
  useEffect(() => {
    let active = true;
    if (!document.getElementById('leaflet-css')) {
      const link = document.createElement('link');
      link.id = 'leaflet-css';
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(link);
    }
    if (typeof window.L === 'undefined') {
      const script = document.createElement('script');
      script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      script.onload = () => { if (active) setMapReady(true); };
      document.body.appendChild(script);
    } else {
      setMapReady(true);
    }
    return () => {
      active = false;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // Initialize map
  useEffect(() => {
    if (!mapReady || !mapContainerRef.current || mapRef.current) return;
    const L = window.L;
    const map = L.map(mapContainerRef.current).setView([30.7333, 76.7794], 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
  }, [mapReady]);

  // Update markers & OSRM road route
  useEffect(() => {
    if (!mapRef.current || !window.L) return;
    const L = window.L;
    layerRef.current.clearLayers();
    routeLayerRef.current.clearLayers();

    ambulances.forEach((amb) => {
      if (!amb.current_lat || !amb.current_lng) return;
      const isSelected = amb.id === selectedAmbId;
      const icon = L.divIcon({
        className: 'custom-amb-pin',
        html: `<div style="background:${amb.gps_active ? '#14e4b8' : '#22c8ff'};color:#04121f;padding:4px 8px;border-radius:999px;font-weight:800;font-size:11px;border:2px solid ${isSelected ? '#fff' : '#0f172a'};box-shadow:0 2px 10px rgba(0,0,0,0.5);white-space:nowrap;">🚑 ${amb.ambulance_code}</div>`
      });
      const marker = L.marker([amb.current_lat, amb.current_lng], { icon }).addTo(layerRef.current);
      marker.bindPopup(`<b>${amb.ambulance_code}</b> (${amb.vehicle_number})<br/>Driver: ${amb.driver?.full_name || 'N/A'}<br/>GPS: ${amb.gps_active ? 'LIVE' : 'Standby'}`);
      marker.on('click', () => setSelectedAmbId(amb.id));
    });

    const selectedAmb = ambulances.find((a) => a.id === selectedAmbId);
    const activeTrf = transfers.find((t) => t.ambulance_id === selectedAmbId && t.status !== 'Completed');

    if (selectedAmb?.current_lat && activeTrf?.receiving_lat) {
      const destIcon = L.divIcon({
        className: 'custom-hosp-pin',
        html: `<div style="background:#f5b738;color:#04121f;padding:4px 8px;border-radius:8px;font-weight:700;font-size:11px;white-space:nowrap;">🏥 ${activeTrf.receiving_hospital_name}</div>`
      });
      L.marker([activeTrf.receiving_lat, activeTrf.receiving_lng], { icon: destIcon }).addTo(layerRef.current);

      ambulanceService
        .fetchOsrmRoute(selectedAmb.current_lat, selectedAmb.current_lng, activeTrf.receiving_lat, activeTrf.receiving_lng)
        .then((res) => {
          setRouteInfo(res);
          if (routeLayerRef.current && res.coords?.length > 1) {
            routeLayerRef.current.clearLayers();
            L.polyline(res.coords, { color: '#14e4b8', weight: 4, opacity: 0.85 }).addTo(routeLayerRef.current);
          }
        });
    } else {
      setRouteInfo(null);
    }
  }, [ambulances, transfers, selectedAmbId, mapReady]);

  const handleAddAmbulance = async (e) => {
    e.preventDefault();
    if (!newAmb.ambulance_code || !newAmb.vehicle_number) return;
    await ambulanceService.addAmbulance({
      ...newAmb,
      driver_id: newAmb.driver_id || drivers[0]?.id,
      hospital_id: hospitals[0]?.id
    });
    showToast(`Ambulance ${newAmb.ambulance_code} registered!`, 'success', '🚑');
    setNewAmb({ ambulance_code: '', vehicle_number: '', ambulance_type: 'ALS', driver_id: '' });
    setShowAddForm(false);
    loadAll();
  };

  const selectedAmb = ambulances.find((a) => a.id === selectedAmbId);
  const selectedTransfer = transfers.find((t) => t.ambulance_id === selectedAmbId && t.status !== 'Completed');

  return (
    <>
      <Topbar
        eyebrow="FLEET & LIVE TELEMETRY"
        title="Live Ambulance GPS Tracking"
        rightContent={
          <div style={{ display: 'flex', gap: 10 }}>
            <Link to="/driver" className="topbar-cmd-chip" style={{ textDecoration: 'none' }}>
              📡 Open Driver GPS Portal
            </Link>
            <button type="button" className="btn-hero-primary" style={{ padding: '8px 14px', fontSize: 12 }} onClick={() => setShowAddForm((v) => !v)}>
              + Register Ambulance
            </button>
          </div>
        }
      />

      <div style={{ padding: '0 32px 32px', display: 'grid', gap: 20 }}>
        {showAddForm && (
          <section className="chart-card fade-in-up">
            <h3 style={{ fontSize: 15, marginBottom: 10 }}>Register New Ambulance Unit</h3>
            <form onSubmit={handleAddAmbulance} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <input placeholder="Code (e.g. AMB-104)" value={newAmb.ambulance_code} onChange={(e) => setNewAmb({ ...newAmb, ambulance_code: e.target.value })} required style={{ padding: '8px 10px', borderRadius: 8, background: '#0b1526', color: '#fff', border: '1px solid rgba(148,163,184,0.25)' }} />
              <input placeholder="Reg No (e.g. PB-65-X-9901)" value={newAmb.vehicle_number} onChange={(e) => setNewAmb({ ...newAmb, vehicle_number: e.target.value })} required style={{ padding: '8px 10px', borderRadius: 8, background: '#0b1526', color: '#fff', border: '1px solid rgba(148,163,184,0.25)' }} />
              <select value={newAmb.ambulance_type} onChange={(e) => setNewAmb({ ...newAmb, ambulance_type: e.target.value })} style={{ padding: '8px 10px', borderRadius: 8, background: '#0b1526', color: '#fff', border: '1px solid rgba(148,163,184,0.25)' }}>
                <option value="ALS">ALS (Advanced Life Support)</option>
                <option value="BLS">BLS (Basic Life Support)</option>
                <option value="Cardiac">Cardiac Care</option>
                <option value="Neonatal">Neonatal</option>
              </select>
              <select value={newAmb.driver_id} onChange={(e) => setNewAmb({ ...newAmb, driver_id: e.target.value })} style={{ padding: '8px 10px', borderRadius: 8, background: '#0b1526', color: '#fff', border: '1px solid rgba(148,163,184,0.25)' }}>
                {drivers.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
              </select>
              <button type="submit" className="btn-hero-primary" style={{ padding: '8px 16px', fontSize: 12 }}>Save Unit</button>
            </form>
          </section>
        )}

        {/* Map + Telemetry Split */}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(280px, 1fr)', gap: 20 }}>
          <section className="chart-card" style={{ padding: 0, overflow: 'hidden', minHeight: 420 }}>
            <div ref={mapContainerRef} style={{ width: '100%', height: 440, background: '#0b1526' }} />
          </section>

          <section className="chart-card" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
            <h3 style={{ fontSize: 15 }}>Selected Unit Telemetry</h3>
            {selectedAmb ? (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 18, color: '#22c8ff' }}>{selectedAmb.ambulance_code}</strong>
                  <span style={{ fontSize: 11, padding: '3px 8px', borderRadius: 999, background: selectedAmb.gps_active ? 'rgba(20,228,184,0.15)' : 'rgba(148,163,184,0.15)', color: selectedAmb.gps_active ? '#14e4b8' : '#94a3b8' }}>
                    {selectedAmb.gps_active ? '● LIVE GPS' : '○ GPS Standby'}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: '#cbd5e1', display: 'grid', gap: 6 }}>
                  <div>Vehicle: <strong>{selectedAmb.vehicle_number}</strong> ({selectedAmb.ambulance_type})</div>
                  <div>Driver: <strong>{selectedAmb.driver?.full_name || 'N/A'}</strong> ({selectedAmb.driver?.phone || ''})</div>
                  <div>Status: <strong style={{ textTransform: 'uppercase', color: '#f5b738' }}>{selectedAmb.status}</strong></div>
                  <div>Last GPS Update: <strong>{selectedAmb.last_location_at ? new Date(selectedAmb.last_location_at).toLocaleTimeString() : 'Awaiting driver GPS'}</strong></div>
                </div>

                {selectedTransfer && (
                  <div style={{ padding: 10, borderRadius: 10, background: 'rgba(20,228,184,0.08)', border: '1px solid rgba(20,228,184,0.25)', fontSize: 12 }}>
                    <strong style={{ color: '#14e4b8' }}>Active Transfer: {selectedTransfer.transfer_code}</strong>
                    <div>Patient: {selectedTransfer.patient_name}</div>
                    <div>Destination: {selectedTransfer.receiving_hospital_name}</div>
                    {routeInfo && (
                      <div style={{ marginTop: 4, color: '#22c8ff', fontWeight: 700 }}>
                        Road Distance: {routeInfo.distanceKm} km · ETA: ~{routeInfo.durationMinutes} min ({routeInfo.source})
                      </div>
                    )}
                    {routeInfo && routeInfo.durationMinutes > 30 && (
                      <div style={{ marginTop: 4, color: '#f87171', fontWeight: 700 }}>
                        ⚠ Delayed Arrival Alert (&gt; 30 min ETA)
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <p style={{ fontSize: 12, color: '#94a3b8' }}>Select an ambulance to inspect telemetry.</p>
            )}
          </section>
        </div>

        {/* Fleet Table */}
        <section className="chart-card">
          <h3 style={{ fontSize: 15, marginBottom: 12 }}>Ambulance Fleet &amp; Assignment Overview ({ambulances.length})</h3>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: '#94a3b8', borderBottom: '1px solid rgba(148,163,184,0.2)' }}>
                  <th style={{ padding: '8px 10px' }}>Code</th>
                  <th style={{ padding: '8px 10px' }}>Vehicle</th>
                  <th style={{ padding: '8px 10px' }}>Type</th>
                  <th style={{ padding: '8px 10px' }}>Driver</th>
                  <th style={{ padding: '8px 10px' }}>Status</th>
                  <th style={{ padding: '8px 10px' }}>GPS</th>
                </tr>
              </thead>
              <tbody>
                {ambulances.map((a) => (
                  <tr
                    key={a.id}
                    onClick={() => setSelectedAmbId(a.id)}
                    style={{
                      cursor: 'pointer',
                      borderBottom: '1px solid rgba(148,163,184,0.1)',
                      background: a.id === selectedAmbId ? 'rgba(34,200,255,0.08)' : 'transparent'
                    }}
                  >
                    <td style={{ padding: '10px', fontWeight: 700, color: '#22c8ff' }}>{a.ambulance_code}</td>
                    <td style={{ padding: '10px' }}>{a.vehicle_number}</td>
                    <td style={{ padding: '10px' }}>{a.ambulance_type}</td>
                    <td style={{ padding: '10px' }}>{a.driver?.full_name || 'Unassigned'}</td>
                    <td style={{ padding: '10px', textTransform: 'capitalize' }}>{a.status}</td>
                    <td style={{ padding: '10px', color: a.gps_active ? '#14e4b8' : '#64748b' }}>{a.gps_active ? 'LIVE' : 'Standby'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  );
}
