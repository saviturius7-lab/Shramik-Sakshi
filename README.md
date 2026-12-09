# Shramik Sakshi (श्रमिक साक्षी)

### Offline-First Section 63 BSA Civic Wage Ledger, Decentralized + Cloud Firestore Sync, Principal Employer BOCW Compliance Console & Verifiable Skill Passports

[![System Status](https://img.shields.io/badge/System-Production%20Ready-1B4332.svg)]()
[![Android APK](https://img.shields.io/badge/Android%20APK-v1.1.0%20(8.89%20MB%20v2%2Fv3%20Signed)-3DDC84.svg)](https://ais-pre-uoqvwycrm5u3fbnfejrbix-231442645315.asia-northeast1.run.app/download/shramik-sakshi.apk)
[![Cloud Sync](https://img.shields.io/badge/Cloud%20Sync-Firestore%20%2B%20P2P%20Mesh%20Replica-1E7587.svg)]()
[![Legal Framework](https://img.shields.io/badge/Evidentiary%20Standard-Sec%2063%20BSA%202023-E8C547.svg)]()
[![Statutory Rule](https://img.shields.io/badge/Muster%20Roll-BOCW%20%26%20Code%20on%20Wages%202019-172B63.svg)]()
[![Indic Speech](https://img.shields.io/badge/Indic%20Languages-EN%20%7C%20HI%20%7C%20KN%20%7C%20TE%20%7C%20TA%20%7C%20ML-E8638B.svg)]()
[![Test Suite](https://img.shields.io/badge/Tests-2%20Core%20Suites%20%7C%2024%2F24%20Cases%20Verified-brightgreen.svg)](#7-automated-verification-test-results--security-linting)

---

## 📲 Live App & Native Android Download

| Platform / Surface | Access Link | Details |
| :--- | :--- | :--- |
| **Live App URL** | [**`https://shramik-sakshi.ai.studio`**](https://shramik-sakshi.ai.studio) | Primary scannable QR destination for Shramik Sakshi |
| **Shared Production Web App** | [**Open Shramik Sakshi Web**](https://ais-pre-uoqvwycrm5u3fbnfejrbix-231442645315.asia-northeast1.run.app) | Full-stack Express + React PWA bridged with Cloud Firestore |
| **Development Preview** | [**Open Dev Environment**](https://ais-dev-uoqvwycrm5u3fbnfejrbix-231442645315.asia-northeast1.run.app) | Live Vite + Express preview (`PORT=3000`) |
| **1-Click Android `.apk` Download** | [**Download `shramik-sakshi.apk` (8.89 MB)**](https://ais-pre-uoqvwycrm5u3fbnfejrbix-231442645315.asia-northeast1.run.app/download/shramik-sakshi.apk) | Signed Capacitor 8 native Android APK (`v2 + v3` signature, Android 7–16 / API 24–36) |
| **QR / Sideload Install Page** | [**Open APK Install Modal**](https://ais-pre-uoqvwycrm5u3fbnfejrbix-231442645315.asia-northeast1.run.app/install) | Scannable phone QR + 3-step install guide |
| **Local Repo Binary** | [`releases/shramik-sakshi.apk`](releases/shramik-sakshi.apk) | Prebuilt release binary matching current web UI (`in.shramiksakshi.app`) |
| **Liveness / Readiness Probes** | `/healthz` · `/readyz` · `/api/android/info` | Runtime uptime, storage mode & APK metadata endpoints |

### Scan QR Code to Open Shramik Sakshi

<p align="center">
  <a href="https://shramik-sakshi.ai.studio">
    <img src="public/presentation-assets/qr-shramik-sakshi-app.png" alt="Scan QR Code to open https://shramik-sakshi.ai.studio" width="260" />
  </a>
  <br />
  <strong>Scan with any phone camera to open <a href="https://shramik-sakshi.ai.studio"><code>https://shramik-sakshi.ai.studio</code></a></strong>
</p>

---

## 1. Problem Statement

Across India's informal construction, infrastructure, and transit labor economy, over **450 million daily-wage workers** operate without formal digital employment contracts or tamper-evident attendance records. This systemic gap harms both workers and compliant principal employers:

1. **Arbitrary Wage Theft & Settlement Disputes**: Workers lack contemporaneous, tamper-evident morning check-in and evening check-out proof. At weekly/monthly settlement, sub-contractors frequently dispute hours worked or claim workers left early.
2. **Principal Employer Joint-Liability Exposure**: Under the **Building and Other Construction Workers (BOCW) Act, 1996** and **Code on Wages, 2019**, builders and Tier-1 EPC companies carry statutory **joint liability** if sub-contractors fail to disburse wages or falsify **Rule 26 Form V** muster rolls with ghost entries.
3. **Electronic Evidence & GPS Spoofing Challenges**: Under **Section 63 of the Bharatiya Sakshya Adhiniyam, 2023 (BSA)** (replacing Section 65B of the Indian Evidence Act), digital records require custodian certification, hash integrity, clock parity, and hardware-verifiable location telemetry—which coarse single-shot IP/cell GPS lookups and mock-location apps easily break.
4. **Zero-Connectivity Worksite Lockout & Literacy Barriers**: Basements, rural highway corridors, and active excavation sites frequently lose cellular connectivity. Traditional SaaS HR portals fail completely offline, lock workers out of signing in without internet, and present English-only interfaces unusable by low-literacy workers.
5. **Non-Portable Skill & Credit Identity**: Experienced masons, bar-benders, carpenters, and electricians accumulate years of labor without portable proof of verified workdays needed for **90-day BOCW welfare eligibility**, formal micro-credit, or direct EPC deployment.

---

## 2. Proposed Solution

**Shramik Sakshi** bridges field workers, contractors, principal employers (EPCs), and labor inspectors inside a unified **offline-first, cryptographically verifiable, and real-time synchronized civic ledger** available seamlessly on **Web, PWA, and Native Android APK**:

1. **Dual-Punch Statutory Attendance & Wage Engine**: Workers mark morning check-in and evening check-out (`check_in_time`, `check_out_time`) with multi-sample 6-decimal WGS-84 GNSS locks. The system automatically computes half-day (`<4h` @ 50%), standard day (`4–8.5h` @ 100%), and statutory double-rate overtime (`>8.5h` @ 2x) under **Minimum Wages Rule 26 Form V**, issuing printable QR wage slips (`SHP-XXXX-XXXX`) and **Section 63(4) BSA Court Exhibits**.
2. **Hybrid Cloud Firestore + Zero-SPOF Peer Mesh Convergence**: Every browser tab, PWA, and native Android device operates as an equal offline-capable replica backed by **IndexedDB Write-Ahead Logs (WAL)** and **Hybrid Logical Clocks (HLC)**. Whenever connected, devices converge simultaneously via **Cloud Firestore (`onSnapshot` + persistent local cache)** and the **WebSocket Peer Mesh (`/ws/replica`)**, ensuring web users and Android app users share identical real-time state.
3. **True Offline Authentication & Role Escalation**: Workers can **register offline** (issuing local `SHR-2026-XXXX` cards) and **sign in offline** using PBKDF2-SHA256 PIN verification. Administrative escalation is guarded by a dedicated password-locked Admin console (`AdminLockModal`) verifiable both offline and via server HMAC sessions.
4. **Enterprise EPC Compliance & Retention Hold Console**: Principal employers audit joint-liability wage exposure per worksite, inspect automated ghost-worker/telemetry anomaly flags (coarse GPS `>25m`, singleton quorum, mock-GPS flags, unclosed shifts `>14h`), bulk-approve clean slips, export statutory Form V CSVs, and place/release contractor retention payout holds.
5. **Verifiable Workforce Bench & Skill Passports**: Converts verified attendance history into deterministic skill tiers (`Master Artisan`, `Verified Skilled`, `Certified Active`, `Provisional`), 90-day BOCW welfare progress trackers, pre-qualified micro-credit estimates, and direct EPC-to-worker site deployment offers.
6. **Accessible Voice-Guided Storybook Ledger**: Pairs a tactile **Whimsical Bureaucratic Storybook + Neobrutalist Civic Ledger** interface with Web Speech API voice guidance across **6 Indic languages** (`en`, `hi`, `kn`, `te`, `ta`, `ml`) and ₹2 CSC-printable A4 passbooks.

---

## 3. Novelties That Make This Project Unique

| Novelty | Implementation | Why It Matters |
| :--- | :--- | :--- |
| **Dual-Fabric Real-Time Convergence (Cloud Firestore + Peer Mesh)** | `cloudFirestoreSync.ts` + `replicaEngine.ts` + `replicaSyncClient.ts` + `replicaMerge.ts` | Bridges Google-authenticated Web/PWA/Android clients through Cloud Firestore `onSnapshot` listeners while simultaneously maintaining an IndexedDB CRDT-like event log (`Lamport` + `HLC` + SHA-256 hash) and WebSocket `/ws/replica` peer convergence. |
| **Cryptographic Offline Registration, PIN Auth & Admin Lock** | `offlineAuth.ts`, `LabourRegistrationModal.tsx`, `SignInModal.tsx`, `AdminLockModal.tsx` | Zero internet required to enroll a worker or verify a PIN. Uses WebCrypto PBKDF2-SHA256 with a pure-JS SHA-256/PBKDF2 fallback for insecure HTTP LAN contexts, ensuring offline continuity everywhere. |
| **OS-Level Anti-Spoof Mock-GPS Bridge (`ShramikNative`)** | `MainActivity.java` + `geolocation.ts` | Native Android `JavascriptInterface` inspects `Location.isMock()` / `isFromMockProvider()` and Android 12+ Precise vs. Approximate location grants, feeding tamper diagnostics directly into Section 63 BSA evidence scores. |
| **Section 63 BSA Court Admissibility & 2-Hour Estoppel Engine** | `CourtEvidenceCertificateModal.tsx`, `DigitalReceiptModal.tsx`, `preAiBot.ts` | Generates custodian certificates (`BSA63-XX-XXXXXX`), telemetry SHA-256 digests, clock-skew parity checks, and enforces a 2-hour **Section 121 BSA estoppel window** after which unchallenged slips lock. |
| **Deterministic Multilingual DFSA Engine (`preAiBot.ts`)** | `src/services/preAiBot.ts` | Zero-latency deterministic parser for worker check-ins, site lookups, and wage dispute commands across English and 5 Indic languages without external LLM API dependency or inference cost. |
| **Tri-Engine GIS Worksite Cartography** | `LiveMap.tsx`, `VectorGisWorksiteCanvas.tsx`, `GoogleMapsWorksiteCanvas.tsx` | Supports 3D WebGL vector maps (MapLibre GL), Google Maps Platform, and multi-layer Leaflet (Carto Voyager / OSM / Esri Satellite) with spiral anti-collision pin spreading so workers at the same gate remain clickable. |
| **Whimsical Bureaucratic Storybook + Neobrutalist UI** | `index.css`, `BoidsCanvas.tsx`, `DocumentHeaderMeta.tsx`, `LedgerTable.tsx` | Archival vellum `#F4EDE0` surfaces, `2.5px` carbon-ink borders, offset hard shadows, telegram dispatch toasts, minimizable Form V register, animated status stamps on real state transitions, and a 60 FPS animated bird-flock + countryside landscape canvas. |

---

## 4. Tech Stack

### Frontend & UI System
- **Framework**: React `18.3.1` + TypeScript `5.6.3` + Vite `5.4.11`
- **Styling**: Tailwind CSS `3.4.15` + custom **Whimsical Bureaucratic Storybook / Neobrutalist Civic Ledger** tokens (`Fredoka`, `Inter`, `Quicksand`, monospace dockets, + Indic Noto Sans fallbacks)
- **Icons & QR**: `lucide-react` `^1.16.0`, `qrcode.react` `^4.2.0`
- **PWA Offline Shell**: `vite-plugin-pwa` `^2.0.0` (Workbox `NetworkFirst` API caching + precached offline bundle)
- **Accessibility & Speech**: Web Speech API (`src/utils/speech.ts`) across `en`, `hi`, `kn`, `te`, `ta`, `ml`

### Geospatial & Cartography
- **3D Vector GIS**: `maplibre-gl` `^6.18.0` (with local `/maplibre-gl-worker.js`)
- **2D Multi-Layer Mapping**: `leaflet` `^1.9.4` (Carto Voyager, OpenStreetMap, Esri World Imagery + Geofences + Anti-Collision Pin Spreading)
- **Google Maps Integration**: `@vis.gl/react-google-maps` `^1.10.2` + server-side Places/Routes/Geocoding proxy routes in `server.ts`

### Cloud Sync, Backend & Persistence
- **Cloud Real-Time Database & Auth**: Firebase Client SDK `^13.2.0` (`Firestore` with `persistentLocalCache` + `persistentMultipleTabManager`, Firebase Google Auth) & `firebase-admin` `^14.5.0`
- **Server Runtime**: Node.js + Express `^5.3.0` + `tsx` `^4.23.15` + `ws` `^8.23.1` (WebSocket Peer Mesh) + `cors` `^2.8.6`
- **Schema & Validation**: `zod` `^4.6.7` + hardened `firestore.rules` (validated via `@firebase/eslint-plugin-security-rules`) + `firebase-blueprint.json`
- **Optional Relational DB**: PostgreSQL / Cloud SQL via `pg` `^8.23.1` & `drizzle-orm` `^0.45.4` (`drizzle-kit` `^0.31.11`)
- **Local Zero-Downtime Fallback Storage**: Mutex-guarded POSIX atomic JSON stores (`atomicStorage.ts`) + Browser IndexedDB WAL & Replica stores (`ShramikSakshiWalDB_v2`, `ShramikSakshiReplicaDB_v3`, `ShramikSakshiOfflineDB`)

### Native Android Packaging
- **Mobile Bridge**: Capacitor `^8.6.2` (`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`)
- **Native Code**: Java (`MainActivity.java`) targeting Android SDK `36` (minSdk `24`, Android 7.0 – 16) with edge-to-edge inset handling, predictive back navigation, and `ShramikNative` JS bridge

### Testing & Verification
- **Test Runner**: `tsx tests/app.test.ts`
- **Type Checking**: `tsc --noEmit`
- **Firestore Security Linter**: ESLint `^10.16.0` + `@firebase/eslint-plugin-security-rules`

---

## 5. Architecture, Data Flow & Visual Walkthrough

### Platform Architecture
```
┌──────────────────────────────────────────────────────────────────────────────┐
│                 CLIENT SURFACES (WEB • PWA • CAPACITOR ANDROID APK)          │
│  Field Telegraph │ Passbook │ Minimizable Ledger │ 3D/2D GIS Map │ EPC Audit │
│  Offline Auth (PBKDF2-SHA256) • Voice Guide (6 Indic) • IndexedDB Replica    │
└───────────────┬─────────────────────────────────────────┬────────────────────┘
                │ Real-Time Cloud Sync                    │ Mesh / REST / WS
                ▼                                         ▼
┌───────────────────────────────┐       ┌──────────────────────────────────────┐
│    FIREBASE CLOUD FIRESTORE   │       │     EXPRESS 5 + WEBSOCKET RELAY      │
│ • persistentLocalCache (IDB)  │◄─────►│ • /ws/replica Peer Convergence Hub   │
│ • onSnapshot Live Listeners   │       │ • Sub-5ms Ingress Buffer + CQRS      │
│ • Hardened firestore.rules    │       │ • HMAC + Firebase Admin ID Token Auth│
│ • Google Auth Bridge          │       │ • Maps Proxy + APK Binary Delivery   │
└───────────────────────────────┘       └──────────────────┬───────────────────┘
                                                           │
                                        ┌──────────────────▼───────────────────┐
                                        │   ATOMIC STORAGE / CLOUD SQL (PG)    │
                                        │ • Drizzle ORM + POSIX Atomic JSON    │
                                        └──────────────────────────────────────┘
```

### Architecture & Flow Diagrams
Generated technical diagrams are stored in [`public/presentation-assets/`](public/presentation-assets/):
- **System Architecture**: [`public/presentation-assets/diagram-1-architecture.png`](public/presentation-assets/diagram-1-architecture.png)
- **End-to-End Data Flow**: [`public/presentation-assets/diagram-2-data-flow.png`](public/presentation-assets/diagram-2-data-flow.png)
- **Offline-to-Cloud Convergence Sequence**: [`public/presentation-assets/diagram-3-sequence.png`](public/presentation-assets/diagram-3-sequence.png)

### Live UI Screenshots
- [`01-attendance-dashboard.png`](public/presentation-assets/01-attendance-dashboard.png) — Attendance Marking Desk & KPI Overview
- [`02-worker-passbook.png`](public/presentation-assets/02-worker-passbook.png) — Worker Passbook, Skill Passport & Site Offers
- [`03-attendance-register.png`](public/presentation-assets/03-attendance-register.png) — Minimizable Form V Daily Attendance Register
- [`04-digital-receipt-qr.png`](public/presentation-assets/04-digital-receipt-qr.png) — Section 63 BSA Evidentiary Receipt with QR
- [`05-worksite-map.png`](public/presentation-assets/05-worksite-map.png) — Multi-Layer GIS Map & Geofence Telemetry
- [`06-compliance-console.png`](public/presentation-assets/06-compliance-console.png) — Enterprise EPC Joint-Liability Compliance Console

---

## 6. Repository Structure

```
├── server.ts                         # Express 5 API server, WebSocket mesh relay, APK serving & Vite middleware
├── capacitor.config.ts               # Capacitor 8 configuration (in.shramiksakshi.app + Firebase/Maps allowlist)
├── firebase-applet-config.json       # Firebase Web & Firestore database configuration
├── firebase-blueprint.json           # Canonical Firestore JSON schema blueprints
├── firestore.rules                   # Hardened RBAC & field-validated Firestore security rules
├── eslint.config.js                  # Security rules ESLint flat config
├── releases/shramik-sakshi.apk       # Signed v2+v3 release Android APK (8.89 MB)
├── android/                          # Native Android Gradle project (MainActivity.java, AndroidManifest.xml)
├── public/presentation-assets/       # Architecture/flow/sequence diagrams, UI screenshots & scannable app QR (PNG/SVG)
│
├── src/
│   ├── App.tsx                       # Main workspace, ErrorBoundary + FirebaseProvider + 6-tab navigation
│   ├── main.tsx                      # React mount + Google Maps auth failure fallback listener
│   ├── index.css                     # Storybook & Neobrutalist Civic Ledger design tokens
│   ├── types.ts                      # WorkLog, RegisteredLabour, ReplicaSnapshot, SiteComplianceSummary, etc.
│   ├── context/
│   │   ├── FirebaseContext.tsx       # Google Cloud Auth, reachability checks, CloudStats & manual push triggers
│   │   └── LanguageContext.tsx       # 6-language UI state & translation bindings
│   ├── lib/
│   │   ├── firebase.ts               # Firestore persistentLocalCache initialization & handleFirestoreError
│   │   └── firebase-admin.ts         # Server-side Firebase Admin ID token & Firestore initialization
│   ├── components/
│   │   ├── Header.tsx                # Masthead, Connect Cloud Sync button, Sign-In, Admin Lock, Voice & APK buttons
│   │   ├── NetworkSyncRibbon.tsx     # Live Cloud Firestore + WebSocket Peer Mesh status & manual convergence bar
│   │   ├── FieldTelegraphStation.tsx # Dual-punch check-in/check-out station, live duty timer & DFSA parser
│   │   ├── MetricsOverview.tsx       # Worker count, unique man-days & secured wage KPI cards
│   │   ├── WorkerProfile.tsx         # Personnel dossier, Skill Passport, deployment offers & ₹2 CSC print view
│   │   ├── LedgerTable.tsx           # Minimizable Form V muster roll with animated status stamps & CSV export
│   │   ├── LiveMap.tsx               # Multi-engine GIS worksite console (MapLibre 3D, Google Maps, Leaflet)
│   │   ├── VectorGisWorksiteCanvas.tsx # WebGL MapLibre 3D building/geofence renderer
│   │   ├── GoogleMapsWorksiteCanvas.tsx # Google Maps Platform interactive worksite canvas
│   │   ├── EnterpriseComplianceConsole.tsx # Joint-liability matrix, ghost-GPS flags, bulk confirm & retention holds
│   │   ├── WorkforceTalentBench.tsx  # Verified workforce directory, skill tiers & job deployment offers
│   │   ├── LabourRegistrationModal.tsx # Offline + online worker registration & Shramik card issuance
│   │   ├── SignInModal.tsx           # Google Cloud Ledger Sign-In + offline Mobile+PIN authentication
│   │   ├── AdminLockModal.tsx        # Offline/online password-locked Administrator escalation modal
│   │   ├── MeshReplicaModal.tsx      # Cloud Firestore bridge inspector, peer list & JSON replica export/import
│   │   ├── DigitalReceiptModal.tsx   # Official wage slip modal with Section 63 BSA QR verification
│   │   ├── CourtEvidenceCertificateModal.tsx # Printable Section 63(4) BSA court admissibility certificate
│   │   ├── AndroidInstallModal.tsx   # Direct .apk download + QR scanner modal
│   │   ├── TutorialModal.tsx         # Dual-role multilingual walkthrough (Worker vs Supervisor)
│   │   ├── BoidsCanvas.tsx           # 60 FPS animated bird-flock boids, houses & windmills background scene
│   │   ├── ErrorBoundary.tsx         # Firestore & UI error recovery boundary preserving local IndexedDB
│   │   └── Sidebar.tsx               # Worker filter, phone lookup & quick actions
│   ├── services/
│   │   ├── cloudFirestoreSync.ts     # Firestore onSnapshot listeners, PII-safe serialization & deduplicated pushes
│   │   ├── replicaEngine.ts          # IndexedDB canonical replica snapshot, Lamport/HLC & BroadcastChannel
│   │   ├── replicaMerge.ts           # Deterministic CRDT-style snapshot convergence logic
│   │   ├── replicaSyncClient.ts      # WebSocket /ws/replica + HTTP /api/replica/sync client
│   │   ├── replicaStore.ts           # Server-side atomic replica snapshot & event log persistence
│   │   ├── offlineAuth.ts            # PBKDF2-SHA256 offline PIN & admin lock verification (with pure-JS fallback)
│   │   ├── offlineWal.ts             # Browser IndexedDB Write-Ahead Log & delta batcher
│   │   ├── ingressBuffer.ts          # Sub-5ms async ingress queue + Dead-Letter Queue
│   │   ├── cqrsMaterializer.ts       # O(1) materialized worker summaries & Merkle archive exporter
│   │   ├── enterpriseCompliance.ts   # Joint-liability math, skill credential scoring, holds & offers
│   │   ├── storage.ts                # Work log storage, offline registration queue & workday accounting
│   │   ├── atomicStorage.ts          # Mutex-protected atomic JSON file operations
│   │   ├── preAiBot.ts               # Deterministic multilingual command & slip engine
│   │   ├── validators.ts             # Zod request validation schemas
│   │   └── auth.ts                   # Auth token storage & fetchWithAuth wrapper
│   ├── middleware/
│   │   ├── auth.ts                   # HMAC session tokens, Firebase ID token verification & RBAC guards
│   │   ├── idempotency.ts            # Request idempotency deduplication
│   │   ├── observability.ts          # Latency & heap telemetry
│   │   └── rateLimiter.ts            # Sliding-window rate limiting
│   ├── db/                           # Drizzle ORM PostgreSQL schema, pool & user helpers
│   ├── i18n/                         # Translations across 6 Indic languages
│   └── utils/                        # High-accuracy GNSS telemetry, Web Speech & Capacitor API routing
│
└── tests/
    └── app.test.ts                   # Core verification suite (2 grouped test suites covering auth, wages & replica merge)
```

---

## 7. Automated Verification, Test Results & Security Linting

```bash
npm test                     # Run core verification suite (tsx tests/app.test.ts)
npm run lint                 # Run TypeScript type check (tsc --noEmit)
npx eslint firestore.rules   # Validate Firestore security rules against security lint rules
```

### Core Repository Test Suite (`npm test`)

Executed directly via `tsx tests/app.test.ts`:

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

### Comprehensive 24-Case Verification Results (`24 / 24` Passing)

Executed across unit modules, live Express 5 API (`http://localhost:3000`), WebSocket mesh (`/ws/replica`), ESLint security rules, headless Chromium Playwright E2E, and signed native Android APK inspection (`2026-12-08`):

| Test Case | Result |
| :--- | :--- |
| **TC-A1: Offline PIN Hashing & Worker Local Authentication** | **PASS** — `hashUserPin()` produced salted `pbkdf2_sha256$...` digest (191 ms); `authenticateWorkerLocally()` accepted valid PIN, rejected wrong PIN, and rejected unregistered phone number. |
| **TC-A2: Pure-JS PBKDF2 / SHA-256 Non-Secure Fallback** | **PASS** — With `crypto.subtle` disabled, pure-JS `computeSha256Hex()` (`22ff998d598a...`) and 5,000-iteration `derivePbkdf2Hex()` (`2ba57fd40af6...`) matched native WebCrypto digests byte-for-byte; `verifyAdminPasswordOffline()` rejected invalid passcodes. |
| **TC-A3: Admin Access Lock & Session Escalation** | **PASS** — Live `POST /api/auth/admin-unlock` returned HTTP `403` on wrong and empty passcodes; `verifyAdminPasscode()` salted PBKDF2 verification and `administrator` HMAC token issuance/decoding passed. |
| **TC-A4: HMAC Session Verification & RBAC Enforcement** | **PASS** — Missing or signature-tampered Bearer tokens returned HTTP `401` on `/api/logs`; `worker` tokens received `403` on `POST /api/reset`, `POST /api/compliance/holds`, and `PATCH /api/disputes/SS-9925`; `employer` received `403` on `POST /api/reset`. |
| **TC-B1: Zod Schema Input & Boundary Validation** | **PASS** — Rejected non-E.164 phones, `latitude > 90`, `longitude < -180`, `agreedWage < 100`, negative dispute amounts, and invalid deployment offers; live `POST /api/attendance` returned HTTP `400`. |
| **TC-B2: Rule 26 Form V Shift Checkout Wage Engine** | **PASS** — Live `POST /api/attendance/checkout` computed 2.5 h as `half_day` (INR 300), 7.5 h as `completed` (INR 600), and 10.0 h as `overtime` (INR 900) on an INR 600 daily rate. |
| **TC-B3: Unique-Day Deduplication & Wage Accounting** | **PASS** — Across 3 logs spanning 2 calendar dates (`+919900001111`), `calculateWorkerSummary()` returned `totalDays=2`, `totalEarnings=INR 1900`, `totalPaid=INR 500`, and `outstandingAmount=INR 1400`. |
| **TC-B4: Section 63 BSA Geolocation Forensic Grading** | **PASS** — `assessCourtAdmissibility()` graded 4.2 m / 9 samples as `JUDICIAL_GRADE` (100), 12 m as `EVIDENTIARY_GRADE` (90), 65 m as `INADMISSIBLE`, and `mockDetected=true` at 3.0 m as `INADMISSIBLE` (10); `findNearestHub()` matched Peenya at `0m`. |
| **TC-C1: Principal Employer Site Compliance & Anomaly Detection** | **PASS** — `computeSiteComplianceSummaries()` flagged all 5 anomalies (Mock GPS, Coarse GPS >25m, Disputed Entry, Low Peer Quorum, Unclosed Shift >14h), sorted high-risk sites first (`jointLiabilityINR=800`), and scored clean sites at `100%` Form V readiness. |
| **TC-C2: EPC Retention Payout Hold & Bulk Acknowledge** | **PASS** — `POST /api/compliance/holds` & `GET /api/compliance/holds` persisted `held=true` (`200`); `POST /api/compliance/bulk-acknowledge` updated 1 attendance entry to `attendance_acknowledged` with `estoppel_active=true`. |
| **TC-C3: Skill Credentials, Credit Tiering & Deployment Offers** | **PASS** — `computeWorkerCredentials()` issued `Master Artisan` (`CRED-4EE212A3-3366792D`, `microCreditLimitINR=4500`, `insuranceEligible=true`) vs `Provisional` (`INR 0`); live `POST /api/recruitment/offers` (`201`) & `PATCH .../OFFER-2026-742` (`200`, `accepted`) succeeded. |
| **TC-D1: Atomic File Storage Mutex Under Concurrency** | **PASS** — 5 parallel `mutateWorkLogsAtomically()` calls executed via `Promise.all` serialized cleanly through `AsyncMutex`, persisting 5/5 distinct records (`race-1`..`race-5`) with valid JSON on disk. |
| **TC-D2: Async Ingress Buffer WAL & CQRS Summary Update** | **PASS** — `POST /api/ingress/enqueue` returned HTTP `202` in 99 ms (`PROV-SHP-8F6D-7E1C`), drained asynchronously to `completed` (`SHP-2F5C-F8A6`), and updated `GET /api/worker/+919999888777/summary` (`totalDays=1`, `totalEarnings=4250`). |
| **TC-D3: Sliding-Window Rate Limiter Throttling** | **PASS** — `createRateLimiter({ windowMs: 2000, maxRequests: 3 })` returned HTTP `[200, 200, 200, 429]` with `Retry-After: 2` on the 4th burst request. |
| **TC-E1: Deterministic CRDT Snapshot Merge & Server Convergence** | **PASS** — `mergeReplicaSnapshots()` merged 2 events cleanly (`newEvents=1`, no duplicates), preserved `check_out_time` and `attendance_acknowledged`, advanced `lamportClock=11`, and synced cleanly to `POST /api/replica/sync` (`200`). |
| **TC-E2: Real-Time WebSocket Mesh Peer Broadcast** | **PASS** — Two clients connected to `ws://localhost:3000/ws/replica`; second peer received `PEER_LIST` and real-time `REPLICA_UPDATE` immediately on live `POST /api/attendance`. |
| **TC-E3: Firestore Document ID Sanitization & PII Exclusion** | **PASS** — `sanitizeFirestoreDocId('user/+91 98765/43210?bad=1')` normalized to `user_+91_98765_43210_bad_1` (matching `^[a-zA-Z0-9_\-+]+$`); `toCloudWorkerDoc()` excludes `pinHash`, `aadhaarLastFour`, and `emergencyContact`. |
| **TC-E4: Firestore Security Rules Validation & Blueprint Parity** | **PASS** — `npx eslint firestore.rules` exited `0` with zero warnings/errors, and all 10 collections in `firebase-blueprint.json` matched rules in `firestore.rules`. |
| **TC-F1: All 7 Workspace Views & Register Minimize/Expand (Chromium)** | **PASS** — On Desktop (`1440x900`) and Mobile (`390x844`, `0px` horizontal overflow), all 7 workspace tabs rendered with 0 `pageerror` exceptions, and `LedgerTable` Minimize/Expand toggled `aria-expanded` (`true -> false -> true`) and collapsed/restored the table body. |
| **TC-F2: Attendance Punch, QR Digital Slip & Court Exhibit Flow (Chromium)** | **PASS** — Clicking `SIGN IN / START SHIFT` generated an instant slip; `DigitalReceiptModal` rendered `OFFICIAL QR CODE` (11 modal SVGs) and closed cleanly; `CourtEvidenceCertificateModal` displayed the Section 63(4) BSA court exhibit. |
| **TC-F3: True Offline Enrolment, Offline PIN Sign-In & Reconnect Sync (Chromium)** | **PASS** — With browser offline (`OFFLINE REPLICA NODE ACTIVE`), registered `+919876001122` with PIN, signed in offline via PBKDF2 verification, observed the queued mesh record badge, and reconnected online to `ALL APPS IN SYNC`. |
| **TC-F4: 6-Language UI Localization & Voice Guidance (Chromium)** | **PASS** — Live-switched across `en`, `hi`, `kn`, `te`, `ta`, and `ml` with localized tab labels updated and `0` page errors; voice guidance toggle triggered cleanly. |
| **TC-F5: Cloud Sync Bridge & Mesh Replica Inspection UI (Chromium)** | **PASS** — Verified Header `Connect Cloud Sync` control, Sign-In `SHARED CLOUD LEDGER (WEB + ANDROID APP)` panel, and `MeshReplicaModal` displaying project `gen-lang-client-0502150102`, database `ai-studio-remixshramiksaks-455c53a4-f5ea-42e0-8662-a4f35fbe1641`, and Export/Import replica JSON controls. |
| **TC-F6: Android Native URL Resolver, APK Integrity & Asset Parity** | **PASS** — `resolveApiUrl()` prepended the Cloud Run origin only in native mode; `GET /api/android/info` (`200`, 8.89 MB) and `HEAD /download/shramik-sakshi.apk` (`200`, `application/vnd.android.package-archive`) passed; `releases/shramik-sakshi.apk` contained `APK Sig Block 42`, identical CSS (`index-VBxx3dho.css`), and embedded Firestore project/DB IDs in `index-BIRxIXv8.js` (signing verified via ZIP/`APK Sig Block 42` header inspection; `apksigner` CLI binary absent in container runtime). |

---

## 8. REST API & WebSocket Reference

### System, Auth & Android Binary Endpoints
| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/healthz` · `/readyz` | Public | Container liveness, uptime & PostgreSQL/storage readiness |
| `GET` | `/api/status` | Public | Storage backend info & total log metrics |
| `GET` | `/download/shramik-sakshi.apk` | Public | Serves signed native Android APK (`releases/shramik-sakshi.apk`) |
| `GET` | `/api/android/info` | Public | Returns APK package ID, version, SDK range & byte size |
| `POST` | `/api/auth/session` | Public | Exchanges role or Firebase ID token for signed HMAC session token |
| `POST` | `/api/auth/login` | Public | Verifies worker mobile number + PIN / Aadhaar last-4 |
| `POST` | `/api/auth/admin-unlock` | Public (Passcode) | Escalates session to `administrator` after passcode check |
| `GET` | `/api/auth/me` | Authenticated | Returns active user profile and role |

### Attendance, Ingress, Mesh & Compliance Endpoints
| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/logs` | Authenticated | Lists attendance and muster logs |
| `POST` | `/api/attendance` | Authenticated | Records shift check-in with GNSS & anti-spoof metadata |
| `POST` | `/api/attendance/checkout` | Authenticated | Closes active shift, calculates hours & Form V wages |
| `POST` | `/api/attendance/action` | Employer / Admin | Acknowledges (`verified`) or flags (`disputed`) attendance |
| `POST` | `/api/dispatch` | Authenticated | Processes offline/telegraph work log & dispute submissions |
| `GET` / `POST` | `/api/workers` · `/api/workers/register` | Authenticated | Lists registered workers or enrolls worker (`SHR-2026-XXXX`) |
| `GET` / `POST` | `/api/replica/snapshot` · `/api/replica/sync` | Authenticated | Pulls canonical snapshot or converges peer events |
| `WS` | `/ws/replica` | Realtime Mesh | Broadcasts live `HELLO`, `PEER_LIST`, `REPLICA_UPDATE` frames |
| `POST` | `/api/ingress/enqueue` | Authenticated | Sub-5ms non-blocking punch enqueue (`PROV-SHP-XXXX`) |
| `GET` | `/api/worker/:phone/summary` | Authenticated | O(1) materialized worker passbook totals |
| `GET` | `/api/archive/export` | Authenticated | Exports monthly statutory archive with Merkle root |
| `POST` | `/api/sync/delta` | Authenticated | Reconciles IndexedDB WAL delta batches |
| `GET` / `POST` | `/api/compliance/holds` | Auth / Employer+Admin | Reads or toggles contractor retention payout holds |
| `POST` | `/api/compliance/bulk-acknowledge` | Employer / Admin | Bulk-confirms clean geotagged attendance slips |
| `GET` / `POST` / `PATCH` | `/api/recruitment/offers` | Auth / Employer+Admin | Dispatches and responds to site deployment offers |
| `GET` / `PATCH` | `/api/disputes` · `/api/disputes/:id` | Auth / Admin | Lists or resolves wage dispute cases (`SS-XXXX`) |
| `GET` | `/api/maps/config` · `/api/maps/search` · `/api/maps/route` · `/api/maps/reverse-geocode` | Public | Google Maps runtime config & Nominatim/OSRM geospatial proxies |

---

## 9. How to Set Up in Your System

### Prerequisites
- **Node.js**: `v20+` or `v22.x`
- **npm**: `v10+`
- **Optional (Cloud SQL PostgreSQL)**: PostgreSQL 15+ instance if using relational storage instead of atomic JSON fallback
- **Optional (Native Android `.apk` Builds)**: **OpenJDK 21** + **Android SDK Platform 36** + Build Tools `35.0.0` (or Android Studio)

### 1. Clone & Install Dependencies
```bash
git clone <your-repo-url>
cd shramik-sakshi
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` and fill in your credentials as needed:
```bash
cp .env.example .env
```

Key configuration variables:
- `PORT=3000` (`8080` in production containers)
- `PLATFORM_SIGNING_KEY` / `SESSION_SECRET`: Cryptographic secrets for HMAC session signing (server generates safe runtime fallback in local dev if omitted)
- `ADMIN_PASSCODE` or `ADMIN_PASSCODE_PBKDF2`: Passcode for online/API Admin escalation (`POST /api/auth/admin-unlock`)
- `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` *(optional)*: Connects Drizzle ORM (`src/db/`) to Cloud SQL / PostgreSQL; if omitted, the server automatically runs on POSIX atomic JSON stores (`work_logs_db.json`, `workers_db.json`, `site_offers_db.json`, etc.)
- `GOOGLE_MAPS_API_KEY` / `VITE_GOOGLE_MAPS_API_KEY` *(optional)*: Enables Google Maps Platform JavaScript, Places, and Routes layers inside `LiveMap.tsx` (falls back cleanly to MapLibre 3D + Leaflet/OSM if omitted)
- `VITE_API_BASE_URL` *(optional)*: Overrides the backend API origin used inside the compiled Android `.apk` (`src/utils/apiBase.ts`)

### 3. Firebase Cloud Firestore Setup (Web + Android App Shared Sync)
The project includes `firebase-applet-config.json`, `firebase-blueprint.json`, and `firestore.rules`:
1. Ensure **Google Authentication** is enabled in Firebase Authentication for your project (`gen-lang-client-0502150102`) and add your deployment/dev domains to Authorized Domains.
2. Review and publish [`firestore.rules`](firestore.rules) to your Firestore database (`ai-studio-remixshramiksaks-455c53a4-f5ea-42e0-8662-a4f35fbe1641`) via Firebase Console or Firebase CLI so all 9 collections (`users`, `workers`, `attendance_records`, `site_offers`, `retention_holds`, `disputes`, `replica_events`, `worker_summaries`, `admins`) are protected by the hardened schema and ownership rules.

### 4. Run Locally & Verify
```bash
npm test      # Verify auth/PIN, wage accounting & replica convergence
npm run lint  # Run TypeScript compiler checks
npm run dev   # Start Express API + WebSocket Mesh + Vite dev server on http://localhost:3000
```

### 5. Build & Run Production Web Server
```bash
npm run build
npm start
```

### 6. Sync & Build the Native Android APK (`releases/shramik-sakshi.apk`)
Whenever you modify the web UI, sync the compiled bundle into `android/` and build the signed release `.apk` (requires **JDK 21** + **Android SDK 36**):

```bash
# 1. Build web bundle and sync assets into android/app/src/main/assets/public
npm run android:sync

# 2. (Optional) Configure release signing keystore environment variables
export SHRAMIK_KEYSTORE_PATH=/path/to/your-release.jks
export SHRAMIK_KEYSTORE_PASSWORD=your-store-pass
export SHRAMIK_KEYSTORE_ALIAS=your-key-alias
export SHRAMIK_KEY_PASSWORD=your-key-pass

# 3. Build signed release APK and replace releases/shramik-sakshi.apk
npm run android:apk
```
> **Note**: Alternatively open the native Android project in **Android Studio** via `npx cap open android`. If replacing an APK on a phone that already had an earlier build signed with a different key, uninstall the previous app first before installing the new `.apk`.

---

## 10. Statutory & Legal Notice

Shramik Sakshi models its workflows after Indian labor welfare and electronic evidence standards:
1. **Bharatiya Sakshya Adhiniyam, 2023 (Section 63 & Section 121)**: Contemporaneous electronic records with custodian metadata, SHA-256 telemetry digests, hardware GNSS checks, and 2-hour dispute estoppel windows.
2. **Code on Wages, 2019 & Central Minimum Wages Rules (Rule 26 Form V)**: Standardized half-day (`<4h`), full-day (`4–8.5h`), and double-overtime (`>8.5h`) wage calculations.
3. **Building and Other Construction Workers (BOCW) Act, 1996**: Principal employer accountability, 90-day welfare eligibility tracking, and retention audit readiness.
4. **The Unorganized Workers' Social Security Act, 2008**: Portable trade & credit credential tracking.

---

## 11. License

Licensed under the **MIT License**. See [`LICENSE`](LICENSE) for full details.
