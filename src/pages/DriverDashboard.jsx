import React, { useState, useEffect, useRef } from 'react';
import Topbar from '../components/layout/Topbar';
import { transferService } from '../services/transferService';
import { ambulanceService } from '../services/ambulanceService';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function DriverDashboard() {
  const { profile } = useAuth();
  const { showToast } = useToast();

  const [transfers, setTransfers] = useState([]);
  const [ambulances, setAmbulances] = useState([]);
  const [selectedAmbId, setSelectedAmbId] = useState('');
  const [gpsActive, setGpsActive] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [lastCoords, setLastCoords] = useState(null);
  const watchIdRef = useRef(null);

  const loadData = async () => {
    const [tList, aList] = await Promise.all([
      transferService.getTransfers(),
      ambulanceService.getAmbulances()
    ]);
    setTransfers(tList);
    setAmbulances(aList);
    if (!selectedAmbId && aList.length > 0) {
      setSelectedAmbId(aList[0].id);
    }
  };

  useEffect(() => {
    loadData();
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const activeTransfer = transfers.find(
    (t) => t.ambulance_id === selectedAmbId && t.status !== 'Completed'
  ) || transfers.find((t) => t.status !== 'Completed');

  const startLiveGps = () => {
    setGpsError('');
    if (!navigator.geolocation) {
      setGpsError('Browser Geolocation API is not supported on this device.');
      return;
    }
    if (!selectedAmbId) {
      showToast('Select your ambulance unit first', 'warning', '⚠');
      return;
    }

    const pushPosition = async (pos) => {
      const { latitude, longitude, speed, heading, accuracy } = pos.coords;
      const speedKmh = speed ? Math.round(speed * 3.6) : 0;
      setLastCoords({ latitude, longitude, accuracy: Math.round(accuracy || 0), time: new Date().toLocaleTimeString() });
      setGpsActive(true);

      await ambulanceService.updateLiveLocation(selectedAmbId, {
        latitude,
        longitude,
        speed_kmh: speedKmh,
        heading: heading || 0,
        accuracy_meters: accuracy || 15,
        transferId: activeTransfer?.id || null,
        gps_active: true
      });

      if (activeTransfer?.receiving_lat && activeTransfer?.receiving_lng) {
        const route = await ambulanceService.fetchOsrmRoute(
          latitude,
          longitude,
          activeTransfer.receiving_lat,
          activeTransfer.receiving_lng
        );
        await transferService.updateTransfer(activeTransfer.id, {
          remaining_distance_km: route.distanceKm,
          estimated_minutes: route.durationMinutes
        });
      }
    };

    watchIdRef.current = navigator.geolocation.watchPosition(
      pushPosition,
      (err) => {
        setGpsError(`GPS permission/signal error: ${err.message}. Ensure location permission is granted over HTTPS or localhost.`);
        setGpsActive(false);
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
    );
    showToast('Live GPS sharing started (Browser Geolocation API)', 'success', '📡');
  };

  const stopLiveGps = async () => {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setGpsActive(false);
    if (selectedAmbId) {
      await ambulanceService.stopLiveLocation(selectedAmbId);
    }
    showToast('Live GPS sharing stopped', 'info', '🛑');
  };

  const handleStatusStep = async (nextStatus) => {
    if (!activeTransfer) return;
    await transferService.updateTransfer(activeTransfer.id, { status: nextStatus });
    if (nextStatus === 'Completed') {
      await stopLiveGps();
    }
    showToast(`Journey updated: ${nextStatus}`, 'success', '🚑');
    loadData();
  };

  return (
    <>
      <Topbar
        eyebrow="DRIVER OPERATIONS PORTAL"
        title="Ambulance Driver Dashboard"
        rightContent={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="live-sync-badge" style={{ borderColor: gpsActive ? '#14e4b8' : 'rgba(148,163,184,0.3)' }}>
              <span className="live-dot" style={{ background: gpsActive ? '#14e4b8' : '#64748b' }} />
              <span>{gpsActive ? 'GPS SHARING ACTIVE' : 'GPS STANDBY'}</span>
            </span>
          </div>
        }
      />

      <div style={{ padding: '0 32px 32px', display: 'grid', gap: 20 }}>
        {/* Important Browser GPS Notice */}
        <div style={{ padding: '10px 14px', borderRadius: 10, background: 'rgba(34,200,255,0.08)', border: '1px solid rgba(34,200,255,0.25)', fontSize: 12, color: '#cbd5e1' }}>
          📡 <strong>Live GPS Tracking Notice:</strong> Uses the Browser Geolocation API with your explicit permission. Keep this Driver Dashboard tab open while en route so live coordinates continue streaming to the hospital command map.
        </div>

        {/* Driver & Ambulance Selection */}
        <section className="chart-card fade-in-up">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h3 style={{ fontSize: 15 }}>Driver: {profile?.display_name || 'On-Duty Driver'}</h3>
              <p style={{ fontSize: 12, color: '#94a3b8' }}>Select your assigned ambulance unit to stream real-time GPS coordinates.</p>
            </div>
            <select
              value={selectedAmbId}
              onChange={(e) => setSelectedAmbId(e.target.value)}
              style={{ padding: '9px 12px', borderRadius: 10, background: '#0b1526', color: '#fff', border: '1px solid rgba(34,200,255,0.3)' }}
            >
              {ambulances.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.ambulance_code} ({a.vehicle_number}) · {a.driver?.full_name}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', gap: 12, marginTop: 16, flexWrap: 'wrap' }}>
            {!gpsActive ? (
              <button type="button" onClick={startLiveGps} className="btn-hero-primary" style={{ padding: '10px 18px', fontSize: 13 }}>
                📡 Grant GPS &amp; Start Live Location Sharing
              </button>
            ) : (
              <button type="button" onClick={stopLiveGps} style={{ padding: '10px 18px', borderRadius: 10, background: '#ef4444', color: '#fff', border: 'none', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                🛑 Stop Location Sharing
              </button>
            )}
          </div>

          {gpsError && (
            <p style={{ color: '#f87171', fontSize: 12, marginTop: 10 }}>⚠ {gpsError}</p>
          )}
          {lastCoords && (
            <div style={{ marginTop: 12, padding: 10, borderRadius: 8, background: 'rgba(20,228,184,0.08)', border: '1px solid rgba(20,228,184,0.25)', fontSize: 12 }}>
              <strong>Live Coordinates:</strong> {lastCoords.latitude.toFixed(5)}, {lastCoords.longitude.toFixed(5)} · Accuracy ±{lastCoords.accuracy}m · Last sent {lastCoords.time}
            </div>
          )}
        </section>

        {/* Assigned Transfer Controls */}
        <section className="chart-card fade-in-up">
          <h3 style={{ fontSize: 16, marginBottom: 12 }}>Assigned Patient Transfer</h3>
          {!activeTransfer ? (
            <p style={{ color: '#94a3b8', fontSize: 13 }}>No active transfer assigned right now.</p>
          ) : (
            <div style={{ display: 'grid', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, padding: 14, borderRadius: 12, background: 'rgba(15,23,42,0.75)' }}>
                <div>
                  <span style={{ fontSize: 11, color: '#94a3b8' }}>TRANSFER &amp; PATIENT</span>
                  <div style={{ fontWeight: 700, fontSize: 15, color: '#22c8ff' }}>{activeTransfer.transfer_code} · {activeTransfer.patient_name}</div>
                  <div style={{ fontSize: 12, color: '#cbd5e1' }}>{activeTransfer.condition}</div>
                </div>
                <div>
                  <span style={{ fontSize: 11, color: '#94a3b8' }}>PICKUP LOCATION</span>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{activeTransfer.sending_hospital_name}</div>
                </div>
                <div>
                  <span style={{ fontSize: 11, color: '#94a3b8' }}>DESTINATION HOSPITAL</span>
                  <div style={{ fontWeight: 600, fontSize: 14, color: '#14e4b8' }}>{activeTransfer.receiving_hospital_name}</div>
                </div>
                <div>
                  <span style={{ fontSize: 11, color: '#94a3b8' }}>CURRENT STATUS</span>
                  <div style={{ fontWeight: 700, fontSize: 14, color: '#f5b738' }}>{activeTransfer.status}</div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button type="button" onClick={() => handleStatusStep('Driver En Route')} className="btn-hero-secondary" style={{ padding: '9px 14px', fontSize: 12 }}>
                  1. Accept &amp; Start Journey
                </button>
                <button type="button" onClick={() => handleStatusStep('Patient Picked Up')} className="btn-hero-secondary" style={{ padding: '9px 14px', fontSize: 12 }}>
                  2. Mark Patient Picked Up
                </button>
                <button type="button" onClick={() => handleStatusStep('In Transit')} className="btn-hero-secondary" style={{ padding: '9px 14px', fontSize: 12 }}>
                  3. In Transit
                </button>
                <button type="button" onClick={() => handleStatusStep('Arrived')} className="btn-hero-secondary" style={{ padding: '9px 14px', fontSize: 12, borderColor: '#22c8ff', color: '#22c8ff' }}>
                  4. Mark Patient Arrived
                </button>
                <button type="button" onClick={() => handleStatusStep('Completed')} className="btn-hero-primary" style={{ padding: '9px 14px', fontSize: 12 }}>
                  5. Complete Journey
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
