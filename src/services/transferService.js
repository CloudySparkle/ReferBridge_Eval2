import { supabase, isSupabaseConfigured } from '../lib/supabaseClient.js';
import { ambulanceService } from './ambulanceService.js';
import { referralService } from './referralService.js';

const TRANSFERS_KEY = 'referbridge_transfers_v1';

const SEED_TRANSFERS = [
  {
    id: 't1111111-1111-1111-1111-111111111111',
    transfer_code: 'TRF-501',
    referral_id: 'r1111111-1111-1111-1111-111111111111',
    referral_code: 'REQ-101',
    patient_id: 'p1111111-1111-1111-1111-111111111111',
    patient_name: 'Harpreet Singh',
    patient_identifier: 'PT-2291',
    condition: 'Acute Myocardial Infarction',
    sending_hospital_id: 'c3333333-3333-3333-3333-333333333333',
    sending_hospital_name: 'Fortis Hospital Chandigarh',
    receiving_hospital_id: 'c1111111-1111-1111-1111-111111111111',
    receiving_hospital_name: 'PGIMER Chandigarh',
    receiving_lat: 30.7673,
    receiving_lng: 76.7770,
    ambulance_id: 'a1111111-1111-1111-1111-111111111111',
    ambulance_code: 'AMB-101',
    driver_name: 'Balwinder Singh',
    driver_phone: '+91 98140 55101',
    status: 'Ambulance Assigned',
    estimated_minutes: 14,
    remaining_distance_km: 7.8,
    handoff_acknowledged: false,
    created_at: new Date(Date.now() - 1800000).toISOString()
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

export const TRANSFER_STEPS = [
  'Pending Dispatch',
  'Ambulance Assigned',
  'Driver En Route',
  'Patient Picked Up',
  'In Transit',
  'Arrived',
  'Completed'
];

export const transferService = {
  async getTransfers() {
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from('transfers')
          .select('*')
          .order('created_at', { ascending: false });
        if (!error && data && data.length > 0) return data;
      } catch {
        // fallback
      }
    }
    const storage = getStorage();
    const raw = storage.getItem(TRANSFERS_KEY);
    if (!raw) {
      storage.setItem(TRANSFERS_KEY, JSON.stringify(SEED_TRANSFERS));
      return SEED_TRANSFERS;
    }
    return JSON.parse(raw);
  },

  async createTransferFromReferral(referral, ambulance = null, hospitals = []) {
    const recvHosp = hospitals.find((h) => h.id === referral.receiving_hospital_id);
    const sendHosp = hospitals.find((h) => h.id === referral.sending_hospital_id);

    const newTransfer = {
      id: 'trf-' + Date.now(),
      transfer_code: `TRF-${Math.floor(500 + Math.random() * 499)}`,
      referral_id: referral.id,
      referral_code: referral.referral_code,
      patient_id: referral.patient_id,
      patient_name: referral.patient?.full_name || 'Patient',
      patient_identifier: referral.patient?.patient_identifier || 'PT-NEW',
      condition: referral.patient?.primary_condition || referral.referral_reason,
      sending_hospital_id: referral.sending_hospital_id,
      sending_hospital_name: sendHosp?.name || referral.sending_hospital?.name || 'Origin Hospital',
      receiving_hospital_id: referral.receiving_hospital_id,
      receiving_hospital_name: recvHosp?.name || referral.receiving_hospital?.name || 'Receiving Hospital',
      receiving_lat: recvHosp?.latitude || 30.7673,
      receiving_lng: recvHosp?.longitude || 76.7770,
      ambulance_id: ambulance?.id || null,
      ambulance_code: ambulance?.ambulance_code || null,
      driver_id: ambulance?.driver_id || null,
      driver_name: ambulance?.driver?.full_name || null,
      driver_phone: ambulance?.driver?.phone || null,
      status: ambulance ? 'Ambulance Assigned' : 'Pending Dispatch',
      estimated_minutes: 15,
      remaining_distance_km: 6.5,
      handoff_acknowledged: false,
      created_at: new Date().toISOString()
    };

    if (ambulance) {
      await ambulanceService.updateAmbulance(ambulance.id, { status: 'assigned' });
    }

    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase.from('transfers').insert([newTransfer]).select().single();
        if (!error && data) return data;
      } catch {
        // fallback
      }
    }

    const list = await this.getTransfers();
    list.unshift(newTransfer);
    getStorage().setItem(TRANSFERS_KEY, JSON.stringify(list));
    return newTransfer;
  },

  async assignAmbulance(transferId, ambulance) {
    await ambulanceService.updateAmbulance(ambulance.id, { status: 'assigned' });
    return this.updateTransfer(transferId, {
      ambulance_id: ambulance.id,
      ambulance_code: ambulance.ambulance_code,
      driver_id: ambulance.driver_id || null,
      driver_name: ambulance.driver?.full_name || 'Assigned Driver',
      driver_phone: ambulance.driver?.phone || '',
      status: 'Ambulance Assigned'
    });
  },

  async updateTransfer(transferId, updates) {
    const now = new Date().toISOString();
    const enriched = { ...updates, updated_at: now };
    if (updates.status === 'Patient Picked Up') enriched.pickup_at = now;
    if (updates.status === 'Arrived') enriched.arrived_at = now;
    if (updates.status === 'Completed') enriched.completed_at = now;

    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from('transfers')
          .update(enriched)
          .eq('id', transferId)
          .select()
          .single();
        if (!error && data) return data;
      } catch {
        // fallback
      }
    }

    const list = await this.getTransfers();
    const idx = list.findIndex((t) => t.id === transferId);
    if (idx !== -1) {
      list[idx] = { ...list[idx], ...enriched };
      getStorage().setItem(TRANSFERS_KEY, JSON.stringify(list));

      // Sync ambulance status on completion
      if (updates.status === 'Completed' && list[idx].ambulance_id) {
        await ambulanceService.updateAmbulance(list[idx].ambulance_id, { status: 'available', gps_active: false });
      }
      if (updates.status === 'In Transit' && list[idx].ambulance_id) {
        await ambulanceService.updateAmbulance(list[idx].ambulance_id, { status: 'en_route' });
      }
      if (list[idx].referral_id && ['Patient Picked Up', 'In Transit', 'Arrived', 'Completed'].includes(updates.status)) {
        try {
          await referralService.updateReferralStatus(list[idx].referral_id, updates.status);
        } catch {
          // ignore if referral status check differs
        }
      }
      return list[idx];
    }
    return null;
  }
};
