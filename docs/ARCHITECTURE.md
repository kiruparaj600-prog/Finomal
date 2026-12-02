# Finomal System Architecture

## 1. Unified Pre-Authorization Flow (PTFP)

Every transaction assessed via `POST /api/assess` passes sequentially through one non-bypassable workflow in `server/engine.ts`:

```
Transaction Input
   ├──► 1. Identity Protection (IIP)         [weight 0.20]
   ├──► 2. Smart Authorization (STA)         [weight 0.25]
   ├──► 3. Network Graph (AMND)              [weight 0.25]
   ├──► 4. Behavioural Baseline              [weight 0.15]
   └──► 5. Threat Intel (CFTI) + PPFIC       [weight 0.15]
                │
                ▼
     Central Risk Engine (0–100)
       • 0–29   LOW    -> Normal authorization
       • 30–59  MEDIUM -> Additional verification
       • 60–100 HIGH   -> Human review per simulated bank policy
```

## 2. Guardrails & Policy Design

- **Non-Accusatory Explanations:** Scores indicate statistical or structural anomaly—never proof of fraud. Accounts are never labeled `"mule"`; graph outputs report `"suspicious indicators"` alongside an `investigationConfidence` percentage.
- **Identity Guardrail:** A new device or geolocation mismatch alone never pushes an otherwise clean transaction into `HIGH`.
- **Human-in-the-Loop Model Governance:** Unverified alerts never trigger automatic retraining. Calibration proposals require `Analyst` validation followed by `Supervisor` approval (`model_updates` table), with both actions recorded in `audit_logs`.

## 3. Graph Analytics Engine (`server/graph.ts`)

Operates in-process over SQLite `accounts` and `transactions` tables:
1. **Fan-In & Common Source:** Counts distinct inbound senders and detects shared upstream funding accounts.
2. **Rapid Forwarding:** Matches inbound and outbound edges through an account within `<= 180` minutes retaining `50%–125%` of inbound value.
3. **Intermediary Chain Depth:** Traverses upstream and downstream directed paths to measure multi-hop relay depth.
4. **Flagged Proximity:** BFS shortest path distance to accounts carrying active suspicious-indicator flags.
5. **Ego Cluster Density:** Measures directed edge density within the 1-hop neighborhood.

## 4. Security & Privacy Architecture

- **Authentication & RBAC (`server/auth.ts`):** Passwords hashed with `bcryptjs` (cost 10). Sessions use HMAC-SHA256 signed Bearer tokens held in JS memory (never `localStorage`).
- **Data Minimization:** Unauthenticated viewers and `admin` role receive masked account references (`ACC-••••-2007`) from the server; `analyst` and `supervisor` roles receive unmasked synthetic IDs for case triage.
- **PPFIC Extensibility (`server/ppfic.ts`):** Uses salted SHA-256 pseudonymized tokens across simulated Banks A, B, and C behind the `PrivateSetIntersectionProvider` interface, ready to swap in ECDH-PSI later.
