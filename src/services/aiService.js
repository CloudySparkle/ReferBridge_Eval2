import { supabase, isSupabaseConfigured } from '../lib/supabaseClient.js';
import { hospitalService } from './hospitalService.js';
import { referralService } from './referralService.js';
import { patientService } from './patientService.js';
import { ambulanceService } from './ambulanceService.js';
import { transferService } from './transferService.js';
import { matchingService } from './matchingService.js';
import { getCurrentPosition, getDistanceMatrix, formatDistance, formatDuration, explainGeoError } from './geoService.js';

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
  return patterns.some((p) => {
    if (p.includes(' ') || p.length <= 2) return lower.includes(p);
    const esc = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${esc}s?\\b`, 'i').test(lower);
  });
}

// Conversation memory so follow-ups like "and in Chandigarh?" or "what about ICU?" work.
const convo = { lastIntent: null, lastCity: null, wantsIcu: false, turns: 0 };

const NAME_STOP = new Set(['hospital', 'hospitals', 'sector', 'medical', 'institute', 'government', 'private', 'centre', 'center', 'research', 'education', 'post', 'graduate', 'care', 'multi', 'specialty', 'speciality', 'and', 'the', 'chandigarh', 'mohali', 'panchkula', 'zirakpur']);

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const greetingByHour = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

/** Small-talk / flow layer: returns a reply object or null when the message is a real data question. */
function smallTalk(msg, lower, lang) {
  const clean = lower.replace(/[!?.,]+/g, ' ').replace(/\s+/g, ' ').trim();
  const hi = lang === 'hinglish' || lang === 'hindi';

  if (/^(hi+|hello+|hey+|hii+|helo+|hola|yo|namaste|namaskar|sat sri akal|sasriakal|good (morning|afternoon|evening)|gm)( there| bot| referbot| copilot)?$/.test(clean)) {
    convo.lastIntent = 'greeting';
    return {
      text: hi || /namaste|sat sri/.test(clean)
        ? `Namaste! 👋 ${greetingByHour()}. Bataiye, main aapki kaise madad kar sakta hoon? Hospital beds, referrals ya nearest hospital — kuch bhi pooch sakte hain.`
        : `${pick(['Hello!', 'Hi there!', 'Hey!'])} 👋 ${greetingByHour()}. What would you like to do today?`,
      source: 'AI Knowledge',
      followUps: ['Nearest hospital to me', 'How many referrals are pending?', 'Find ICU beds in Mohali']
    };
  }
  if (/^(how are you|how r u|how are u|kaise ho|kaisa hai|kya haal hai|whats up|what s up|sup)( today| bot)?$/.test(clean)) {
    return { text: hi ? 'Main bilkul badhiya hoon, shukriya! 😊 Aap bataiye, kis cheez mein madad chahiye?' : "I'm doing great, thanks for asking! 😊 What can I help you with — beds, referrals, or finding a hospital?", source: 'AI Knowledge' };
  }
  if (/^(thanks?|thank you|thx|ty|shukriya|dhanyavad|dhanyawad|thanks a lot|great|awesome|nice|perfect|cool)( bot| a lot| so much)?$/.test(clean)) {
    return { text: pick(hi ? ['Koi baat nahi! 🙌 Aur kuch chahiye to batayein.', 'Khushi hui madad karke! Aur kuch?'] : ["You're welcome! 🙌 Anything else I can check for you?", 'Happy to help! Let me know if you need anything else.']), source: 'AI Knowledge' };
  }
  if (/^(ok|okay|k|fine|alright|theek hai|thik hai|accha|achha|hmm+|hm+|got it|understood|sure)$/.test(clean)) {
    return { text: hi ? 'Theek hai 👍 Jab bhi zaroorat ho, bata dena.' : 'Alright 👍 Just tell me what you would like to look at next.', source: 'AI Knowledge', followUps: ['Nearest hospital to me', 'Show pending referrals'] };
  }
  if (/^(bye|goodbye|see you|see ya|good night|alvida|tata|chalo bye)( bot)?$/.test(clean)) {
    return { text: hi ? 'Alvida! 👋 Dhyan rakhiye.' : 'Goodbye! 👋 Stay safe.', source: 'AI Knowledge' };
  }
  if (/(who are you|what are you|your name|tum kaun|aap kaun|tera naam|apka naam|what can you do|what do you do|help me|^help$|^menu$|kya kar sakte)/.test(clean)) {
    return {
      text: "I'm **ReferBot**, the assistant built into ReferBridge. I can:\n• Find hospitals by city, ICU / bed availability or specialty\n• Show the **nearest hospital to your live location** with road distance & ETA\n• Give details of a hospital (phone, beds, specialties)\n• Summarise pending referrals and patients\n• Open any page for you (Map, Beds, Analytics…)\n\nTry: *\"nearest hospital\"* or *\"ICU beds in Mohali\"*.",
      source: 'AI Knowledge',
      followUps: ['Nearest hospital to me', 'Find ICU beds in Mohali', 'How many referrals are pending?']
    };
  }
  return null;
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

    convo.turns += 1;
    const talk = smallTalk(msg, lower, lang);
    if (talk) return talk;

    // Nearest hospital to the user's real location (Geolocation + OSRM road distance)
    if (fuzzyIncludes(lower, ['nearest', 'nearby', 'closest', 'near me', 'paas', 'nazdeek', 'najdik', 'nazdik'])) {
      try {
        const all = (await hospitalService.getHospitals()).filter((h) => h.latitude != null);
        const needIcu = fuzzyIncludes(lower, ['icu', 'critical', 'ventilator']);
        const pool = needIcu ? all.filter((h) => (h.icu_beds_available || 0) > 0) : all;
        const me = await getCurrentPosition({ highAccuracy: false, timeoutMs: 10000 });
        const rows = await getDistanceMatrix(me, pool.map((h) => ({ lat: h.latitude, lng: h.longitude })));
        const ranked = pool.map((h, i) => ({ h, d: rows[i] })).sort((a, b) => a.d.distanceM - b.d.distanceM).slice(0, 3);
        convo.lastIntent = 'nearest';
        return {
          text: `📍 **Nearest ${needIcu ? 'hospitals with ICU beds' : 'hospitals'} from your location:**\n${ranked.map((r, i) => `${i + 1}. **${r.h.name}** — ${formatDistance(r.d.distanceM)} · ~${formatDuration(r.d.durationMin)} · ${r.h.available_beds} beds, ${r.h.icu_beds_available} ICU`).join('\n')}\n\nOpen the map to start turn-by-turn navigation.`,
          source: 'Live GPS + Road routing',
          route: '/map',
          routeLabel: 'Navigate on Live Map →',
          followUps: ['Nearest hospital with ICU', 'Find ICU beds in Mohali']
        };
      } catch (err) {
        return { text: `I couldn't read your location. ${explainGeoError(err)}\n\nYou can also open the Live Map and search your place manually.`, source: 'App Action', route: '/map', routeLabel: 'Open Live Map →' };
      }
    }

    const [hospitals, referrals, patients, ambulances, transfers] = await Promise.all([
      hospitalService.getHospitals(),
      referralService.getReferrals(),
      patientService.getPatients(),
      ambulanceService.getAmbulances(),
      transferService.getTransfers()
    ]);

    // 0. Hospital details by name ("phone of Fortis", "tell me about PGIMER")
    {
      const hit = hospitals.find((h) => h.name.toLowerCase().split(/[^a-z0-9]+/).some((w) => w.length >= 4 && !NAME_STOP.has(w) && new RegExp(`\\b${w}\\b`).test(lower)));
      if (hit) {
        convo.lastIntent = 'hospital';
        return {
          text: `🏥 **${hit.name}** (${hit.category}, ${hit.city})\n• Address: ${hit.address || hit.city}\n• Phone: ${hit.phone || 'N/A'}\n• Beds free: **${hit.available_beds}** / ${hit.total_beds} · ICU free: **${hit.icu_beds_available}**\n• Emergency: ${hit.emergency_services ? 'Yes (24x7)' : 'No'}\n• Specialties: ${(hit.specialties || []).join(', ')}`,
          source: 'Database (Live)',
          route: '/map',
          routeLabel: 'Show on Live Map →',
          followUps: ['Nearest hospital to me', `Find ICU beds in ${hit.city}`]
        };
      }
    }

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
            route: '/transfers',
            routeLabel: 'Open Transfer Tracking'
          };
        }
        const activeTrf = transfers.find((t) => t.ambulance_id === amb.id && t.status !== 'Completed');
        return {
          text: `🚑 **${amb.ambulance_code}** (${amb.vehicle_number} · ${amb.ambulance_type})\n• Status: **${amb.status.toUpperCase()}**\n• Driver: **${amb.driver?.full_name || 'Unassigned'}** (${amb.driver?.phone || 'N/A'})\n• Live GPS: **${amb.gps_active ? 'ACTIVE' : 'Standby'}**\n${activeTrf ? `• Active Transfer: **${activeTrf.transfer_code}** → ${activeTrf.receiving_hospital_name} (${activeTrf.status}, ETA ~${activeTrf.estimated_minutes} min)` : '• Currently not assigned to an active transfer.'}`,
          source: 'Database (Live)',
          route: '/transfers',
          routeLabel: 'Open Transfer Tracking →',
          followUps: ['Show all ambulances', 'Show active transfers']
        };
      }

      const availAmbs = ambulances.filter((a) => a.status === 'available');
      return {
        text: `🚑 **Fleet Summary (${ambulances.length} total, ${availAmbs.length} available):**\n${ambulances.map((a) => `• **${a.ambulance_code}** (${a.ambulance_type}) — ${a.status.toUpperCase()} · Driver: ${a.driver?.full_name || 'N/A'} · GPS: ${a.gps_active ? 'LIVE' : 'Standby'}`).join('\n')}`,
        source: 'Database (Live)',
        route: '/transfers',
        routeLabel: 'Open Transfer Tracking →',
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
    const followUp = lower.split(/\s+/).length <= 5 && convo.lastIntent === 'hospitals';
    const matchedCityObj =
      cityAliases.find((c) => c.keys.some((k) => lower.includes(k))) ||
      (followUp && convo.lastCity ? cityAliases.find((c) => c.city === convo.lastCity) : null);
    const wantsIcu = fuzzyIncludes(lower, ['icu', 'critical', 'ventilator']) || (followUp && convo.wantsIcu && !fuzzyIncludes(lower, ['all', 'any', 'without']));
    convo.lastIntent = 'hospitals';
    convo.lastCity = matchedCityObj?.city || null;
    convo.wantsIcu = wantsIcu;

    if (matchedCityObj || wantsIcu || fuzzyIncludes(lower, ['hospital', 'bed', 'kahan', 'find'])) {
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

    // Default: be honest, don't repeat a wall of text
    convo.lastIntent = 'fallback';
    const fallbackText =
      lang === 'hinglish'
        ? pick(['Maaf kijiye, main yeh poori tarah samajh nahi paya. 🙏 Aap hospital, ICU beds, referrals ya "nearest hospital" ke baare mein pooch sakte hain.', 'Hmm, yeh mere paas ke data se match nahi hua. Aap kisi city ya hospital ka naam likh ke try karein, jaise "Mohali mein ICU beds".'])
        : pick(["Sorry, I didn't quite get that. 🤔 Could you rephrase? I can help with hospital beds, ICU availability, referrals, or the nearest hospital to you.", 'I could not match that to anything in the live data. Try a city or hospital name, e.g. "ICU beds in Mohali" or "phone number of PGIMER".']);

    return {
      text: fallbackText,
      source: 'AI Knowledge',
      followUps: ['Nearest hospital to me', 'Find ICU beds in Mohali', 'How many referrals are pending?']
    };
  }
};
