import { supabase, isSupabaseConfigured } from '../lib/supabaseClient.js';
import { calculateHaversineDistanceKm, estimateTravelTimeMinutes } from './mapsService.js';

const AMBULANCES_KEY = 'referbridge_ambulances_v1';
const DRIVERS_KEY = 'referbridge_drivers_v1';
const LOC_HISTORY_KEY = 'referbridge_ambulance_locations_v1';

const SEED_DRIVERS = [
  { id: 'd1111111-1111-1111-1111-111111111111', full_name: 'Balwinder Singh', phone: '+91 98140 55101', license_number: 'PB-65-DL-8821', status: 'on_duty' },
  { id: 'd2222222-2222-2222-2222-222222222222', full_name: 'Ramesh Kumar', phone: '+91 98761 55102', license_number: 'CH-01-DL-4410', status: 'available' },
  { id: 'd3333333-3333-3333-3333-333333333333', full_name: 'Sukhdev Gill', phone: '+91 98155 55103', license_number: 'HR-03-DL-9912', status: 'available' }
];

const SEED_AMBULANCES = [
  {
    id: 'a1111111-1111-1111-1111-111111111111',
    ambulance_code: 'AMB-101',
    vehicle_number: 'CH-01-GA-1081',
    ambulance_type: 'Cardiac',
    hospital_id: 'c1111111-1111-1111-1111-111111111111',
    driver_id: 'd1111111-1111-1111-1111-111111111111',
    driver: SEED_DRIVERS[0],
    status: 'assigned',
    current_lat: 30.7333,
    current_lng: 76.7794,
    gps_active: false,
    last_location_at: null
  },
  {
    id: 'a2222222-2222-2222-2222-222222222222',
    ambulance_code: 'AMB-102',
    vehicle_number: 'PB-65-G-2044',
    ambulance_type: 'ALS',
    hospital_id: 'c3333333-3333-3333-3333-333333333333',
    driver_id: 'd2222222-2222-2222-2222-222222222222',
    driver: SEED_DRIVERS[1],
    status: 'available',
    current_lat: 30.7012,
    current_lng: 76.7342,
    gps_active: false,
    last_location_at: null
  },
  {
    id: 'a3333333-3333-3333-3333-333333333333',
    ambulance_code: 'AMB-103',
    vehicle_number: 'HR-03-GV-9012',
    ambulance_type: 'BLS',
    hospital_id: 'c5555555-5555-5555-5555-555555555555',
    driver_id: 'd3333333-3333-3333-3333-333333333333',
    driver: SEED_DRIVERS[2],
    status: 'available',
    current_lat: 30.6956,
    current_lng: 76.8546,
    gps_active: false,
    last_location_at: null
  }
];

function getStorage() {
  if (typeof localStorage !== 'undefined') return localStorage;
  if (!globalThis.__mockStorage) globalThis.__mockStorage = {};
  return {
    getItem: (k) => globalThis.__mockStorage[k] || null,
    setItem: (k, v) => { globalThis.__mockStorage[k] = String(v); },
    removeItem: (k) => { delete globalThis.__mockStorage[k]; }
  };
}

function broadcastUpdate(payload) {
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel('referbridge_gps_channel');
      ch.postMessage(payload);
      ch.close();
    } catch {
      // ignore
    }
  }
}

export const ambulanceService = {
  async getDrivers() {
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase.from('drivers').select('*').order('full_name');
        if (!error && data && data.length > 0) return data;
      } catch {
        // fallback
      }
    }
    const storage = getStorage();
    const raw = storage.getItem(DRIVERS_KEY);
    if (!raw) {
      storage.setItem(DRIVERS_KEY, JSON.stringify(SEED_DRIVERS));
      return SEED_DRIVERS;
    }
    return JSON.parse(raw);
  },

  async getAmbulances() {
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from('ambulances')
          .select('*, driver:drivers(*)')
          .order('ambulance_code');
        if (!error && data && data.length > 0) return data;
      } catch {
        // fallback
      }
    }
    const storage = getStorage();
    const raw = storage.getItem(AMBULANCES_KEY);
    if (!raw) {
      storage.setItem(AMBULANCES_KEY, JSON.stringify(SEED_AMBULANCES));
      return SEED_AMBULANCES;
    }
    return JSON.parse(raw);
  },

  async addAmbulance(payload) {
    const drivers = await this.getDrivers();
    const driver = drivers.find((d) => d.id === payload.driver_id) || drivers[0];
    const newAmb = {
      id: 'amb-' + Date.now(),
      ambulance_code: payload.ambulance_code.trim().toUpperCase(),
      vehicle_number: payload.vehicle_number.trim().toUpperCase(),
      ambulance_type: payload.ambulance_type || 'ALS',
      hospital_id: payload.hospital_id || null,
      driver_id: driver?.id || null,
      driver: driver || null,
      status: 'available',
      current_lat: payload.current_lat || 30.7333,
      current_lng: payload.current_lng || 76.7794,
      gps_active: false,
      last_location_at: null
    };

    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase.from('ambulances').insert([newAmb]).select('*, driver:drivers(*)').single();
        if (!error && data) return data;
      } catch {
        // fallback
      }
    }

    const list = await this.getAmbulances();
    list.push(newAmb);
    getStorage().setItem(AMBULANCES_KEY, JSON.stringify(list));
    return newAmb;
  },

  async updateAmbulance(id, updates) {
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from('ambulances')
          .update(updates)
          .eq('id', id)
          .select('*, driver:drivers(*)')
          .single();
        if (!error && data) return data;
      } catch {
        // fallback
      }
    }
    const list = await this.getAmbulances();
    const idx = list.findIndex((a) => a.id === id);
    if (idx !== -1) {
      list[idx] = { ...list[idx], ...updates };
      getStorage().setItem(AMBULANCES_KEY, JSON.stringify(list));
      return list[idx];
    }
    return null;
  },

  async updateLiveLocation(ambulanceId, { latitude, longitude, speed_kmh = 0, heading = 0, accuracy_meters = 10, transferId = null, gps_active = true }) {
    const now = new Date().toISOString();

    await this.updateAmbulance(ambulanceId, {
      current_lat: latitude,
      current_lng: longitude,
      gps_active,
      last_location_at: now
    });

    const locPoint = {
      id: 'loc-' + Date.now(),
      ambulance_id: ambulanceId,
      transfer_id: transferId,
      latitude,
      longitude,
      speed_kmh,
      heading,
      accuracy_meters,
      recorded_at: now
    };

    if (isSupabaseConfigured) {
      try {
        await supabase.from('ambulance_locations').insert([locPoint]);
      } catch {
        // fallback
      }
    }

    const storage = getStorage();
    const hist = JSON.parse(storage.getItem(LOC_HISTORY_KEY) || '[]');
    hist.unshift(locPoint);
    storage.setItem(LOC_HISTORY_KEY, JSON.stringify(hist.slice(0, 200)));

    broadcastUpdate({ type: 'GPS_UPDATE', ambulanceId, ...locPoint, gps_active });
    return locPoint;
  },

  async stopLiveLocation(ambulanceId) {
    await this.updateAmbulance(ambulanceId, { gps_active: false });
    broadcastUpdate({ type: 'GPS_STOP', ambulanceId });
  },

  subscribeToLiveUpdates(onUpdate) {
    let channel = null;
    if (isSupabaseConfigured) {
      channel = supabase
        .channel('referbridge_live_gps')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'ambulances' }, (payload) => {
          onUpdate(payload.new);
        })
        .subscribe();
    }

    let bc = null;
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel('referbridge_gps_channel');
      bc.onmessage = (e) => onUpdate(e.data);
    }

    return () => {
      if (channel) supabase.removeChannel(channel);
      if (bc) bc.close();
    };
  },

  async fetchOsrmRoute(originLat, originLng, destLat, destLng) {
    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${originLng},${originLat};${destLng},${destLat}?overview=full&geometries=geojson`;
      const res = await fetch(url);
      if (!res.ok) throw new Error('OSRM unavailable');
      const data = await res.json();
      const route = data.routes?.[0];
      if (!route) throw new Error('No route found');
      const coords = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
      const distanceKm = Number((route.distance / 1000).toFixed(2));
      const durationMinutes = Math.max(1, Math.round(route.duration / 60));
      return { coords, distanceKm, durationMinutes, source: 'OSRM' };
    } catch {
      const distanceKm = Number(calculateHaversineDistanceKm(originLat, originLng, destLat, destLng).toFixed(2));
      const durationMinutes = estimateTravelTimeMinutes(distanceKm, 35);
      return {
        coords: [[originLat, originLng], [destLat, destLng]],
        distanceKm,
        durationMinutes,
        source: 'Haversine Fallback'
      };
    }
  }
};
