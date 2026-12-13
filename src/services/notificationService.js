import { supabase, isSupabaseConfigured } from '../lib/supabaseClient.js';

const NOTIF_KEY = 'referbridge_notifications_v1';

const SEED_NOTIFICATIONS = [
  {
    id: 'n-1',
    type: 'referral_new',
    title: 'New Critical Referral (REQ-103)',
    message: 'Kamla Devi · Suspected Ischemic Stroke · Green Valley → Lotus Care',
    is_read: false,
    created_at: new Date(Date.now() - 1800000).toISOString()
  },
  {
    id: 'n-2',
    type: 'ambulance_assigned',
    title: 'Ambulance AMB-101 Assigned',
    message: 'Driver Balwinder Singh dispatched for REQ-101 → PGIMER Chandigarh',
    is_read: false,
    created_at: new Date(Date.now() - 900000).toISOString()
  },
  {
    id: 'n-3',
    type: 'bed_change',
    title: 'ICU Capacity Alert',
    message: 'PGIMER Chandigarh ICU availability is currently 0 beds',
    is_read: true,
    created_at: new Date(Date.now() - 3600000).toISOString()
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

function broadcastNotif(item) {
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel('referbridge_notif_channel');
      ch.postMessage(item);
      ch.close();
    } catch {
      // ignore
    }
  }
}

export const notificationService = {
  async getNotifications() {
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from('notifications')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(40);
        if (!error && data && data.length > 0) return data;
      } catch {
        // fallback
      }
    }
    const storage = getStorage();
    const raw = storage.getItem(NOTIF_KEY);
    if (!raw) {
      storage.setItem(NOTIF_KEY, JSON.stringify(SEED_NOTIFICATIONS));
      return SEED_NOTIFICATIONS;
    }
    return JSON.parse(raw);
  },

  async createNotification({ type = 'info', title, message, hospital_id = null, user_id = null, metadata = {} }) {
    const entry = {
      id: 'notif-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      type,
      title,
      message,
      hospital_id,
      user_id,
      metadata,
      is_read: false,
      created_at: new Date().toISOString()
    };

    if (isSupabaseConfigured) {
      try {
        await supabase.from('notifications').insert([entry]);
      } catch {
        // fallback
      }
    }

    const list = await this.getNotifications();
    list.unshift(entry);
    getStorage().setItem(NOTIF_KEY, JSON.stringify(list.slice(0, 50)));
    broadcastNotif(entry);
    return entry;
  },

  async markAsRead(id) {
    if (isSupabaseConfigured) {
      try {
        await supabase.from('notifications').update({ is_read: true }).eq('id', id);
      } catch {
        // fallback
      }
    }
    const list = await this.getNotifications();
    const updated = list.map((n) => (n.id === id ? { ...n, is_read: true } : n));
    getStorage().setItem(NOTIF_KEY, JSON.stringify(updated));
    return updated;
  },

  async markAllRead() {
    if (isSupabaseConfigured) {
      try {
        await supabase.from('notifications').update({ is_read: true }).eq('is_read', false);
      } catch {
        // fallback
      }
    }
    const list = await this.getNotifications();
    const updated = list.map((n) => ({ ...n, is_read: true }));
    getStorage().setItem(NOTIF_KEY, JSON.stringify(updated));
    return updated;
  },

  subscribe(onNew) {
    let channel = null;
    if (isSupabaseConfigured) {
      channel = supabase
        .channel('referbridge_notifications')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, (payload) => {
          onNew(payload.new);
        })
        .subscribe();
    }

    let bc = null;
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel('referbridge_notif_channel');
      bc.onmessage = (e) => onNew(e.data);
    }

    return () => {
      if (channel) supabase.removeChannel(channel);
      if (bc) bc.close();
    };
  }
};
