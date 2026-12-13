/**
 * geoService — all real-world location / routing logic in one place.
 *
 * Free, key-less public APIs used (no signup needed):
 *   • Browser Geolocation API ............ user / driver live position
 *   • OSRM  (router.project-osrm.org) .... road route, turn-by-turn steps, distance/ETA matrix
 *   • Nominatim (OpenStreetMap) .......... reverse geocoding + place search
 *   • Overpass API (OpenStreetMap) ....... real hospitals near any point (for long transfers)
 *   • Web Speech API (speechSynthesis) ... spoken turn-by-turn directions
 *
 * Every network call has a timeout and a graceful offline fallback (Haversine x road factor),
 * so the UI never breaks if a public server is slow.
 */

const OSRM = 'https://router.project-osrm.org';
const NOMINATIM = 'https://nominatim.openstreetmap.org';
const OVERPASS = 'https://overpass-api.de/api/interpreter';

/** Ambulances run with siren / green-corridor priority, so they beat normal car ETAs a bit. */
export const AMBULANCE_SPEED_FACTOR = 0.85;
/** Straight-line → road-distance multiplier used ONLY when OSRM is unreachable. */
const ROAD_FACTOR = 1.3;
const FALLBACK_SPEED_KMH = 45;

/* ───────────────────────── basic math ───────────────────────── */

export function haversineMeters(a, b) {
  const R = 6371000;
  const toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

export function bearingDeg(a, b) {
  const toRad = (x) => (x * Math.PI) / 180;
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x =
    Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) -
    Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

export function formatDistance(meters) {
  if (meters == null || Number.isNaN(meters)) return '—';
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`;
  return `${(meters / 1000).toFixed(meters < 10000 ? 1 : 0)} km`;
}

export function formatDuration(minutes) {
  if (minutes == null || Number.isNaN(minutes)) return '—';
  const m = Math.max(1, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

export function formatClock(date) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function etaClock(minutesFromNow) {
  return formatClock(new Date(Date.now() + minutesFromNow * 60000));
}

async function fetchJson(url, { timeoutMs = 9000, init } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/* ───────────────────────── user location ───────────────────────── */

export function isGeolocationSupported() {
  return typeof navigator !== 'undefined' && 'geolocation' in navigator;
}

/** 'granted' | 'prompt' | 'denied' | 'unsupported' */
export async function getLocationPermissionState() {
  if (!isGeolocationSupported()) return 'unsupported';
  try {
    if (navigator.permissions?.query) {
      const p = await navigator.permissions.query({ name: 'geolocation' });
      return p.state;
    }
  } catch { /* some browsers (Safari) do not support this query */ }
  return 'prompt';
}

/** Asks the browser for permission (shows the native "Allow location" popup). */
export function getCurrentPosition({ highAccuracy = true, timeoutMs = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!isGeolocationSupported()) {
      reject(Object.assign(new Error('Geolocation is not supported on this browser.'), { code: 0 }));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          speedKmh: pos.coords.speed ? pos.coords.speed * 3.6 : 0,
          heading: pos.coords.heading ?? null
        }),
      (err) => reject(err),
      { enableHighAccuracy: highAccuracy, timeout: timeoutMs, maximumAge: 5000 }
    );
  });
}

export function watchPosition(onPos, onErr) {
  if (!isGeolocationSupported()) return null;
  return navigator.geolocation.watchPosition(
    (pos) =>
      onPos({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        speedKmh: pos.coords.speed ? pos.coords.speed * 3.6 : 0,
        heading: pos.coords.heading ?? null
      }),
    onErr,
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 }
  );
}

export function clearWatch(id) {
  if (id != null && isGeolocationSupported()) navigator.geolocation.clearWatch(id);
}

export function explainGeoError(err) {
  if (!err) return 'Could not read your location.';
  if (err.code === 1)
    return 'Location permission was denied. Click the 🔒 icon in the address bar → allow Location → reload. You can also search your place manually.';
  if (err.code === 2) return 'Your device could not determine its position (GPS/Wi-Fi unavailable).';
  if (err.code === 3) return 'Location request timed out. Please try again.';
  return err.message || 'Could not read your location.';
}

/* ───────────────────────── geocoding (Nominatim) ───────────────────────── */

const geoCache = new Map();

export async function reverseGeocode(lat, lng) {
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  if (geoCache.has(key)) return geoCache.get(key);
  try {
    const d = await fetchJson(
      `${NOMINATIM}/reverse?format=jsonv2&zoom=16&addressdetails=1&lat=${lat}&lon=${lng}`,
      { timeoutMs: 7000 }
    );
    const a = d.address || {};
    const parts = [
      a.road || a.neighbourhood || a.suburb,
      a.suburb || a.city_district,
      a.city || a.town || a.village || a.county,
      a.state
    ].filter(Boolean);
    const label = [...new Set(parts)].slice(0, 3).join(', ') || d.display_name || 'Your location';
    geoCache.set(key, label);
    return label;
  } catch {
    return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  }
}

export async function searchPlace(query) {
  if (!query || query.trim().length < 3) return [];
  try {
    const d = await fetchJson(
      `${NOMINATIM}/search?format=jsonv2&limit=5&countrycodes=in&q=${encodeURIComponent(query)}`,
      { timeoutMs: 8000 }
    );
    return d.map((r) => ({ label: r.display_name, lat: Number(r.lat), lng: Number(r.lon) }));
  } catch {
    return [];
  }
}

/* ───────────────────────── routing (OSRM) ───────────────────────── */

const MODIFIER_TEXT = {
  'sharp left': 'Take a sharp left',
  left: 'Turn left',
  'slight left': 'Keep slightly left',
  straight: 'Continue straight',
  'slight right': 'Keep slightly right',
  right: 'Turn right',
  'sharp right': 'Take a sharp right',
  uturn: 'Make a U-turn'
};

function buildInstruction(step) {
  const m = step.maneuver || {};
  const road = step.name ? ` onto ${step.name}` : '';
  const onRoad = step.name ? ` on ${step.name}` : '';
  switch (m.type) {
    case 'depart':
      return `Start${step.name ? ` on ${step.name}` : ''}${m.modifier && m.modifier !== 'straight' ? `, head ${m.modifier}` : ''}`;
    case 'arrive':
      return m.modifier === 'left'
        ? 'Arrive — destination is on your left'
        : m.modifier === 'right'
          ? 'Arrive — destination is on your right'
          : 'You have arrived at your destination';
    case 'roundabout':
    case 'rotary':
      return `At the roundabout take exit ${m.exit || ''}${road}`.replace('exit  ', 'the exit ');
    case 'merge':
      return `Merge ${m.modifier || ''}${road}`.replace('  ', ' ');
    case 'fork':
      return `Keep ${m.modifier?.includes('left') ? 'left' : 'right'} at the fork${road}`;
    case 'on ramp':
      return `Take the ramp${road}`;
    case 'off ramp':
      return `Take the exit${road}`;
    case 'end of road':
      return `${MODIFIER_TEXT[m.modifier] || 'Turn'} at the end of the road${road}`;
    case 'continue':
      return `${MODIFIER_TEXT[m.modifier] || 'Continue straight'}${onRoad}`;
    default:
      return `${MODIFIER_TEXT[m.modifier] || 'Continue'}${road}`;
  }
}

/** Direction key used to pick the arrow icon: left / right / straight / uturn / arrive / depart … */
export function arrowFor(step) {
  const m = step?.maneuver || {};
  if (m.type === 'arrive') return 'arrive';
  if (m.type === 'depart') return 'depart';
  if (m.type === 'roundabout' || m.type === 'rotary') return 'roundabout';
  return m.modifier || 'straight';
}

export const ARROW_GLYPH = {
  left: '⬅️',
  'sharp left': '↙️',
  'slight left': '↖️',
  straight: '⬆️',
  'slight right': '↗️',
  right: '➡️',
  'sharp right': '↘️',
  uturn: '↩️',
  arrive: '🏁',
  depart: '🚑',
  roundabout: '🔄'
};

function cumulativeMeters(coords) {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) {
    cum.push(cum[i - 1] + haversineMeters(
      { lat: coords[i - 1][0], lng: coords[i - 1][1] },
      { lat: coords[i][0], lng: coords[i][1] }
    ));
  }
  return cum;
}

/**
 * Full road route with turn-by-turn steps.
 * Returns { coords:[[lat,lng]], cum:[m], distanceM, durationMin, steps:[…], source }
 * Each step: { instruction, arrow, name, distanceM, durationMin, startAlongM, endAlongM, location:{lat,lng}, maneuver }
 */
export async function getRoute(from, to, { ambulance = true } = {}) {
  const factor = ambulance ? AMBULANCE_SPEED_FACTOR : 1;
  try {
    const url =
      `${OSRM}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}` +
      `?overview=full&geometries=geojson&steps=true&alternatives=false`;
    const d = await fetchJson(url, { timeoutMs: 12000 });
    const r = d.routes?.[0];
    if (!r) throw new Error('No route');
    const coords = r.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
    const cum = cumulativeMeters(coords);
    let along = 0;
    const steps = (r.legs?.[0]?.steps || []).map((s) => {
      const step = {
        instruction: buildInstruction(s),
        arrow: arrowFor(s),
        name: s.name || '',
        distanceM: s.distance,
        durationMin: (s.duration * factor) / 60,
        startAlongM: along,
        endAlongM: along + s.distance,
        location: { lat: s.maneuver.location[1], lng: s.maneuver.location[0] },
        maneuver: s.maneuver
      };
      along += s.distance;
      return step;
    });
    return {
      coords,
      cum,
      distanceM: r.distance,
      durationMin: (r.duration * factor) / 60,
      steps,
      source: 'OSRM road network'
    };
  } catch {
    const direct = haversineMeters(from, to);
    const distanceM = direct * ROAD_FACTOR;
    const coords = [[from.lat, from.lng], [to.lat, to.lng]];
    return {
      coords,
      cum: [0, distanceM],
      distanceM,
      durationMin: ((distanceM / 1000) / FALLBACK_SPEED_KMH) * 60 * factor,
      steps: [
        {
          instruction: 'Head towards the destination (turn-by-turn unavailable offline)',
          arrow: 'straight',
          name: '',
          distanceM,
          durationMin: ((distanceM / 1000) / FALLBACK_SPEED_KMH) * 60,
          startAlongM: 0,
          endAlongM: distanceM,
          location: from,
          maneuver: { type: 'depart' }
        },
        {
          instruction: 'You have arrived at your destination',
          arrow: 'arrive',
          name: '',
          distanceM: 0,
          durationMin: 0,
          startAlongM: distanceM,
          endAlongM: distanceM,
          location: to,
          maneuver: { type: 'arrive' }
        }
      ],
      source: 'Straight-line estimate (routing server unreachable)',
      offline: true
    };
  }
}

/**
 * Real road distance + ETA from ONE origin to MANY destinations (single OSRM "table" call).
 * Returns array aligned with `destinations`: { distanceM, durationMin, source }
 */
export async function getDistanceMatrix(origin, destinations, { ambulance = true } = {}) {
  const factor = ambulance ? AMBULANCE_SPEED_FACTOR : 1;
  const fallback = () =>
    destinations.map((d) => {
      const distanceM = haversineMeters(origin, d) * ROAD_FACTOR;
      return {
        distanceM,
        durationMin: ((distanceM / 1000) / FALLBACK_SPEED_KMH) * 60 * factor,
        source: 'estimate'
      };
    });

  if (!destinations.length) return [];
  try {
    const out = [];
    const CHUNK = 90;
    for (let i = 0; i < destinations.length; i += CHUNK) {
      const part = destinations.slice(i, i + CHUNK);
      const coords = [origin, ...part].map((p) => `${p.lng},${p.lat}`).join(';');
      const d = await fetchJson(
        `${OSRM}/table/v1/driving/${coords}?sources=0&annotations=distance,duration`,
        { timeoutMs: 12000 }
      );
      if (d.code !== 'Ok') throw new Error('table failed');
      part.forEach((_, idx) => {
        const dist = d.distances?.[0]?.[idx + 1];
        const dur = d.durations?.[0]?.[idx + 1];
        if (dist == null || dur == null) {
          const m = haversineMeters(origin, part[idx]) * ROAD_FACTOR;
          out.push({ distanceM: m, durationMin: ((m / 1000) / FALLBACK_SPEED_KMH) * 60 * factor, source: 'estimate' });
        } else {
          out.push({ distanceM: dist, durationMin: (dur * factor) / 60, source: 'road' });
        }
      });
    }
    return out;
  } catch {
    return fallback();
  }
}

/* ───────────────────────── real hospitals nearby (Overpass) ───────────────────────── */

export async function findOsmHospitalsNear(point, radiusKm = 30, limit = 12) {
  const r = Math.round(radiusKm * 1000);
  const q =
    `[out:json][timeout:15];(` +
    `node["amenity"="hospital"](around:${r},${point.lat},${point.lng});` +
    `way["amenity"="hospital"](around:${r},${point.lat},${point.lng});` +
    `);out center tags ${limit * 3};`;
  try {
    const d = await fetchJson(`${OVERPASS}?data=${encodeURIComponent(q)}`, { timeoutMs: 16000 });
    return (d.elements || [])
      .map((e) => ({
        id: `osm-${e.type}-${e.id}`,
        name: e.tags?.name || e.tags?.['name:en'] || null,
        lat: e.lat ?? e.center?.lat,
        lng: e.lon ?? e.center?.lon,
        phone: e.tags?.phone || e.tags?.['contact:phone'] || null,
        emergency: e.tags?.emergency === 'yes',
        operator: e.tags?.operator || null,
        beds: e.tags?.beds ? Number(e.tags.beds) : null,
        website: e.tags?.website || e.tags?.['contact:website'] || null
      }))
      .filter((h) => h.name && h.lat != null && h.lng != null)
      .slice(0, limit);
  } catch {
    return [];
  }
}

/* ───────────────────────── live progress along a route ───────────────────────── */

/**
 * Snap a GPS point onto the route polyline.
 * @returns {{ alongM:number, offRouteM:number, idx:number }}
 */
export function projectOnRoute(route, pos, hintIdx = 0) {
  const { coords, cum } = route;
  let best = { d: Infinity, alongM: 0, idx: 0 };
  // search a window around the last known index first (cheap), fall back to full scan
  const scan = (from, to) => {
    for (let i = from; i < to; i++) {
      const a = { lat: coords[i][0], lng: coords[i][1] };
      const b = { lat: coords[i + 1][0], lng: coords[i + 1][1] };
      const segLen = cum[i + 1] - cum[i];
      if (segLen === 0) continue;
      // local equirectangular projection — accurate enough over a few hundred metres
      const kx = Math.cos((a.lat * Math.PI) / 180) * 111320;
      const ky = 110540;
      const ax = 0, ay = 0;
      const bx = (b.lng - a.lng) * kx, by = (b.lat - a.lat) * ky;
      const px = (pos.lng - a.lng) * kx, py = (pos.lat - a.lat) * ky;
      const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / (bx * bx + by * by || 1)));
      const dx = px - t * bx, dy = py - t * by;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < best.d) best = { d, alongM: cum[i] + t * segLen, idx: i };
    }
  };
  const lo = Math.max(0, hintIdx - 30);
  const hi = Math.min(coords.length - 1, hintIdx + 400);
  scan(lo, hi);
  if (best.d > 150) scan(0, coords.length - 1);
  return { alongM: best.alongM, offRouteM: best.d, idx: best.idx };
}

/** Point on the route polyline at a given distance along it. */
export function pointAtAlong(route, alongM) {
  const { coords, cum } = route;
  if (alongM <= 0) return { lat: coords[0][0], lng: coords[0][1], idx: 0 };
  const total = cum[cum.length - 1];
  if (alongM >= total) {
    const last = coords[coords.length - 1];
    return { lat: last[0], lng: last[1], idx: coords.length - 2 };
  }
  let lo = 0, hi = cum.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= alongM) lo = mid; else hi = mid;
  }
  const seg = cum[lo + 1] - cum[lo] || 1;
  const t = (alongM - cum[lo]) / seg;
  return {
    lat: coords[lo][0] + (coords[lo + 1][0] - coords[lo][0]) * t,
    lng: coords[lo][1] + (coords[lo + 1][1] - coords[lo][1]) * t,
    idx: lo
  };
}

/** Which step is the driver currently on, and how far to the next manoeuvre? */
export function currentStepState(route, alongM) {
  const steps = route.steps;
  let i = steps.findIndex((s) => alongM < s.endAlongM - 1);
  if (i === -1) i = steps.length - 1;
  // "next manoeuvre" is the step AFTER the one we're on (steps describe the manoeuvre at their start)
  const next = steps[Math.min(i + 1, steps.length - 1)];
  const distToNextM = Math.max(0, next.startAlongM - alongM);
  return { index: i, current: steps[i], next, distToNextM };
}

/**
 * Drives a fake vehicle along the route (demo / testing without moving).
 * speedKmh is *simulated* speed, multiplier speeds up time for long routes.
 */
export function simulateAlongRoute(route, { startAlongM = 0, speedKmh = 50, multiplier = 1, tickMs = 1000, onPosition, onDone }) {
  let along = startAlongM;
  const total = route.cum[route.cum.length - 1];
  const timer = setInterval(() => {
    along += ((speedKmh * 1000) / 3600) * (tickMs / 1000) * multiplier;
    if (along >= total) {
      along = total;
      const p = pointAtAlong(route, along);
      onPosition({ lat: p.lat, lng: p.lng, speedKmh: 0, heading: null, accuracy: 5, alongM: along, simulated: true });
      clearInterval(timer);
      onDone?.();
      return;
    }
    const p = pointAtAlong(route, along);
    const ahead = pointAtAlong(route, Math.min(total, along + 30));
    onPosition({
      lat: p.lat,
      lng: p.lng,
      speedKmh,
      heading: bearingDeg(p, ahead),
      accuracy: 5,
      alongM: along,
      simulated: true
    });
  }, tickMs);
  return () => clearInterval(timer);
}

/* ───────────────────────── voice guidance ───────────────────────── */

export function speak(text, lang = 'en-IN') {
  try {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = 1.0;
    window.speechSynthesis.speak(u);
  } catch { /* ignore */ }
}

export function stopSpeaking() {
  try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
}
