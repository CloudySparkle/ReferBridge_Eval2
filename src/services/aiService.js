import { supabase, isSupabaseConfigured } from '../lib/supabaseClient.js';
import { hospitalService } from './hospitalService.js';
import { referralService } from './referralService.js';
import { patientService } from './patientService.js';
import { ambulanceService } from './ambulanceService.js';
import { transferService } from './transferService.js';
import { matchingService } from './matchingService.js';

const CHAT_HISTORY_KEY = 'referbridge_chat_history_v1';

function getStorage() {
  if (typeof localStorage !== 'undefined') return localStorage;
  if (!globalThis.__mockStorage) globalThis.__mockStorage = {};
  return {
    getItem: (k) => globalThis.__mockStorage[k] || null,
    setItem: (k, v) => { globalThis.__mockStorage[k] = String(v); },
    removeItem: (k) => { delete globalThis.__mockStorage[k]; }
  };
}

function detectLanguageStyle(text) {
  if (/[\u0900-\u097F]/.test(text)) return 'hindi';
  const hinglishWords = ['hai', 'hain', 'kahan', 'kitne', 'kaun', 'mein', 'ka', 'ki', 'ke', 'batao', 'dikhao', 'khali', 'chahiye', 'sabse', 'zyada', 'kya', 'kaise'];
  const tokens = text.toLowerCase().split(/\s+/);
  const hits = tokens.filter((t) => hinglishWords.includes(t)).length;
  return hits >= 1 ? 'hinglish' : 'english';
}

function fuzzyIncludes(text, patterns) {
  const lower = text.toLowerCase();
  return patterns.some((p) => lower.includes(p));
}

export const aiService = {
  async getHistory() {
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from('chat_history')
          .select('*')
          .order('created_at', { ascending: true })
          .limit(50);
        if (!error && data && data.length > 0) return data;
      } catch {
        // fallback
      }
    }
    const raw = getStorage().getItem(CHAT_HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  },

  async saveMessage(msg) {
    const entry = {
      id: msg.id || 'msg-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5),
      role: msg.role,
      content: msg.content,
      source_type: msg.source || 'ai_knowledge',
      created_at: msg.created_at || new Date().toISOString()
    };

    if (isSupabaseConfigured) {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          await supabase.from('chat_history').insert([{ ...entry, user_id: user.id }]);
        }
      } catch {
        // fallback
      }
    }

    const list = await this.getHistory();
    list.push(entry);
    getStorage().setItem(CHAT_HISTORY_KEY, JSON.stringify(list.slice(-60)));
    return entry;
  },

  async clearHistory() {
    if (isSupabaseConfigured) {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) await supabase.from('chat_history').delete().eq('user_id', user.id);
      } catch {
        // fallback
      }
    }
    getStorage().removeItem(CHAT_HISTORY_KEY);
  },

  async askCopilot(userMessage, history = []) {
    // 1. Try server-side Supabase Edge Function (OpenAI + Database RAG) first if configured
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase.functions.invoke('ai-copilot', {
          body: { message: userMessage, history }
        });
        if (!error && data?.reply) {
          return {
            text: data.reply,
            source: 'OpenAI + Live Database RAG',
            followUps: ['Show pending referrals', 'Check ambulance status', 'Open live map']
          };
        }
      } catch {
        // Fall through to local database-connected NLU engine
      }
    }

    // 2. Database-Connected Multilingual NLU Engine (uses real DB records, never invents stats)
    const msg = userMessage.trim();
    const lower = msg.toLowerCase();
    const lang = detectLanguageStyle(msg);

    const [hospitals, referrals, patients, ambulances, transfers] = await Promise.all([
      hospitalService.getHospitals(),
      referralService.getReferrals(),
      patientService.getPatients(),
      ambulanceService.getAmbulances(),
      transferService.getTransfers()
    ]);

    // A. Ambulance status query (e.g. "status of ambulance AMB-102", "AMB-101 kahan hai")
    const ambMatch = msg.match(/amb[-\s]?(\d+)/i);
    if (ambMatch || fuzzyIncludes(lower, ['ambulance', 'driver', 'gps', 'gadi'])) {
      if (ambMatch) {
        const code = `AMB-${ambMatch[1]}`;
        const amb = ambulances.find((a) => a.ambulance_code.toUpperCase() === code.toUpperCase());
        if (!amb) {
          return {
            text: `No ambulance with code **${code}** was found in the database.`,
            source: 'Database (Live)',
            route: '/ambulances',
            routeLabel: 'Open Ambulance GPS'
          };
        }
        const activeTrf = transfers.find((t) => t.ambulance_id === amb.id && t.status !== 'Completed');
        return {
          text: `🚑 **${amb.ambulance_code}** (${amb.vehicle_number} · ${amb.ambulance_type})\n• Status: **${amb.status.toUpperCase()}**\n• Driver: **${amb.driver?.full_name || 'Unassigned'}** (${amb.driver?.phone || 'N/A'})\n• Live GPS: **${amb.gps_active ? 'ACTIVE' : 'Standby'}**\n${activeTrf ? `• Active Transfer: **${activeTrf.transfer_code}** → ${activeTrf.receiving_hospital_name} (${activeTrf.status}, ETA ~${activeTrf.estimated_minutes} min)` : '• Currently not assigned to an active transfer.'}`,
          source: 'Database (Live)',
          route: '/ambulances',
          routeLabel: 'Track on Live GPS Map →',
          followUps: ['Show all ambulances', 'Open Driver Portal', 'Show active transfers']
        };
      }

      const availAmbs = ambulances.filter((a) => a.status === 'available');
      return {
        text: `🚑 **Fleet Summary (${ambulances.length} total, ${availAmbs.length} available):**\n${ambulances.map((a) => `• **${a.ambulance_code}** (${a.ambulance_type}) — ${a.status.toUpperCase()} · Driver: ${a.driver?.full_name || 'N/A'} · GPS: ${a.gps_active ? 'LIVE' : 'Standby'}`).join('\n')}`,
        source: 'Database (Live)',
        route: '/ambulances',
        routeLabel: 'Open Ambulance Tracking →',
        followUps: ['Status of AMB-101', 'Status of AMB-102', 'Open Transfer Tracking']
      };
    }

    // B. Pending referrals / referral stats
    if (fuzzyIncludes(lower, ['pending', 'referral', 'referrals', 'kitne referral', 'request', 'summary', 'operational'])) {
      const pending = referrals.filter((r) => r.status === 'Pending' || r.status === 'Submitted');
      const accepted = referrals.filter((r) => ['Accepted', 'Ambulance Assigned', 'Patient Picked Up', 'In Transit', 'Arrived', 'Completed'].includes(r.status));
      const rejected = referrals.filter((r) => r.status === 'Rejected' || r.status === 'Cancelled');

      const header = lang === 'hinglish'
        ? `📊 **Live Referral Summary (Database se):**`
        : `📊 **Live Referral Statistics (from Database):**`;

      return {
        text: `${header}\n• Total Referrals: **${referrals.length}**\n• Pending Review: **${pending.length}**\n• Accepted / Active: **${accepted.length}**\n• Rejected / Cancelled: **${rejected.length}**\n\n${pending.length > 0 ? '**Pending Queue:**\n' + pending.slice(0, 4).map((r) => `• **${r.referral_code}** (${r.urgency}) — ${r.patient?.full_name || 'Patient'} → ${r.receiving_hospital?.name || 'Hospital'}`).join('\n') : 'No pending referrals right now.'}`,
        source: 'Database (Live)',
        route: '/requests',
        routeLabel: 'Open Referral Requests →',
        followUps: ['Which hospital has highest bed capacity?', 'Find ICU beds in Mohali', 'Export analytics report']
      };
    }

    // C. Highest bed capacity
    if (fuzzyIncludes(lower, ['highest', 'most beds', 'maximum beds', 'sabse zyada', 'zyada bed', 'max bed'])) {
      const sorted = [...hospitals].sort((a, b) => (b.available_beds || 0) - (a.available_beds || 0));
      const top = sorted[0];
      if (!top) {
        return { text: 'No hospital records available in database.', source: 'Database (Live)' };
      }
      return {
        text: `🏥 **Highest Available Bed Capacity:**\n**${top.name}** (${top.city} · ${top.category}) currently has **${top.available_beds}** available beds out of ${top.total_beds} total, plus **${top.icu_beds_available}** ICU beds.\n\n**Top 3 Facilities:**\n${sorted.slice(0, 3).map((h, i) => `${i + 1}. ${h.name} (${h.city}) — **${h.available_beds}** open beds, **${h.icu_beds_available}** ICU`).join('\n')}`,
        source: 'Database (Live)',
        route: '/network',
        routeLabel: 'Compare in Hospital Network →',
        followUps: ['Find hospitals in Mohali with ICU', 'Open Bed Management']
      };
    }

    // D. City + ICU / Hospital search (handles spelling variations like mohali/mohli, chandigarh/chd, panchkula/pkl, zirakpur)
    const cityAliases = [
      { city: 'Mohali', keys: ['mohali', 'mohli', 'sas nagar'] },
      { city: 'Chandigarh', keys: ['chandigarh', 'chd', 'chandigrah'] },
      { city: 'Panchkula', keys: ['panchkula', 'pkl', 'panchkulla'] },
      { city: 'Zirakpur', keys: ['zirakpur', 'zirakpr'] }
    ];
    const matchedCityObj = cityAliases.find((c) => c.keys.some((k) => lower.includes(k)));
    const wantsIcu = fuzzyIncludes(lower, ['icu', 'critical', 'ventilator']);

    if (matchedCityObj || wantsIcu || fuzzyIncludes(lower, ['hospital', 'bed', 'beds', 'kahan', 'find'])) {
      let pool = hospitals;
      if (matchedCityObj) {
        pool = pool.filter((h) => h.city === matchedCityObj.city);
      }
      if (wantsIcu) {
        pool = pool.filter((h) => (h.icu_beds_available || 0) > 0);
      }

      if (pool.length === 0) {
        return {
          text: `No hospitals matched${matchedCityObj ? ` in **${matchedCityObj.city}**` : ''}${wantsIcu ? ' with open ICU beds' : ''} right now. Try checking nearby Tricity hospitals using AI Smart Matching.`,
          source: 'Database (Live)',
          route: '/network',
          routeLabel: 'Browse All Tricity Hospitals →'
        };
      }

      const title = matchedCityObj
        ? `🏥 **Hospitals in ${matchedCityObj.city}${wantsIcu ? ' with Available ICU Beds' : ''}:**`
        : `🏥 **Matching Hospitals${wantsIcu ? ' with Available ICU Beds' : ''}:**`;

      return {
        text: `${title}\n${pool.slice(0, 6).map((h) => `• **${h.name}** (${h.category}) — **${h.available_beds}** beds open, **${h.icu_beds_available}** ICU · ${(h.specialties || []).slice(0, 3).join(', ')}`).join('\n')}`,
        source: 'Database (Live)',
        route: '/network',
        routeLabel: 'Open Hospital Network →',
        followUps: ['Which hospital has highest bed capacity?', 'Create a new referral']
      };
    }

    // E. Specialty search / Smart Match
    const specKeywords = ['cardiology', 'cardiac', 'neurology', 'stroke', 'trauma', 'orthopaedics', 'oncology', 'paediatrics', 'pediatric'];
    const foundSpec = specKeywords.find((s) => lower.includes(s));
    if (foundSpec) {
      const ranked = await matchingService.recommendHospitals({ requiredSpecialty: foundSpec, urgency: 'High' });
      return {
        text: `🤖 **AI Smart Hospital Match for ${foundSpec.toUpperCase()}:**\n${ranked.slice(0, 4).map((r, i) => `${i + 1}. **${r.hospital.name}** (${r.hospital.city}) — Match **${r.score}%** · ${r.icuAvailable} ICU, ${r.generalAvailable} Gen · ${r.distanceKm} km`).join('\n')}`,
        source: 'Database (Live)',
        route: '/requests',
        routeLabel: 'Create Referral with AI Match →'
      };
    }

    // F. Patient lookup
    const ptMatch = msg.match(/PT-\d+/i);
    if (ptMatch || fuzzyIncludes(lower, ['patient', 'patients', 'handoff'])) {
      if (ptMatch) {
        const pt = patients.find((p) => p.patient_identifier.toUpperCase() === ptMatch[0].toUpperCase());
        if (pt) {
          return {
            text: `📋 **Patient ${pt.patient_identifier}:** ${pt.full_name} (${pt.age}y, ${pt.gender})\n• Condition: **${pt.primary_condition}**\n• History: ${pt.medical_history || 'None'}`,
            source: 'Database (Live)',
            route: '/patients',
            routeLabel: 'Open Patient Records →'
          };
        }
      }
      return {
        text: `📋 There are **${patients.length}** registered patients in the clinical registry. You can inspect dossiers, upload medical documents, and acknowledge digital handoffs on the Patient Records page.`,
        source: 'Database (Live)',
        route: '/patients',
        routeLabel: 'Open Patient Records →'
      };
    }

    // G. Navigation commands
    const navMap = [
      { keys: ['transfer', 'journey'], route: '/transfers', label: 'Open Transfer Tracking →' },
      { keys: ['bed', 'ward', 'icu'], route: '/beds', label: 'Open Bed Management →' },
      { keys: ['analytic', 'report', 'pdf'], route: '/analytics', label: 'Open Analytics & PDF Reports →' },
      { keys: ['map', 'location'], route: '/map', label: 'Open Live Hospital Map →' },
      { keys: ['profile', 'setting'], route: '/profile', label: 'Open Hospital Profile →' },
      { keys: ['dashboard'], route: '/dashboard', label: 'Open Dashboard →' }
    ];
    const navHit = navMap.find((n) => n.keys.some((k) => lower.includes(k)));
    if (navHit && fuzzyIncludes(lower, ['open', 'go', 'show', 'navigate', 'dikhao', 'kholo'])) {
      return {
        text: `Navigating you to **${navHit.route}** right now.`,
        source: 'App Action',
        route: navHit.route,
        routeLabel: navHit.label,
        autoNavigate: true
      };
    }

    // H. Architecture / Workflow / General Help (English, Hindi, Hinglish)
    if (fuzzyIncludes(lower, ['architecture', 'how does referbridge', 'workflow', 'module', 'kaise kaam', 'kya hai'])) {
      return {
        text: `🏥 **ReferBridge Architecture & End-to-End Workflow:**\n1. **Patient & Referral Creation:** Staff register a patient and create a referral.\n2. **AI Smart Hospital Matching:** Ranks Tricity hospitals (Chandigarh, Mohali, Panchkula, Zirakpur) by specialty, ICU/PICU/general beds, and distance.\n3. **Transfer & Ambulance Dispatch:** Accepted referrals create a live transfer and assign an ambulance & driver.\n4. **Live Driver GPS Tracking:** Drivers share real-time coordinates via Browser Geolocation + Supabase Realtime + OSRM routing.\n5. **Secure Digital Handoff:** Receiving hospitals acknowledge shared medical documents and complete the transfer.\n6. **Analytics & Copilot:** Recharts + jsPDF reports and this database-connected AI Copilot.`,
        source: 'AI Knowledge',
        followUps: ['How many referrals are pending?', 'Find ICU beds in Mohali', 'Status of AMB-101']
      };
    }

    // Default helpful response
    const fallbackText =
      lang === 'hinglish'
        ? `Main **ReferBridge AI Copilot** hoon! Aap mujhse English, Hindi ya Hinglish mein pooch sakte hain:\n• *"Mohali mein ICU beds kahan khali hain?"*\n• *"Kitne referrals pending hain?"*\n• *"AMB-101 ka live status kya hai?"*\n• *"Sabse zyada bed capacity kis hospital mein hai?"*`
        : `I am **ReferBridge AI Copilot**, connected to your live hospital, referral, and ambulance database.\n\nTry asking:\n• *"Find hospitals in Mohali with available ICU beds"*\n• *"How many referrals are pending?"*\n• *"Which hospital has the highest available bed capacity?"*\n• *"What is the current status of ambulance AMB-101?"*`;

    return {
      text: fallbackText,
      source: 'AI Knowledge',
      followUps: ['Find ICU beds in Mohali', 'How many referrals are pending?', 'Status of AMB-101']
    };
  }
};
