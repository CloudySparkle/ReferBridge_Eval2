import { supabase, isSupabaseConfigured } from '../lib/supabaseClient.js';

const DOCS_KEY = 'referbridge_patient_documents_v1';
const AUDIT_KEY = 'referbridge_audit_logs_v1';

function getStorage() {
  if (typeof localStorage !== 'undefined') return localStorage;
  if (!globalThis.__mockStorage) globalThis.__mockStorage = {};
  return {
    getItem: (k) => globalThis.__mockStorage[k] || null,
    setItem: (k, v) => { globalThis.__mockStorage[k] = String(v); },
    removeItem: (k) => { delete globalThis.__mockStorage[k]; }
  };
}

export const handoffService = {
  async logAccess({ userId = null, actorEmail = 'staff@referbridge.com', action, entityType, entityId, details = {} }) {
    const entry = {
      id: 'log-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      user_id: userId,
      actor_email: actorEmail,
      action,
      entity_type: entityType,
      entity_id: String(entityId || ''),
      details,
      created_at: new Date().toISOString()
    };

    if (isSupabaseConfigured) {
      try {
        await supabase.from('audit_logs').insert([entry]);
      } catch {
        // fallback below
      }
    }

    const storage = getStorage();
    const list = JSON.parse(storage.getItem(AUDIT_KEY) || '[]');
    list.unshift(entry);
    storage.setItem(AUDIT_KEY, JSON.stringify(list.slice(0, 150)));
    return entry;
  },

  async getAccessLogs(entityId = null) {
    if (isSupabaseConfigured) {
      try {
        let q = supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(50);
        if (entityId) q = q.eq('entity_id', String(entityId));
        const { data, error } = await q;
        if (!error && data && data.length > 0) return data;
      } catch {
        // fallback
      }
    }
    const storage = getStorage();
    const list = JSON.parse(storage.getItem(AUDIT_KEY) || '[]');
    return entityId ? list.filter((l) => l.entity_id === String(entityId)) : list;
  },

  async uploadPatientDocument({ patientId, referralId = null, file, sharedWithHospitalId = null, actorEmail = 'staff@referbridge.com' }) {
    const storagePath = `patients/${patientId}/${Date.now()}_${file.name}`;
    let publicUrl = '';

    if (isSupabaseConfigured) {
      try {
        const { error: upErr } = await supabase.storage
          .from('patient-documents')
          .upload(storagePath, file, { upsert: false });
        if (!upErr) {
          const { data } = supabase.storage.from('patient-documents').getPublicUrl(storagePath);
          publicUrl = data?.publicUrl || '';
        }
      } catch {
        // fallback metadata storage
      }
    }

    const docRecord = {
      id: 'doc-' + Date.now(),
      patient_id: patientId,
      referral_id: referralId,
      file_name: file.name,
      file_type: file.type || 'application/pdf',
      file_size: file.size || 0,
      storage_path: publicUrl || storagePath,
      shared_with_hospital_id: sharedWithHospitalId,
      acknowledged_by: null,
      acknowledged_at: null,
      created_at: new Date().toISOString()
    };

    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase.from('patient_documents').insert([docRecord]).select().single();
        if (!error && data) {
          await this.logAccess({ actorEmail, action: 'UPLOAD_DOCUMENT', entityType: 'patient', entityId: patientId, details: { fileName: file.name } });
          return data;
        }
      } catch {
        // fallback
      }
    }

    const storage = getStorage();
    const list = JSON.parse(storage.getItem(DOCS_KEY) || '[]');
    list.unshift(docRecord);
    storage.setItem(DOCS_KEY, JSON.stringify(list));
    await this.logAccess({ actorEmail, action: 'UPLOAD_DOCUMENT', entityType: 'patient', entityId: patientId, details: { fileName: file.name } });
    return docRecord;
  },

  async getPatientDocuments(patientId) {
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from('patient_documents')
          .select('*')
          .eq('patient_id', patientId)
          .order('created_at', { ascending: false });
        if (!error && data) return data;
      } catch {
        // fallback
      }
    }
    const storage = getStorage();
    const list = JSON.parse(storage.getItem(DOCS_KEY) || '[]');
    return list.filter((d) => d.patient_id === patientId);
  },

  async acknowledgeDocument(docId, actorEmail = 'receiving-hospital@referbridge.com') {
    const now = new Date().toISOString();
    if (isSupabaseConfigured) {
      try {
        await supabase
          .from('patient_documents')
          .update({ acknowledged_at: now })
          .eq('id', docId);
      } catch {
        // fallback
      }
    }
    const storage = getStorage();
    const list = JSON.parse(storage.getItem(DOCS_KEY) || '[]');
    const idx = list.findIndex((d) => d.id === docId);
    if (idx !== -1) {
      list[idx].acknowledged_at = now;
      list[idx].acknowledged_by_email = actorEmail;
      storage.setItem(DOCS_KEY, JSON.stringify(list));
    }
    await this.logAccess({ actorEmail, action: 'ACKNOWLEDGE_HANDOFF', entityType: 'document', entityId: docId });
    return true;
  }
};
