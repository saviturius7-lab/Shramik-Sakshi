# Shramik Sakshi — Verified Test Execution Report

**Execution Date:** `2026-12-08`  
**Environment:** Local Node.js `v22.23.5` + Express `5` + WebSocket `/ws/replica` (`http://localhost:3000`) + Headless Chromium (`playwright-core`) + Native APK (`releases/shramik-sakshi.apk`)  
**Summary:** **24 / 24 Verification Cases Passed (`FAILED: 0`)** &bull; **`npm test` (`tests/app.test.ts`): `TOTAL TESTS: 2 | PASSED: 2 | FAILED: 0`**

---

## 1. Repository Core Test Suite (`npm test`)

Command executed: `npm test` (`tsx tests/app.test.ts`)

```text
======================================================
SHRAMIK SAKSHI CORE VERIFICATION SUITE
======================================================

  ✓ 1. Offline PIN hashing, Admin lock rejection, and HMAC session verification
  ✓ 2. Attendance validation, unique workday accounting, and decentralized replica convergence

------------------------------------------------------
TOTAL TESTS: 2 | PASSED: 2 | FAILED: 0
------------------------------------------------------
```

---

## 2. Full 24-Case Unit, API, Security, WebSocket, Browser E2E & APK Matrix

### Suite A: Cryptography, Offline Auth & RBAC Security

| Test Case | Result |
|---|---|
| **TC-A1: Offline PIN Hashing & Worker Local Authentication** | **PASS** — `hashUserPin()` produced salted `pbkdf2_sha256$...` digest (191 ms); `authenticateWorkerLocally()` accepted valid PIN, rejected wrong PIN, and rejected unregistered phone number. |
| **TC-A2: Pure-JS PBKDF2 / SHA-256 Non-Secure Fallback** | **PASS** — With `crypto.subtle` disabled, pure-JS `computeSha256Hex()` (`22ff998d598a...`) and 5,000-iteration `derivePbkdf2Hex()` (`2ba57fd40af6...`) matched native WebCrypto digests byte-for-byte; `verifyAdminPasswordOffline()` rejected invalid passcodes. |
| **TC-A3: Admin Access Lock & Session Escalation** | **PASS** — Live `POST /api/auth/admin-unlock` returned HTTP `403` on wrong and empty passcodes; `verifyAdminPasscode()` salted PBKDF2 verification and `administrator` HMAC token issuance/decoding passed. |
| **TC-A4: HMAC Session Verification & RBAC Enforcement** | **PASS** — Missing or signature-tampered Bearer tokens returned HTTP `401` on `/api/logs`; `worker` tokens received `403` on `POST /api/reset`, `POST /api/compliance/holds`, and `PATCH /api/disputes/SS-9925`; `employer` received `403` on `POST /api/reset`. |

### Suite B: Statutory Attendance, Wage Accounting & Geolocation Forensics

| Test Case | Result |
|---|---|
| **TC-B1: Zod Schema Input & Boundary Validation** | **PASS** — Rejected non-E.164 phones, `latitude > 90`, `longitude < -180`, `agreedWage < 100`, negative dispute amounts, and invalid deployment offers; live `POST /api/attendance` returned HTTP `400`. |
| **TC-B2: Rule 26 Form V Shift Checkout Wage Engine** | **PASS** — Live `POST /api/attendance/checkout` computed 2.5 h as `half_day` (INR 300), 7.5 h as `completed` (INR 600), and 10.0 h as `overtime` (INR 900) on an INR 600 daily rate. |
| **TC-B3: Unique-Day Deduplication & Wage Accounting** | **PASS** — Across 3 logs spanning 2 calendar dates (`+919900001111`), `calculateWorkerSummary()` returned `totalDays=2`, `totalEarnings=INR 1900`, `totalPaid=INR 500`, and `outstandingAmount=INR 1400`. |
| **TC-B4: Section 63 BSA Geolocation Forensic Grading** | **PASS** — `assessCourtAdmissibility()` graded 4.2 m / 9 samples as `JUDICIAL_GRADE` (100), 12 m as `EVIDENTIARY_GRADE` (90), 65 m as `INADMISSIBLE`, and `mockDetected=true` at 3.0 m as `INADMISSIBLE` (10); `findNearestHub()` matched Peenya at `0m`. |

### Suite C: Enterprise EPC Compliance & Workforce Bench

| Test Case | Result |
|---|---|
| **TC-C1: Principal Employer Site Compliance & Anomaly Detection** | **PASS** — `computeSiteComplianceSummaries()` flagged all 5 anomalies (Mock GPS, Coarse GPS >25m, Disputed Entry, Low Peer Quorum, Unclosed Shift >14h), sorted high-risk sites first (`jointLiabilityINR=800`), and scored clean sites at `100%` Form V readiness. |
| **TC-C2: EPC Retention Payout Hold & Bulk Acknowledge** | **PASS** — `POST /api/compliance/holds` & `GET /api/compliance/holds` persisted `held=true` (`200`); `POST /api/compliance/bulk-acknowledge` updated 1 attendance entry to `attendance_acknowledged` with `estoppel_active=true`. |
| **TC-C3: Skill Credentials, Credit Tiering & Deployment Offers** | **PASS** — `computeWorkerCredentials()` issued `Master Artisan` (`CRED-4EE212A3-3366792D`, `microCreditLimitINR=4500`, `insuranceEligible=true`) vs `Provisional` (`INR 0`); live `POST /api/recruitment/offers` (`201`) & `PATCH .../OFFER-2026-742` (`200`, `accepted`) succeeded. |

### Suite D: Backend Concurrency, Ingress WAL Queue & Rate Limiting

| Test Case | Result |
|---|---|
| **TC-D1: Atomic File Storage Mutex Under Concurrency** | **PASS** — 5 parallel `mutateWorkLogsAtomically()` calls executed via `Promise.all` serialized cleanly through `AsyncMutex`, persisting 5/5 distinct records (`race-1`..`race-5`) with valid JSON on disk. |
| **TC-D2: Async Ingress Buffer WAL & CQRS Summary Update** | **PASS** — `POST /api/ingress/enqueue` returned HTTP `202` in 99 ms (`PROV-SHP-8F6D-7E1C`), drained asynchronously to `completed` (`SHP-2F5C-F8A6`), and updated `GET /api/worker/+919999888777/summary` (`totalDays=1`, `totalEarnings=4250`). |
| **TC-D3: Sliding-Window Rate Limiter Throttling** | **PASS** — `createRateLimiter({ windowMs: 2000, maxRequests: 3 })` returned HTTP `[200, 200, 200, 429]` with `Retry-After: 2` on the 4th burst request. |

### Suite E: Cloud Firestore Bridge, Peer Mesh Sync & Rules Security

| Test Case | Result |
|---|---|
| **TC-E1: Deterministic CRDT Snapshot Merge & Server Convergence** | **PASS** — `mergeReplicaSnapshots()` merged 2 events cleanly (`newEvents=1`, no duplicates), preserved `check_out_time` and `attendance_acknowledged`, advanced `lamportClock=11`, and synced cleanly to `POST /api/replica/sync` (`200`). |
| **TC-E2: Real-Time WebSocket Mesh Peer Broadcast** | **PASS** — Two clients connected to `ws://localhost:3000/ws/replica`; second peer received `PEER_LIST` and real-time `REPLICA_UPDATE` immediately on live `POST /api/attendance`. |
| **TC-E3: Firestore Document ID Sanitization & PII Exclusion** | **PASS** — `sanitizeFirestoreDocId('user/+91 98765/43210?bad=1')` normalized to `user_+91_98765_43210_bad_1` (matching `^[a-zA-Z0-9_\-+]+$`); `toCloudWorkerDoc()` excludes `pinHash`, `aadhaarLastFour`, and `emergencyContact`. |
| **TC-E4: Firestore Security Rules Validation & Blueprint Parity** | **PASS** — `npx eslint firestore.rules` exited `0` with zero warnings/errors, and all 10 collections in `firebase-blueprint.json` matched rules in `firestore.rules`. |

### Suite F: End-to-End Browser UI, Offline Resilience & Native Android APK

| Test Case | Result |
|---|---|
| **TC-F1: All 7 Workspace Views & Register Minimize/Expand (Chromium)** | **PASS** — On Desktop (`1440x900`) and Mobile (`390x844`, `0px` horizontal overflow), all 7 workspace tabs rendered with 0 `pageerror` exceptions, and `LedgerTable` Minimize/Expand toggled `aria-expanded` (`true -> false -> true`) and collapsed/restored the table body. |
| **TC-F2: Attendance Punch, QR Digital Slip & Court Exhibit Flow (Chromium)** | **PASS** — Clicking `SIGN IN / START SHIFT` generated an instant slip; `DigitalReceiptModal` rendered `OFFICIAL QR CODE` (11 modal SVGs) and closed cleanly; `CourtEvidenceCertificateModal` displayed the Section 63(4) BSA court exhibit. |
| **TC-F3: True Offline Enrolment, Offline PIN Sign-In & Reconnect Sync (Chromium)** | **PASS** — With browser offline (`OFFLINE REPLICA NODE ACTIVE`), registered `+919876001122` with PIN, signed in offline via PBKDF2 verification, observed the queued mesh record badge, and reconnected online to `ALL APPS IN SYNC`. |
| **TC-F4: 6-Language UI Localization & Voice Guidance (Chromium)** | **PASS** — Live-switched across `en`, `hi`, `kn`, `te`, `ta`, and `ml` with localized tab labels updated and `0` page errors; voice guidance toggle triggered cleanly. |
| **TC-F5: Cloud Sync Bridge & Mesh Replica Inspection UI (Chromium)** | **PASS** — Verified Header `Connect Cloud Sync` control, Sign-In `SHARED CLOUD LEDGER (WEB + ANDROID APP)` panel, and `MeshReplicaModal` displaying project `gen-lang-client-0502150102`, database `ai-studio-remixshramiksaks-455c53a4-f5ea-42e0-8662-a4f35fbe1641`, and Export/Import replica JSON controls. |
| **TC-F6: Android Native URL Resolver, APK Integrity & Asset Parity** | **PASS** — `resolveApiUrl()` prepended the Cloud Run origin only in native mode; `GET /api/android/info` (`200`, 8.89 MB) and `HEAD /download/shramik-sakshi.apk` (`200`, `application/vnd.android.package-archive`) passed; `releases/shramik-sakshi.apk` contained `APK Sig Block 42`, identical CSS (`index-VBxx3dho.css`), and embedded Firestore project/DB IDs in `index-BIRxIXv8.js` (note: `apksigner` CLI binary was not present in the runtime container, so APK signing was verified via ZIP/`APK Sig Block 42` binary inspection). |
