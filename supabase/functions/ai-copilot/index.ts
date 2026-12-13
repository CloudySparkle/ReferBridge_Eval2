// Supabase Edge Function: ReferBridge AI Copilot
// Keeps OPENAI_API_KEY and SUPABASE_SERVICE_ROLE_KEY strictly server-side.
// Deploy with: supabase functions deploy ai-copilot

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.48.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const openAiKey = Deno.env.get('OPENAI_API_KEY') ?? '';

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } }
    });

    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized session' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const { message, history = [] } = await req.json();

    // Retrieve live authorized RAG context from PostgreSQL
    const [hospitalsRes, referralsRes, ambulancesRes, transfersRes] = await Promise.all([
      supabase.from('hospitals').select('name, city, category, available_beds, icu_beds_available, total_beds, specialties, emergency_services').eq('is_active', true),
      supabase.from('referrals').select('referral_code, status, urgency, referral_reason, created_at').order('created_at', { ascending: false }).limit(20),
      supabase.from('ambulances').select('ambulance_code, vehicle_number, ambulance_type, status, gps_active'),
      supabase.from('transfers').select('transfer_code, status, estimated_minutes, remaining_distance_km').order('created_at', { ascending: false }).limit(10)
    ]);

    const ragContext = {
      hospitals: hospitalsRes.data || [],
      referrals: referralsRes.data || [],
      ambulances: ambulancesRes.data || [],
      transfers: transfersRes.data || []
    };

    if (!openAiKey) {
      return new Response(JSON.stringify({
        error: 'OPENAI_API_KEY not configured on Edge Function',
        ragContext
      }), {
        status: 503,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const systemPrompt = `You are ReferBridge AI Copilot, an intelligent hospital referral, bed coordination, and ambulance tracking assistant for the Chandigarh Tricity network (Chandigarh, Mohali, Panchkula, Zirakpur).
- Understand and reply fluently in English, Hindi, or Hinglish matching the user's language.
- NEVER invent hospital bed counts, referral statistics, or ambulance statuses. Use ONLY the live database context below for operational facts.
- If asked to perform a database modification, clearly ask for explicit confirmation first.
- Live Database Context: ${JSON.stringify(ragContext)}`;

    const messages = [
      { role: 'system', content: systemPrompt },
      ...history.slice(-8).map((m: { role: string; content: string }) => ({ role: m.role, content: m.content })),
      { role: 'user', content: message }
    ];

    const oaRes = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openAiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages,
        temperature: 0.3
      })
    });

    const oaJson = await oaRes.json();
    const reply = oaJson.choices?.[0]?.message?.content || 'Unable to generate response.';

    return new Response(JSON.stringify({
      reply,
      source: 'database+openai',
      timestamp: new Date().toISOString()
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});
