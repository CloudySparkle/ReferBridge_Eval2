import { supabase, isSupabaseConfigured } from '../lib/supabaseClient.js';
import { hospitalService } from './hospitalService.js';

const BED_HISTORY_KEY = 'referbridge_bed_allocations_v1';
const BED_UNITS_KEY = 'referbridge_bed_units_v1';

function getStorage() {
  if (typeof localStorage !== 'undefined') return localStorage;
  if (!globalThis.__mockStorage) globalThis.__mockStorage = {};
  return {
    getItem: (k) => globalThis.__mockStorage[k] || null,
    setItem: (k, v) => { globalThis.__mockStorage[k] = String(v); },
    removeItem: (k) => { delete globalThis.__mockStorage[k]; }
  };
}

export const DEPARTMENTS = [
  { key: 'icu', label: 'ICU / Critical Care', prefix: 'ICU', defaultTotal: 20, color: '#22c8ff' },
  { key: 'picu', label: 'PICU (Pediatric ICU)', prefix: 'PICU', defaultTotal: 10, color: '#8b6aff' },
  { key: 'general', label: 'General Ward', prefix: 'GEN', defaultTotal: 60, color: '#14e4b8' },
  { key: 'trauma', label: 'Trauma Unit', prefix: 'TRM', defaultTotal: 14, color: '#f5b738' },
  { key: 'emergency', label: 'Emergency Bay', prefix: 'ER', defaultTotal: 16, color: '#f87171' }
];

function buildInitialUnitsForHospital(hospital) {
  const totalGeneral = Math.max(10, Math.min(80, hospital.total_beds || 60));
  const availGeneral = Math.max(0, Math.min(totalGeneral, hospital.available_beds || 12));
  const totalIcu = Math.max(6, Math.min(30, (hospital.icu_beds_available || 0) + 12));
  const availIcu = Math.max(0, Math.min(totalIcu, hospital.icu_beds_available || 0));

  const units = {};
  DEPARTMENTS.forEach((dept) => {
    let total = dept.defaultTotal;
    let available = Math.max(1, Math.round(total * 0.25));
    if (dept.key === 'general') {
      total = totalGeneral;
      available = availGeneral;
    } else if (dept.key === 'icu') {
      total = totalIcu;
      available = availIcu;
    } else if (dept.key === 'picu') {
      total = hospital.picu_total || 10;
      available = hospital.picu_available ?? 3;
    } else if (dept.key === 'trauma') {
      total = hospital.trauma_total || 12;
      available = hospital.trauma_available ?? 4;
    } else if (dept.key === 'emergency') {
      total = hospital.emergency_total || 15;
      available = hospital.emergency_available ?? (hospital.emergency_services ? 5 : 0);
    }

    const occupiedCount = Math.max(0, total - available);
    units[dept.key] = Array.from({ length: total }, (_, idx) => {
      const num = idx + 1;
      const isOccupied = idx < occupiedCount;
      return {
        id: `${dept.prefix}-${String(num).padStart(2, '0')}`,
        department: dept.key,
        status: isOccupied ? 'occupied' : 'available',
        patientId: isOccupied ? `PT-${2100 + num}` : null,
        patientName: isOccupied ? `Inpatient #${num}` : null,
        updatedAt: new Date().toISOString()
      };
    });
  });
  return units;
}

export const bedService = {
  getHospitalUnits(hospital) {
    if (!hospital?.id) return {};
    const storage = getStorage();
    const allUnits = JSON.parse(storage.getItem(BED_UNITS_KEY) || '{}');
    if (!allUnits[hospital.id]) {
      allUnits[hospital.id] = buildInitialUnitsForHospital(hospital);
      storage.setItem(BED_UNITS_KEY, JSON.stringify(allUnits));
    }
    return allUnits[hospital.id];
  },

  async updateUnitStatus(hospital, deptKey, unitId, nextStatus, patientInfo = null, actor = 'Admin') {
    const storage = getStorage();
    const allUnits = JSON.parse(storage.getItem(BED_UNITS_KEY) || '{}');
    const units = allUnits[hospital.id] || buildInitialUnitsForHospital(hospital);
    const deptUnits = units[deptKey] || [];
    const target = deptUnits.find((u) => u.id === unitId);
    if (!target) throw new Error(`Bed unit ${unitId} not found.`);

    // Prevent duplicate allocation of the same patient across occupied beds in this hospital
    if (nextStatus === 'occupied' && patientInfo?.patientId) {
      const duplicate = Object.values(units)
        .flat()
        .find((u) => u.id !== unitId && u.status === 'occupied' && u.patientId === patientInfo.patientId);
      if (duplicate) {
        throw new Error(`Duplicate allocation prevented: Patient ${patientInfo.patientId} is already assigned to bed ${duplicate.id}.`);
      }
    }

    const prevStatus = target.status;
    target.status = nextStatus;
    target.patientId = nextStatus === 'occupied' ? (patientInfo?.patientId || `PT-${Math.floor(1000 + Math.random() * 8999)}`) : null;
    target.patientName = nextStatus === 'occupied' ? (patientInfo?.patientName || 'Assigned Patient') : null;
    target.updatedAt = new Date().toISOString();

    units[deptKey] = deptUnits;
    allUnits[hospital.id] = units;
    storage.setItem(BED_UNITS_KEY, JSON.stringify(allUnits));

    // Sync aggregate counts back to hospitalService
    const genUnits = units.general || [];
    const icuUnits = units.icu || [];
    const picuUnits = units.picu || [];
    const traumaUnits = units.trauma || [];
    const emergencyUnits = units.emergency || [];

    const availGen = genUnits.filter((u) => u.status === 'available').length;
    const availIcu = icuUnits.filter((u) => u.status === 'available').length;
    const availPicu = picuUnits.filter((u) => u.status === 'available').length;
    const availTrauma = traumaUnits.filter((u) => u.status === 'available').length;
    const availEmerg = emergencyUnits.filter((u) => u.status === 'available').length;

    await hospitalService.updateHospital(hospital.id, {
      available_beds: availGen,
      icu_beds_available: availIcu,
      picu_available: availPicu,
      trauma_available: availTrauma,
      emergency_available: availEmerg
    });

    // Record allocation history
    await this.recordAllocation({
      hospital_id: hospital.id,
      hospital_name: hospital.name,
      department: deptKey,
      bed_unit: unitId,
      previous_status: prevStatus,
      new_status: nextStatus,
      patient_identifier: target.patientId,
      patient_name: target.patientName,
      performed_by: actor
    });

    return units;
  },

  async adjustDepartmentOccupancy(hospital, deptKey, deltaOccupied, actor = 'Admin') {
    const units = this.getHospitalUnits(hospital);
    const deptUnits = units[deptKey] || [];
    if (deltaOccupied > 0) {
      const avail = deptUnits.find((u) => u.status === 'available');
      if (!avail) throw new Error(`No available beds left in ${deptKey.toUpperCase()}.`);
      return this.updateUnitStatus(hospital, deptKey, avail.id, 'occupied', null, actor);
    } else {
      const occ = [...deptUnits].reverse().find((u) => u.status === 'occupied');
      if (!occ) throw new Error(`All beds in ${deptKey.toUpperCase()} are already available.`);
      return this.updateUnitStatus(hospital, deptKey, occ.id, 'available', null, actor);
    }
  },

  async recordAllocation(entry) {
    const record = {
      id: 'alloc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      ...entry,
      created_at: new Date().toISOString()
    };

    if (isSupabaseConfigured) {
      try {
        await supabase.from('bed_allocations').insert([record]);
      } catch {
        // Fallback to localStorage if table not yet migrated
      }
    }

    const storage = getStorage();
    const list = JSON.parse(storage.getItem(BED_HISTORY_KEY) || '[]');
    list.unshift(record);
    storage.setItem(BED_HISTORY_KEY, JSON.stringify(list.slice(0, 100)));
    return record;
  },

  async getAllocationHistory(hospitalId = null) {
    if (isSupabaseConfigured) {
      try {
        let q = supabase.from('bed_allocations').select('*').order('created_at', { ascending: false }).limit(50);
        if (hospitalId) q = q.eq('hospital_id', hospitalId);
        const { data, error } = await q;
        if (!error && data && data.length > 0) return data;
      } catch {
        // fallback
      }
    }
    const storage = getStorage();
    const list = JSON.parse(storage.getItem(BED_HISTORY_KEY) || '[]');
    return hospitalId ? list.filter((x) => x.hospital_id === hospitalId) : list;
  }
};
