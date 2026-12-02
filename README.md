# Finomal — Pre-Authorization Fraud Intelligence Platform

> **See the risk. Connect the signals. Prevent the fraud.**

Finomal is an interactive hackathon Round 2 prototype of an AI-assisted pre-authorization fraud intelligence platform. Every synthetic transaction passes through a central risk engine combining six signal modules before authorization. **All accounts, transactions, login records, and partner-bank matches are 100% synthetic.**

## Chosen Stack (Environment Check)

- **Frontend:** React 19 + TypeScript + Tailwind CSS v4 + Vite
- **Backend API:** Node.js + Express + Zod validation + `bcryptjs` password hashing
- **Database:** SQLite (`node:sqlite` built-in `DatabaseSync`, parameterized prepared statements)
- **Graph Analytics:** In-process TypeScript Directed Graph Engine (NetworkX-equivalent detectors)

*(Selected automatically as fallback because FastAPI, PostgreSQL, and Neo4j are not installed in this runtime.)*

## Feature Status Matrix

| Feature | Status | Notes |
| --- | --- | --- |
| Central Risk Engine (`0.20*IIP + 0.25*STA + 0.25*AMND + 0.15*Behavioural + 0.15*ThreatIntel`) | **Implemented** | Real deterministic scoring from inputs, graph, and DB; Admin-configurable weights |
| Pre-Transfer Prevention Simulator (`POST /api/assess`) | **Implemented** | All 6 modules feed one decision path with 4 one-click scenarios + reset |
| Identity Protection (IIP) | **Implemented / Simulated** | Real scoring logic over simulated login telemetry & device history |
| Smart Transaction Authorization (STA) | **Implemented** | Z-score vs sender baseline, 24h velocity, threshold-proximity structuring, rail risk |
| Mule Network Detection (AMND) & Interactive Graph Explorer | **Implemented** | In-process directed graph (23 synthetic accounts, 58+ edges), fan-in, rapid forwarding, chain depth, flagged proximity, ego density |
| Threat Intelligence (CFTI) + Drift (PSI & KS) | **Implemented** | Real Population Stability Index (PSI), Kolmogorov-Smirnov (KS) check, and human-in-the-loop calibration approval |
| Investigation Centre & Case Workflow | **Implemented** | Linked cases, 5 workflow statuses, notes, evidence records, analyst feedback |
| RBAC & Security Controls | **Implemented** | `bcryptjs` hashing, HMAC Bearer tokens in memory, 3 roles (Analyst/Supervisor/Admin), account ID masking for non-analyst roles, full audit log |
| Bank Collaboration (PPFIC) | **Simulated (Prototype)** | Salted SHA-256 pseudonymized matching across simulated Banks A, B, C (explicitly labeled NOT cryptographic PSI) |
| Cryptographic Private Set Intersection (ECDH-PSI / OPRF) | **Future Integration** | Swappable `PrivateSetIntersectionProvider` interface ready in `server/ppfic.ts` |
| Production Core Banking & Payment Rail Hooks | **Future Integration** | Replace synthetic SQLite seed with ISO 20022 / FedNow / ACH pre-auth webhook stream |

## Setup & Run

```bash
# 1. Install dependencies (if not already installed)
npm install

# 2. Start Finomal full-stack server on port 3000
npm run dev

# 3. Verify TypeScript & production build
npm run lint
npm run build
```

Open `http://localhost:3000` in your browser.

## Running the Automated Test Suite

- **In the UI:** Open the **Testing** tab in the left sidebar and click **Run Full 200-Tx Test Suite**.
- **Via API:**
  ```bash
  curl -X POST http://localhost:3000/api/test-suite/run
  ```
- **What it runs:** 200 deterministic labeled synthetic transactions (fixed seed `20261202`, ~20% fraud-labeled) covering normal transfers, unusual amounts, new beneficiaries, unusual identity sessions, multi-hop intermediaries, false-positive edge cases, latency (`median` & `p95` ms), confusion matrix, and RBAC/data-minimization checks.

## Documentation

- Architecture: `docs/ARCHITECTURE.md`
- OpenAPI 3.0 Spec: `docs/API_OPENAPI.yaml` (and `GET /api/openapi.json`)
- 3-Minute Judge Demo Script: `docs/DEMO_SCRIPT.md`
- Sample Synthetic Data: `data/sample_transactions.json`
