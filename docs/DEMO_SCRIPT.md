# Finomal — 3-Minute Judge Demo Script

**Opening (0:00 – 0:25)**
- "Finomal is a pre-authorization fraud intelligence prototype: *See the risk. Connect the signals. Prevent the fraud.* Everything you see runs on deterministic synthetic data—no real card, credential, or PII data."
- Point to the **Overview** KPIs: all counts (analyzed transactions, LOW/MEDIUM/HIGH breakdown, suspicious graph links, identity alerts, open cases) are computed live from SQLite.

**Live Simulator & Guardrails (0:25 – 1:15)**
- Open **Pre-Transfer Prevention** (or launch **Guided Demo**).
- Click **Scenario A (Normal)**: show LOW score (~4–8) and `"Normal authorization"`.
- Click **False-Positive Guardrail** (large wire + new device, known beneficiary, clean network): show it stays **below 60 (NOT HIGH)**, proving new device/location alone never blocks legitimate wealth transfers.
- Click **Scenario C (Network Hub)**: show all 5 component scores (IIP, STA, AMND, Behavioural, CFTI/PPFIC) feeding the Central Engine -> HIGH risk -> `"Human review per simulated bank policy"`. Notice the explanation reports suspicious indicators and confidence, never proving fraud or labeling any account `"mule"`.

**Graph & Deep Dive (1:15 – 1:55)**
- Open **Fraud Network Explorer**, toggle **Suspicious Only**, and click node **2007**.
- Click **Deep Dive** into **Mule Account Investigation**: show the 5-sender fan-in, common upstream source (`ACC-2001`), and exact 18–26 minute rapid pass-through sequences.

**Governance, Collaboration & Security (1:55 – 2:35)**
- Show **Threat Intelligence (CFTI)**: point out real **PSI & KS** amount drift checks and the two-step **Analyst Validate -> Supervisor Approve** model governance (no auto-retraining on unverified alerts).
- Show **Bank Collaboration (PPFIC)**: highlight the explicit `"PROTOTYPE: pseudonymized matching, NOT cryptographic PSI"` notice and Bank A/B/C salted token matching.
- Click **Role Sign In** in the header to show bcrypt-backed Analyst / Supervisor / Admin RBAC and account-ID masking for non-analyst roles.

**Reproducible Benchmark (2:35 – 3:00)**
- Open **Testing** and click **Run Full 200-Tx Test Suite**: highlight Precision, Recall, F1, False-Positive Rate, Confusion Matrix, median/p95 millisecond latency, and the synthetic-data caveat.
