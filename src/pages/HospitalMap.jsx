import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import Topbar from '../components/layout/Topbar';
import TurnByTurnPanel from '../components/maps/TurnByTurnPanel';
import useNavigation from '../components/maps/useNavigation';
import { hospitalService } from '../services/hospitalService';
import {
  getCurrentPosition, getLocationPermissionState, explainGeoError, reverseGeocode, searchPlace,
  getDistanceMatrix, formatDistance, formatDuration, etaClock, haversineMeters, pointAtAlong, watchPosition, clearWatch
} from '../services/geoService';
import { useToast } from '../context/ToastContext';

const CITY_VIEW = [30.7333, 76.7794];

const card = {
  padding: 14, borderRadius: 12, background: 'var(--rb-panel-solid, #0a2133)', border: '1px solid var(--rb-border, #1e3a5f)'
};
const field = {
  padding: '8px 12px', borderRadius: 8, border: '1px solid var(--rb-border)', background: 'rgba(0,0,0,0.2)',
  color: 'var(--rb-text-main, #fff)', fontSize: 13
};

function statusOf(h) {
  if ((h.available_beds || 0) === 0) return { label: 'Full', color: '#ef4444' };
  if ((h.available_beds || 0) < 15 || (h.icu_beds_available || 0) === 0) return { label: 'Limited', color: '#f59e0b' };
  return { label: 'Available', color: '#10b981' };
}

export default function HospitalMap() {
  const { showToast } = useToast();

  const [hospitals, setHospitals] = useState([]);
  const [userPos, setUserPos] = useState(null);          // {lat,lng,accuracy}
  const [userLabel, setUserLabel] = useState('');
  const [permission, setPermission] = useState('checking'); // checking | granted | prompt | denied | unsupported
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState('');
  const [distances, setDistances] = useState({});        // hospitalId -> {distanceM,durationMin,source}
  const [loadingDist, setLoadingDist] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [demoSpeed, setDemoSpeed] = useState(10);

  const [city, setCity] = useState('All');
  const [category, setCategory] = useState('All');
  const [specialty, setSpecialty] = useState('All');
  const [query, setQuery] = useState('');
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState([]);

  const mapEl = useRef(null);
  const mapRef = useRef(null);
  const hospLayer = useRef(null);
  const routeLayer = useRef(null);
  const userMarker = useRef(null);
  const vehicleMarker = useRef(null);
  const remainingLine = useRef(null);
  const lastDistOrigin = useRef(null);

  const navApi = useNavigation({
    onPosition: (p) => {
      // while navigating, the "user" is the moving vehicle
      if (vehicleMarker.current) vehicleMarker.current.setLatLng([p.lat, p.lng]);
    }
  });
  const { route, nav, active, voiceOn, setVoiceOn, prepare, start, stop, clear, position: navPos, error: navError } = navApi;

  /* ───────── load hospitals ───────── */
  useEffect(() => {
    hospitalService.getHospitals().then((list) => setHospitals(list.filter((h) => h.latitude != null)));
  }, []);

  /* ───────── map init ───────── */
  useEffect(() => {
    if (!mapEl.current || mapRef.current) return;
    const map = L.map(mapEl.current, { center: CITY_VIEW, zoom: 11, zoomControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© OpenStreetMap contributors'
    }).addTo(map);
    hospLayer.current = L.layerGroup().addTo(map);
    routeLayer.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 200);
    return () => { map.remove(); mapRef.current = null; };
  }, []);

  /* ───────── location permission + position ───────── */
  const locate = useCallback(async () => {
    setLocating(true);
    setLocError('');
    try {
      const p = await getCurrentPosition();
      setUserPos(p);
      setPermission('granted');
      showToast('Location detected — measuring real road distances', 'success', '📍');
      reverseGeocode(p.lat, p.lng).then(setUserLabel);
      mapRef.current?.setView([p.lat, p.lng], 13);
    } catch (e) {
      setLocError(explainGeoError(e));
      setPermission(e?.code === 1 ? 'denied' : e?.code === 0 ? 'unsupported' : 'prompt');
    } finally {
      setLocating(false);
    }
  }, [showToast]);

  useEffect(() => {
    let alive = true;
    getLocationPermissionState().then((s) => {
      if (!alive) return;
      setPermission(s === 'unsupported' ? 'unsupported' : s);
      if (s !== 'denied' && s !== 'unsupported') locate(); // triggers the browser's "Allow location?" popup
    });
    return () => { alive = false; };
  }, [locate]);

  // keep position fresh while the page is open (not while navigating — nav owns the position then)
  useEffect(() => {
    if (permission !== 'granted' || active) return undefined;
    const id = watchPosition((p) => {
      setUserPos((prev) => (!prev || haversineMeters(prev, p) > 150 ? p : prev));
    }, () => {});
    return () => clearWatch(id);
  }, [permission, active]);

  const setManualOrigin = (lat, lng, label) => {
    setUserPos({ lat, lng, accuracy: 0, manual: true });
    setUserLabel(label || `${lat.toFixed(4)}, ${lng.toFixed(4)}`);
    mapRef.current?.setView([lat, lng], 13);
    if (!label) reverseGeocode(lat, lng).then(setUserLabel);
  };

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;
    const onClick = (e) => {
      if (active) return;
      setManualOrigin(e.latlng.lat, e.latlng.lng);
      showToast('Pickup / start point moved to the clicked spot', 'info', '📍');
    };
    map.on('click', onClick);
    return () => map.off('click', onClick);
  }, [active, showToast]);

  /* ───────── real road distance from the user to every hospital ───────── */
  useEffect(() => {
    if (!userPos || !hospitals.length || active) return;
    if (lastDistOrigin.current && haversineMeters(lastDistOrigin.current, userPos) < 200) return;
    lastDistOrigin.current = { lat: userPos.lat, lng: userPos.lng };
    let alive = true;
    setLoadingDist(true);
    getDistanceMatrix(userPos, hospitals.map((h) => ({ lat: h.latitude, lng: h.longitude }))).then((rows) => {
      if (!alive) return;
      const map = {};
      hospitals.forEach((h, i) => { map[h.id] = rows[i]; });
      setDistances(map);
      setLoadingDist(false);
    });
    return () => { alive = false; };
  }, [userPos, hospitals, active]);

  /* ───────── filters + sorting (nearest first) ───────── */
  const cities = useMemo(() => ['All', ...Array.from(new Set(hospitals.map((h) => h.city).filter(Boolean)))], [hospitals]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return hospitals
      .filter((h) => (city === 'All' || h.city === city))
      .filter((h) => (category === 'All' || h.category === category))
      .filter((h) => specialty === 'All' || (h.specialties || []).some((s) => s.toLowerCase().includes(specialty.toLowerCase())))
      .filter((h) => !q || h.name.toLowerCase().includes(q) || (h.address || '').toLowerCase().includes(q) || (h.specialties || []).some((s) => s.toLowerCase().includes(q)))
      .map((h) => ({ h, d: distances[h.id] }))
      .sort((a, b) => (a.d && b.d ? a.d.distanceM - b.d.distanceM : a.d ? -1 : b.d ? 1 : 0));
  }, [hospitals, city, category, specialty, query, distances]);

  const selected = hospitals.find((h) => h.id === selectedId) || null;

  /* ───────── markers ───────── */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !hospLayer.current) return;
    hospLayer.current.clearLayers();
    shown.forEach(({ h, d }, idx) => {
      const st = statusOf(h);
      const nearest = userPos && d && idx === 0;
      const icon = L.divIcon({
        className: 'hospital-map-pin',
        html: `<div style="width:34px;height:34px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${st.color};border:2.5px solid ${nearest ? '#fde047' : '#fff'};display:flex;align-items:center;justify-content:center;box-shadow:0 5px 12px rgba(0,0,0,.4)"><span style="transform:rotate(45deg);font-size:16px">🏥</span></div>`,
        iconSize: [34, 34], iconAnchor: [17, 34]
      });
      const m = L.marker([h.latitude, h.longitude], { icon }).addTo(hospLayer.current);
      m.on('click', () => selectHospital(h.id));
      m.bindTooltip(`${h.name}${d ? ` · ${formatDistance(d.distanceM)} · ${formatDuration(d.durationMin)}` : ''}`, { direction: 'top', offset: [0, -30] });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, userPos]);

  /* ───────── user marker ───────── */
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (userMarker.current) { userMarker.current.remove(); userMarker.current = null; }
    if (!userPos || active) return;
    const icon = L.divIcon({
      className: 'rb-user-pin',
      html: `<div class="rb-user-dot"></div>`,
      iconSize: [22, 22], iconAnchor: [11, 11]
    });
    userMarker.current = L.marker([userPos.lat, userPos.lng], { icon, zIndexOffset: 1000 }).addTo(map)
      .bindTooltip(userPos.manual ? 'Start point (set manually)' : 'You are here');
    if (userPos.accuracy && userPos.accuracy < 2000 && !userPos.manual) {
      L.circle([userPos.lat, userPos.lng], { radius: userPos.accuracy, color: '#22c8ff', weight: 1, fillOpacity: 0.08 }).addTo(routeLayer.current);
    }
  }, [userPos, active]);

  /* ───────── route drawing ───────── */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !routeLayer.current) return;
    routeLayer.current.clearLayers();
    remainingLine.current = null;
    if (!route) return;
    L.polyline(route.coords, { color: '#05293f', weight: 10, opacity: 0.9 }).addTo(routeLayer.current);
    remainingLine.current = L.polyline(route.coords, { color: '#22d3ee', weight: 6, opacity: 0.95 }).addTo(routeLayer.current);
    if (!active) map.fitBounds(L.polyline(route.coords).getBounds(), { padding: [50, 50] });
  }, [route, active]);

  // shrink the highlighted line as the vehicle advances + follow it
  useEffect(() => {
    if (!active || !route || !nav || !remainingLine.current) return;
    const pt = pointAtAlong(route, nav.alongM);
    remainingLine.current.setLatLngs([[pt.lat, pt.lng], ...route.coords.slice(pt.idx + 1)]);
    mapRef.current?.setView([pt.lat, pt.lng], Math.max(mapRef.current.getZoom(), 16), { animate: true });
  }, [nav, route, active]);

  // vehicle marker lifecycle
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (active && navPos && !vehicleMarker.current) {
      const icon = L.divIcon({
        className: 'rb-vehicle', iconSize: [40, 40], iconAnchor: [20, 20],
        html: `<div style="width:40px;height:40px;border-radius:50%;background:#ef4444;border:3px solid #fff;display:flex;align-items:center;justify-content:center;font-size:20px;box-shadow:0 0 18px rgba(239,68,68,.8)">🚑</div>`
      });
      vehicleMarker.current = L.marker([navPos.lat, navPos.lng], { icon, zIndexOffset: 2000 }).addTo(map);
    }
    if (!active && vehicleMarker.current) { vehicleMarker.current.remove(); vehicleMarker.current = null; }
  }, [active, navPos]);

  /* ───────── actions ───────── */
  async function selectHospital(id) {
    const h = hospitals.find((x) => x.id === id);
    if (!h) return;
    setSelectedId(id);
    if (!userPos) {
      showToast('Allow location (or search your place) first so a route can be drawn', 'warning', '📍');
      mapRef.current?.setView([h.latitude, h.longitude], 14);
      return;
    }
    stop();
    setRouteLoading(true);
    const r = await prepare(userPos, { lat: h.latitude, lng: h.longitude });
    setRouteLoading(false);
    showToast(`Route ready: ${formatDistance(r.distanceM)} · ${formatDuration(r.durationMin)}`, 'success', '🧭');
  }

  const bestCardio = () => {
    setSpecialty('Cardiology');
    const pool = shown
      .filter(({ h }) => (h.specialties || []).some((s) => /cardio/i.test(s)) && (h.available_beds > 0))
      .sort((a, b) => (b.h.icu_beds_available - a.h.icu_beds_available) || ((a.d?.distanceM ?? 1e9) - (b.d?.distanceM ?? 1e9)));
    if (pool[0]) selectHospital(pool[0].h.id);
    else showToast('No cardiac capacity open right now', 'warning', '⚠');
  };

  const doPlaceSearch = async (e) => {
    e.preventDefault();
    const res = await searchPlace(placeQuery);
    setPlaceResults(res);
    if (!res.length) showToast('No place found — try a more specific name', 'warning', '🔎');
  };

  const clearRoute = () => { clear(); setSelectedId(null); };

  const selectedDist = selected ? distances[selected.id] : null;

  return (
    <>
      <style>{`
        .rb-user-dot{width:22px;height:22px;border-radius:50%;background:#3b82f6;border:3px solid #fff;box-shadow:0 0 0 0 rgba(59,130,246,.7);animation:rbPulse 1.8s infinite}
        @keyframes rbPulse{0%{box-shadow:0 0 0 0 rgba(59,130,246,.65)}70%{box-shadow:0 0 0 18px rgba(59,130,246,0)}100%{box-shadow:0 0 0 0 rgba(59,130,246,0)}}
        .rb-map-grid{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:18px}
        @media(max-width:1100px){.rb-map-grid{grid-template-columns:1fr}}
      `}</style>

      <Topbar
        eyebrow="EMERGENCY GEOSPATIAL MATRIX"
        title="Live Hospital Map & Navigation"
        rightContent={
          <button type="button" onClick={bestCardio} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px', borderRadius: 8, background: 'linear-gradient(135deg,#ef4444,#dc2626)', border: 'none', color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
            <span>❤️</span><span>Nearest Best Cardio Hospital</span>
          </button>
        }
      />

      <div style={{ padding: '0 28px 28px' }}>
        {/* Location status bar */}
        <div style={{ ...card, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginBottom: 14 }}>
          <span style={{ fontSize: 22 }}>{userPos ? '📍' : '🛰️'}</span>
          <div style={{ flex: '1 1 260px', minWidth: 0 }}>
            {userPos ? (
              <>
                <div style={{ fontSize: 11, color: 'var(--rb-text-muted)', fontWeight: 700 }}>
                  {userPos.manual ? 'START POINT (MANUAL)' : `YOUR LIVE LOCATION · ±${Math.round(userPos.accuracy || 0)} m`}
                </div>
                <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--rb-text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {userLabel || 'Detecting address…'}
                </div>
              </>
            ) : (
              <>
                <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--rb-text-main)' }}>
                  {locating ? 'Waiting for location permission…' : 'Location access needed'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--rb-text-muted)' }}>
                  {locError || 'Allow location in the browser popup so distances and routes are measured from where you actually are.'}
                </div>
              </>
            )}
          </div>
          <button type="button" onClick={locate} disabled={locating} className="btn-hero-primary" style={{ padding: '8px 16px', fontSize: 12 }}>
            {locating ? 'Locating…' : userPos && !userPos.manual ? '↻ Refresh location' : '📍 Allow location access'}
          </button>
          <form onSubmit={doPlaceSearch} style={{ display: 'flex', gap: 6, flex: '1 1 260px' }}>
            <input value={placeQuery} onChange={(e) => setPlaceQuery(e.target.value)} placeholder="…or type a place / address as start point" style={{ ...field, flex: 1 }} />
            <button type="submit" className="btn-hero-secondary" style={{ padding: '8px 12px', fontSize: 12 }}>Search</button>
          </form>
          {placeResults.length > 0 && (
            <div style={{ flexBasis: '100%', display: 'grid', gap: 4 }}>
              {placeResults.map((r) => (
                <button key={r.label} type="button" onClick={() => { setManualOrigin(r.lat, r.lng, r.label.split(',').slice(0, 3).join(',')); setPlaceResults([]); setPlaceQuery(''); }}
                  style={{ textAlign: 'left', padding: '6px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.04)', border: '1px solid var(--rb-border)', color: 'var(--rb-text-main)', fontSize: 12, cursor: 'pointer' }}>
                  📌 {r.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Filters */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 12 }}>
          {cities.map((c) => (
            <button key={c} type="button" onClick={() => setCity(c)}
              style={{ padding: '6px 14px', borderRadius: 20, fontSize: 12, fontWeight: 600, cursor: 'pointer', border: '1px solid', borderColor: city === c ? 'var(--rb-cyan)' : 'var(--rb-border)', background: city === c ? 'rgba(34,200,255,0.18)' : 'var(--rb-panel-solid)', color: city === c ? 'var(--rb-cyan)' : 'var(--rb-text-muted)' }}>
              {c === 'All' ? '🌟 All Cities' : c}
            </button>
          ))}
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search hospital / specialty…" style={{ ...field, flex: '1 1 200px' }} />
          <select value={category} onChange={(e) => setCategory(e.target.value)} style={field}>
            <option value="All">Govt + Private</option><option value="Government">🏛️ Government</option><option value="Private">🏥 Private</option>
          </select>
          <select value={specialty} onChange={(e) => setSpecialty(e.target.value)} style={field}>
            <option value="All">All specialties</option><option>Cardiology</option><option>Trauma</option><option>Neurology</option><option>Paediatrics</option><option>Burn</option><option>Oncology</option>
          </select>
        </div>

        <div className="rb-map-grid">
          <div style={{ position: 'relative', height: 640, borderRadius: 14, overflow: 'hidden', border: '1px solid var(--rb-border)', boxShadow: '0 8px 30px rgba(0,0,0,0.45)' }}>
            <div ref={mapEl} style={{ width: '100%', height: '100%' }} />
            <div style={{ position: 'absolute', top: 12, right: 12, zIndex: 1000, background: 'rgba(6,24,38,0.88)', border: '1px solid var(--rb-border)', borderRadius: 10, padding: '8px 12px', fontSize: 11, color: '#fff', display: 'grid', gap: 5 }}>
              {[['#10b981', 'Beds available'], ['#f59e0b', 'Limited'], ['#ef4444', 'Full']].map(([c, t]) => (
                <div key={t} style={{ display: 'flex', gap: 6, alignItems: 'center' }}><span style={{ width: 10, height: 10, borderRadius: '50%', background: c }} />{t}</div>
              ))}
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}><span style={{ width: 10, height: 10, borderRadius: '50%', background: '#3b82f6' }} />You</div>
            </div>
            {routeLoading && <div style={{ position: 'absolute', inset: 0, zIndex: 1001, display: 'grid', placeItems: 'center', background: 'rgba(0,0,0,0.35)', color: '#fff', fontWeight: 700 }}>Calculating best road route…</div>}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, height: 640, overflowY: 'auto' }}>
            {/* Route / navigation card */}
            <div style={card}>
              <h4 style={{ margin: '0 0 10px', fontSize: 13, color: 'var(--rb-cyan)' }}>🧭 Route &amp; Navigation</h4>
              {active && route ? (
                <TurnByTurnPanel route={route} nav={nav} voiceOn={voiceOn} onToggleVoice={() => setVoiceOn((v) => !v)} onStop={stop} />
              ) : route && selected ? (
                <div style={{ display: 'grid', gap: 10 }}>
                  <div>
                    <small style={{ color: 'var(--rb-text-muted)' }}>FROM {userLabel ? `· ${userLabel.split(',')[0]}` : ''}</small>
                    <strong style={{ display: 'block', fontSize: 13, color: 'var(--rb-text-main)' }}>➔ {selected.name}</strong>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8 }}>
                    {[['Distance', formatDistance(route.distanceM)], ['Ambulance ETA', formatDuration(route.durationMin)], ['Arrive by', etaClock(route.durationMin)]].map(([k, v]) => (
                      <div key={k} style={{ padding: '8px 6px', textAlign: 'center', borderRadius: 10, background: 'rgba(34,200,255,0.08)', border: '1px solid rgba(34,200,255,0.25)' }}>
                        <small style={{ fontSize: 10, color: 'var(--rb-text-muted)' }}>{k}</small>
                        <b style={{ display: 'block', fontSize: 15, color: 'var(--rb-teal)' }}>{v}</b>
                      </div>
                    ))}
                  </div>
                  <small style={{ color: 'var(--rb-text-muted)' }}>Source: {route.source}</small>
                  <button type="button" className="btn-hero-primary" style={{ padding: '10px', fontSize: 13 }} onClick={() => start({ simulate: false })}>
                    ▶ Start navigation (live GPS)
                  </button>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <select value={demoSpeed} onChange={(e) => setDemoSpeed(Number(e.target.value))} style={{ ...field, flex: 1, padding: '6px 8px', fontSize: 12 }}>
                      <option value={1}>Demo 1× speed</option><option value={5}>Demo 5×</option><option value={10}>Demo 10×</option><option value={30}>Demo 30×</option>
                    </select>
                    <button type="button" className="btn-hero-secondary" style={{ padding: '6px 12px', fontSize: 12 }} onClick={() => start({ simulate: true, multiplier: demoSpeed })}>
                      🎬 Demo drive
                    </button>
                  </div>
                  <details style={{ fontSize: 12, color: 'var(--rb-text-main)' }}>
                    <summary style={{ cursor: 'pointer', color: 'var(--rb-text-muted)' }}>All {route.steps.length} directions</summary>
                    <ol style={{ margin: '8px 0 0', paddingLeft: 18, display: 'grid', gap: 4 }}>
                      {route.steps.map((s, i) => (<li key={i}>{s.instruction} <span style={{ color: 'var(--rb-text-muted)' }}>· {formatDistance(s.distanceM)}</span></li>))}
                    </ol>
                  </details>
                  <button type="button" onClick={clearRoute} style={{ background: 'transparent', border: 'none', color: 'var(--rb-text-muted)', cursor: 'pointer', fontSize: 12 }}>✕ Clear route</button>
                </div>
              ) : (
                <div style={{ padding: 10, textAlign: 'center', background: 'rgba(0,0,0,0.15)', borderRadius: 8, fontSize: 12, color: 'var(--rb-text-muted)' }}>
                  {userPos ? 'Pick any hospital (marker or list) to draw the road route with live turn-by-turn directions.' : 'Allow location access or search your place, then pick a hospital.'}
                </div>
              )}
              {navError && <div style={{ marginTop: 8, color: '#f87171', fontSize: 12 }}>⚠ {navError}</div>}
            </div>

            {/* Hospital list */}
            <div style={{ ...card, flex: 1, minHeight: 200, overflowY: 'auto' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--rb-text-muted)' }}>
                  {userPos ? 'NEAREST FIRST · ROAD DISTANCE' : 'HOSPITALS'} ({shown.length})
                </span>
                {loadingDist && <span style={{ fontSize: 11, color: 'var(--rb-cyan)' }}>measuring…</span>}
              </div>
              <div style={{ display: 'grid', gap: 10 }}>
                {shown.map(({ h, d }, i) => {
                  const st = statusOf(h);
                  const isSel = selectedId === h.id;
                  return (
                    <div key={h.id} onClick={() => selectHospital(h.id)}
                      style={{ padding: 10, borderRadius: 8, cursor: 'pointer', background: isSel ? 'rgba(34,200,255,0.15)' : 'rgba(255,255,255,0.03)', border: isSel ? '1px solid var(--rb-cyan)' : '1px solid var(--rb-border)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--rb-text-main)' }}>{userPos && d && i === 0 ? '⭐ ' : ''}{h.name}</span>
                        {h.category === 'Government' && <span style={{ fontSize: 9, fontWeight: 800, background: '#0284c7', color: '#fff', padding: '1px 5px', borderRadius: 4, height: 'fit-content' }}>GOVT</span>}
                      </div>
                      <div style={{ fontSize: 12, margin: '4px 0', color: d ? 'var(--rb-teal)' : 'var(--rb-text-muted)', fontWeight: 700 }}>
                        {d ? `🚗 ${formatDistance(d.distanceM)} · ${formatDuration(d.durationMin)}${d.source === 'estimate' ? ' (est.)' : ''}` : userPos ? 'calculating…' : '📍 enable location to see distance'}
                        <span style={{ color: 'var(--rb-text-muted)', fontWeight: 400 }}> · {h.city}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                        <span style={{ color: st.color }}>● {st.label} · Beds {h.available_beds}/{h.total_beds}</span>
                        <span style={{ color: h.icu_beds_available > 0 ? 'var(--rb-cyan)' : '#ef4444' }}>ICU {h.icu_beds_available}</span>
                      </div>
                    </div>
                  );
                })}
                {shown.length === 0 && <div style={{ color: 'var(--rb-text-muted)', fontSize: 12 }}>No hospitals match these filters.</div>}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
