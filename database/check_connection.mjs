// ============================================================================
// REFERBRIDGE - Database connection check (standalone, does not touch app code)
// Usage (from project root):   node database/check_connection.mjs
// Reads VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY from .env and counts rows
// in every table so you can confirm the website will talk to the real database.
// ============================================================================
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(root, '.env');
if (!fs.existsSync(envFile)) {
  console.error('X  .env not found. Copy .env.example to .env and add your Supabase URL + anon key.');
  process.exit(1);
}
const env = Object.fromEntries(
  fs.readFileSync(envFile, 'utf8').split(/\r?\n/)
    .filter((l) => l.trim() && !l.trim().startsWith('#') && l.includes('='))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
);
const url = env.VITE_SUPABASE_URL, key = env.VITE_SUPABASE_ANON_KEY;
if (!url || !key || url.includes('your-project-id') || key.includes('your-anon-public-key')) {
  console.error('X  .env still has placeholder values. Paste the real URL and anon key.');
  process.exit(1);
}
const supabase = createClient(url, key);
const tables = ['hospitals','profiles','patients','referrals','bed_allocations','patient_documents',
                'drivers','ambulances','transfers','ambulance_locations','notifications','chat_history','audit_logs'];
let bad = 0;
console.log('Connecting to', url, '\n');
for (const t of tables) {
  const { count, error } = await supabase.from(t).select('*', { count: 'exact', head: true });
  if (error) { bad++; console.log(`  X  ${t.padEnd(20)} ${error.message}`); }
  else console.log(`  OK ${t.padEnd(20)} ${count} rows (visible with anon key / RLS)`);
}
console.log(bad ? `\n${bad} table(s) failed - run database/01..03 SQL files in Supabase SQL Editor first.`
                : '\nAll tables reachable. The website is connected to the database.');
process.exit(bad ? 1 : 0);
