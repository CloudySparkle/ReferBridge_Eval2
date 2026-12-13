# ReferBridge - Database folder

Everything database-related lives here, **separate from the website code**.
No existing file of the project was edited (`src/`, `supabase/`, HTML/CSS/JS are untouched).

| File | Purpose |
|------|---------|
| `01_schema.sql` | 13 tables, constraints, indexes, `updated_at` + signup triggers |
| `02_security_rls.sql` | Row Level Security policies, realtime tables, `patient-documents` storage bucket |
| `03_seed_data.sql` | 12 hospitals, 5 patients, 5 referrals, drivers, ambulances, transfer, GPS trail, beds, notifications |
| `04_use_case_queries.sql` | 10 use-case queries used in the project report |
| `referbridge_complete.sql` | Files 01 + 02 + 03 in one file (paste once in SQL Editor) |
| `check_connection.mjs` | Optional script that checks the website's `.env` can reach every table |

The old `supabase/schema.sql` and `supabase/migrations/002_final_eval_schema.sql` are kept as they were;
`01_schema.sql` is their consolidated, re-runnable version.

## How the website is connected
`src/lib/supabaseClient.js` already reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` and every
service (`hospitalService`, `patientService`, `referralService`, ...) queries these same table names.
Without keys the app silently runs in demo mode (browser localStorage). With keys it uses this database.

## Steps
1. Create a free project at supabase.com.
2. SQL Editor -> paste and run `referbridge_complete.sql` (or 01, 02, 03 in order). Safe to run again.
3. Project Settings -> API: copy *Project URL* and *anon public key*.
4. In the project root: `cp .env.example .env` and paste both values.
5. `npm install` then `node database/check_connection.mjs` -> every table should show `OK`.
6. `npm run dev` -> register a hospital on the signup page and log in (Supabase Auth creates the `profiles` row automatically).

## Fix included
The original `supabase/schema.sql` seeded patients/referrals with ids such as `p1111111-...` / `r1111111-...`.
`p` and `r` are not hexadecimal, so PostgreSQL rejects them as UUIDs and the seed fails. `03_seed_data.sql`
uses valid ids (`b...` for patients, `e...` for referrals).

## Also here
`ER_Diagram.png` - entity-relationship diagram used in the project report.
