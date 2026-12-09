# ReferBridge — Testing & Verification Guide

## 1. Automated Test Suites

Run both automated suites from the project root:

```bash
node tests/eval_tests.mjs
node tests/final_eval_tests.mjs
```

### What `tests/eval_tests.mjs` Covers (Evaluation 1–2 Regression)
- Haversine distance & urban travel time calculations
- User registration, login, and invalid credential rejection
- Hospital directory CRUD & Tricity geographic restriction (`Chandigarh`, `Mohali`, `Panchkula`, `Zirakpur`)
- Patient clinical registry CRUD
- Referral creation & status lifecycle transitions

### What `tests/final_eval_tests.mjs` Covers (Final Evaluation Features)
- AI Smart Hospital Matching scoring & city filtering
- Department-wise bed units (`ICU`, `PICU`, `General Ward`, `Trauma`, `Emergency`), occupancy updates, allocation history, and duplicate-patient allocation prevention
- Secure digital handoff document attachment, receiving-hospital acknowledgement, and access audit logs
- Patient transfer creation, ambulance assignment, live GPS coordinate ingestion, and transfer completion
- Real-time notification creation and read/unread state management
- ReferBridge AI Copilot database-connected queries in English & Hinglish

## 2. Production Build Verification

```bash
npm run build
```

## 3. Manual End-to-End Workflow Checklist

1. **Auth & Navigation**: Open `/#/login` or `/#/signup`, register/sign in, and verify all sidebar routes (`/home`, `/dashboard`, `/network`, `/map`, `/beds`, `/patients`, `/requests`, `/transfers`, `/ambulances`, `/driver`, `/profile`, `/analytics`).
2. **AI Smart Hospital Matching**: In `/requests`, click **+ New Referral**, toggle **AI Smart Match**, and confirm a recommended hospital.
3. **Transfer & Live Ambulance GPS**:
   - Accept a referral in `/requests` -> Create transfer in `/transfers` and assign an ambulance.
   - Open `/driver` in one browser tab, select the ambulance, grant GPS permission, and click **Grant GPS & Start Live Location Sharing**.
   - Open `/ambulances` in another tab to observe the live marker, OSRM road route, remaining distance, and ETA updating.
4. **Digital Handoff & Completion**: In `/patients`, open **Handoff**, attach a report, and acknowledge receipt. Confirm arrival in `/transfers` to mark the transfer `Completed`.
5. **Analytics & PDF Export**: Open `/analytics`, filter by date/hospital/specialty, inspect Recharts graphs, and click **Export PDF Report**.
6. **AI Copilot**: Click **ReferBot AI** (bottom-right), test English/Hindi/Hinglish queries, voice input, copy, regenerate, and clear history.
