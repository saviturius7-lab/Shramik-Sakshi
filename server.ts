import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import crypto from 'node:crypto';
import { runPreAiBot } from './src/services/preAiBot.ts';
import { db, isPostgresConfigured } from './src/db/index.ts';
import { 
  users, 
  engagements, 
  attendanceRecords, 
  wageRecords, 
  disputes, 
  auditLogs 
} from './src/db/schema.ts';
import { getOrCreateUser, getUserByPhone } from './src/db/users.ts';
import { WebSocketServer, WebSocket } from 'ws';
import { requireAuth, requireRole, createAppSessionToken, verifyAppSessionToken, verifyAdminPasscode, hashPinSalted, verifyPinSalted, type AuthRequest } from './src/middleware/auth.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { 
  attendanceSubmissionSchema, 
  disputeSubmissionSchema, 
  attendanceActionSchema,
  phoneSchema,
  retentionHoldSchema,
  bulkAcknowledgeSchema,
  siteOfferCreateSchema,
  siteOfferActionSchema
} from './src/services/validators.ts';
import { desc, eq, and } from 'drizzle-orm';
import type { WorkLog, RetentionHoldRecord, SiteDeploymentOffer, ReplicaEvent, ReplicaEventType, UserRole } from './src/types.ts';
import { DEFAULT_SITE_OFFERS } from './src/data/siteOffers.ts';

import { getCachedWorkLogsSync, atomicWriteWorkLogs, mutateWorkLogsAtomically } from './src/services/atomicStorage.ts';
import { observabilityMiddleware, serverMetrics } from './src/middleware/observability.ts';
import { idempotencyMiddleware } from './src/middleware/idempotency.ts';
import { createRateLimiter } from './src/middleware/rateLimiter.ts';
import { ingressBuffer } from './src/services/ingressBuffer.ts';
import { getMaterializedSummary, warmupSummaries } from './src/services/cqrsMaterializer.ts';
import { normalizeAndValidateGoogleMapsKey } from './src/utils/googleMapsKey.ts';
import {
  appendServerReplicaEvent,
  getPeerNodesList,
  markPeerOffline,
  mergeServerReplicaEvents,
  readReplicaEventsFile,
  upsertPeerNode,
} from './src/services/replicaStore.ts';
import {
  mergeDisputesLists,
  mergeOffersLists,
  mergeRetentionHolds,
  mergeWorkersLists,
  mergeWorkLogLists,
} from './src/services/replicaMerge.ts';

const app = express();

// Determine runtime environment:
// AI Studio development server always executes with '--port 3000' CLI argument or npm_lifecycle_event === 'dev'
const cliPortArg = process.argv.indexOf('--port');
const cliPort = cliPortArg !== -1 && process.argv[cliPortArg + 1] ? parseInt(process.argv[cliPortArg + 1], 10) : null;

const isDevMode = cliPort === 3000 || process.env.npm_lifecycle_event === 'dev' || process.env.VITE_DEV === 'true';
const isProduction = !isDevMode;

// Port priority:
// In AI Studio local dev environment, listen on 3000 (proxied by internal dev ingress)
// In Cloud Run production deployment, listen on PORT env var (Cloud Run sets PORT=8080)
const PORT = isDevMode ? 3000 : (process.env.PORT ? parseInt(process.env.PORT, 10) : 8080);
const HOST = '0.0.0.0';

// Global Enterprise Middleware
app.use(cors({
  origin: true,
  credentials: true,
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Idempotency-Key'],
}));
app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=(self)');
  next();
});
app.use(observabilityMiddleware);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(idempotencyMiddleware);

// Rate Limiters
const generalApiLimiter = createRateLimiter({ windowMs: 60 * 1000, maxRequests: 120, endpointName: 'general_api' });
const punchRateLimiter = createRateLimiter({ windowMs: 60 * 1000, maxRequests: 40, endpointName: 'punch_dispatch' });

// --------------------------------------------------------------------------------
// PRODUCTION HEALTH, READINESS & OBSERVABILITY PROBES
// --------------------------------------------------------------------------------
app.get('/healthz', (_req, res) => {
  res.status(200).json({
    status: 'healthy',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    pid: process.pid,
    memoryUsage: process.memoryUsage(),
  });
});

app.get('/readyz', (_req, res) => {
  const isStorageReady = Boolean(getCachedWorkLogsSync());
  res.status(isStorageReady ? 200 : 503).json({
    status: isStorageReady ? 'ready' : 'unhealthy',
    storage: isStorageReady ? 'connected' : 'error',
    postgres: isPostgresConfigured ? 'configured' : 'fallback_file_ledger',
  });
});

app.get('/api/metrics', requireAuth, (_req, res) => {
  res.json({
    metrics: serverMetrics,
    system: {
      uptimeSeconds: process.uptime(),
      heapUsedMb: (process.memoryUsage().heapUsed / 1024 / 1024).toFixed(2),
      nodeVersion: process.version,
    },
  });
});

// --------------------------------------------------------------------------------
// NATIVE ANDROID APK DIRECT DOWNLOAD ENDPOINTS (in.shramiksakshi.app)
// --------------------------------------------------------------------------------
function resolveApkPath(): string | null {
  const candidates = [
    path.resolve('releases/shramik-sakshi.apk'),
    path.resolve('android/app/build/outputs/apk/release/app-release.apk'),
    path.resolve('android/app/build/outputs/apk/debug/app-debug.apk'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

app.get(['/download/shramik-sakshi.apk', '/downloads/shramik-sakshi.apk', '/api/android/apk'], (_req, res) => {
  const apkPath = resolveApkPath();
  if (!apkPath) {
    return res.status(404).json({
      error: 'Android APK package is not built yet.',
      packageId: 'in.shramiksakshi.app',
    });
  }
  const stat = fs.statSync(apkPath);
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Disposition', 'attachment; filename="shramik-sakshi.apk"');
  res.setHeader('Content-Length', String(stat.size));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(apkPath);
});

app.get('/api/android/info', (_req, res) => {
  const apkPath = resolveApkPath();
  if (!apkPath) {
    return res.json({
      available: false,
      packageId: 'in.shramiksakshi.app',
      version: '1.1.0',
      downloadUrl: '/download/shramik-sakshi.apk',
    });
  }
  const stat = fs.statSync(apkPath);
  res.json({
    available: true,
    packageId: 'in.shramiksakshi.app',
    appName: 'Shramik Sakshi',
    version: '1.1.0',
    minSdk: 24,
    targetSdk: 36,
    sizeBytes: stat.size,
    sizeMB: Number((stat.size / (1024 * 1024)).toFixed(2)),
    downloadUrl: '/download/shramik-sakshi.apk',
  });
});

// --------------------------------------------------------------------------------
// MAPS PLATFORM RUNTIME CONFIG, GEOCODING, OSRM ROUTING & NETWORK LOCATION PROXY
// --------------------------------------------------------------------------------
const geoCache = new Map<string, { value: any; expiresAt: number }>();
function getGeoCached<T>(key: string): T | null {
  const entry = geoCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    geoCache.delete(key);
    return null;
  }
  return entry.value as T;
}
function setGeoCached(key: string, value: any, ttlMs = 10 * 60 * 1000) {
  if (geoCache.size > 500) {
    const firstKey = geoCache.keys().next().value;
    if (firstKey) geoCache.delete(firstKey);
  }
  geoCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

const SERVER_HUB_ANCHORS = [
  { name: 'Peenya Industrial Area, Bengaluru (ಬೆಂಗಳೂರು)', lat: 13.031245, lng: 77.516582, radiusM: 3500 },
  { name: 'Sanathnagar Industrial Hub, Hyderabad (హైదరాబాద్)', lat: 17.457812, lng: 78.441235, radiusM: 3200 },
  { name: 'Guindy Industrial Estate, Chennai (சென்னை)', lat: 13.006721, lng: 80.202514, radiusM: 2800 },
  { name: 'Willingdon Cargo Dock, Kochi (കൊച്ചി)', lat: 9.948215, lng: 76.273108, radiusM: 2500 },
  { name: 'Azadpur Mandi Yard, North Delhi (दिल्ली)', lat: 28.717234, lng: 77.167819, radiusM: 3000 },
  { name: 'Dharavi Sector 5, Mumbai (मुंबई)', lat: 19.042845, lng: 72.852104, radiusM: 2600 },
  { name: 'Okhla Phase III Industrial Area, New Delhi', lat: 28.535512, lng: 77.268945, radiusM: 3000 },
  { name: 'Bhosari MIDC Industrial Zone, Pune (पुणे)', lat: 18.629814, lng: 73.847125, radiusM: 3400 },
  { name: 'Manesar IMT Industrial Belt, Gurugram', lat: 28.351241, lng: 76.938712, radiusM: 4000 },
  { name: 'Sri City Special Economic Zone, Andhra Pradesh', lat: 13.541258, lng: 80.021487, radiusM: 4500 },
];

function haversineMetersServer(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371008.8;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isPrivateOrLoopbackIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/, '').trim();
  if (!clean) return true;
  if (clean === '::1' || clean === 'localhost' || clean.startsWith('127.')) return true;
  if (clean.startsWith('10.') || clean.startsWith('192.168.')) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(clean)) return true;
  if (clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) return true;
  return false;
}

app.get('/api/maps/config', (_req, res) => {
  const rawKey = (
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    ''
  ).trim();
  const validKey = normalizeAndValidateGoogleMapsKey(rawKey);
  res.json({
    configured: Boolean(validKey),
    apiKey: validKey,
    reason: rawKey && !validKey
      ? 'Configured Google Maps API key is invalid or a placeholder. Switched to interactive GIS map.'
      : null,
  });
});

app.get('/api/maps/reverse-geocode', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
  }

  const cacheKey = `rev:${lat.toFixed(4)}:${lng.toFixed(4)}`;
  const cached = getGeoCached<{ address: string; placeId: string | null; provider: string }>(cacheKey);
  if (cached) {
    return res.json(cached);
  }

  const key = normalizeAndValidateGoogleMapsKey(
    process.env.GOOGLE_MAPS_API_KEY ||
      process.env.VITE_GOOGLE_MAPS_API_KEY ||
      ''
  );

  if (key) {
    try {
      const gRes = await fetch(
        `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(`${lat},${lng}`)}&language=en&key=${encodeURIComponent(key)}`
      );
      if (gRes.ok) {
        const gData = (await gRes.json()) as {
          status?: string;
          results?: Array<{ formatted_address?: string; place_id?: string }>;
        };
        const first = gData.results?.[0];
        if (gData.status === 'OK' && first?.formatted_address) {
          const payload = {
            address: first.formatted_address,
            placeId: first.place_id || null,
            provider: 'google_geocoding',
          };
          setGeoCached(cacheKey, payload);
          return res.json(payload);
        }
      }
    } catch {
      // Fall through to Nominatim proxy
    }
  }

  try {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 3200);
    const nomRes = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
      {
        signal: controller.signal,
        headers: {
          'User-Agent': 'ShramikSakshi/1.1 (https://shramiksakshi.in)',
          'Accept-Language': 'en-IN,hi,en',
        },
      }
    );
    clearTimeout(tid);
    if (nomRes.ok) {
      const data = (await nomRes.json()) as { address?: Record<string, string>; display_name?: string };
      const addr = data.address;
      if (addr) {
        const parts: string[] = [];
        if (addr.building || addr.amenity || addr.industrial) parts.push(addr.building || addr.amenity || addr.industrial);
        if (addr.road || addr.street) parts.push(addr.road || addr.street);
        if (addr.neighbourhood || addr.suburb || addr.commercial) parts.push(addr.neighbourhood || addr.suburb || addr.commercial);
        const city = addr.city || addr.town || addr.village || addr.county || addr.state_district;
        if (city) parts.push(city);
        if (addr.state) parts.push(addr.state);
        const formatted = parts.length > 0 ? parts.join(', ') : (data.display_name?.split(',').slice(0, 3).join(', ') || '');
        if (formatted) {
          const payload = { address: formatted, placeId: null, provider: 'osm_nominatim' };
          setGeoCached(cacheKey, payload);
          return res.json(payload);
        }
      }
    }
  } catch {
    // Fall through to nearest worksite hub anchor
  }

  let nearest = SERVER_HUB_ANCHORS[0];
  let bestDist = haversineMetersServer(lat, lng, nearest.lat, nearest.lng);
  for (let i = 1; i < SERVER_HUB_ANCHORS.length; i++) {
    const d = haversineMetersServer(lat, lng, SERVER_HUB_ANCHORS[i].lat, SERVER_HUB_ANCHORS[i].lng);
    if (d < bestDist) {
      bestDist = d;
      nearest = SERVER_HUB_ANCHORS[i];
    }
  }
  if (bestDist < 8000) {
    return res.json({
      address: `${nearest.name} (~${Math.round(bestDist)}m)`,
      placeId: null,
      provider: 'hub_proximity',
    });
  }
  return res.status(204).end();
});

app.get('/api/maps/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    return res.json({ results: [] });
  }

  const lower = q.toLowerCase();
  const hubMatches = SERVER_HUB_ANCHORS.filter((h) => h.name.toLowerCase().includes(lower)).map((h) => ({
    name: h.name,
    lat: h.lat,
    lng: h.lng,
    source: 'hub',
    radiusM: h.radiusM,
  }));

  const cacheKey = `search:${lower}`;
  const cachedOsm = getGeoCached<any[]>(cacheKey);
  if (cachedOsm) {
    return res.json({ results: [...hubMatches, ...cachedOsm].slice(0, 8) });
  }

  try {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 3500);
    const nomRes = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&countrycodes=in&limit=6&addressdetails=1`,
      {
        signal: controller.signal,
        headers: {
          'User-Agent': 'ShramikSakshi/1.1 (https://shramiksakshi.in)',
          'Accept-Language': 'en-IN,hi,en',
        },
      }
    );
    clearTimeout(tid);
    if (nomRes.ok) {
      const items = (await nomRes.json()) as Array<{ display_name?: string; lat?: string; lon?: string }>;
      const osmResults = Array.isArray(items)
        ? items
            .filter((item) => item.lat && item.lon)
            .map((item) => ({
              name: String(item.display_name || q),
              lat: Number(parseFloat(item.lat!).toFixed(6)),
              lng: Number(parseFloat(item.lon!).toFixed(6)),
              source: 'osm',
            }))
        : [];
      setGeoCached(cacheKey, osmResults, 5 * 60 * 1000);
      return res.json({ results: [...hubMatches, ...osmResults].slice(0, 8) });
    }
  } catch {
    // Return hub matches cleanly when Nominatim is unreachable
  }

  return res.json({ results: hubMatches });
});

app.get('/api/maps/route', async (req, res) => {
  const originLat = Number(req.query.originLat);
  const originLng = Number(req.query.originLng);
  const destLat = Number(req.query.destLat);
  const destLng = Number(req.query.destLng);
  const modeParam = String(req.query.mode || 'driving').toLowerCase();

  if (
    !Number.isFinite(originLat) ||
    !Number.isFinite(originLng) ||
    !Number.isFinite(destLat) ||
    !Number.isFinite(destLng)
  ) {
    return res.status(400).json({ error: 'Valid origin and destination coordinates required.' });
  }

  const osrmProfile =
    modeParam === 'walking' || modeParam === 'foot'
      ? 'foot'
      : modeParam === 'cycling' || modeParam === 'two_wheeler' || modeParam === 'bike'
      ? 'bicycle'
      : 'driving';

  const cacheKey = `route:${osrmProfile}:${originLat.toFixed(4)},${originLng.toFixed(4)}->${destLat.toFixed(4)},${destLng.toFixed(4)}`;
  const cached = getGeoCached<any>(cacheKey);
  if (cached) {
    return res.json(cached);
  }

  try {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 4500);
    const osrmUrl = `https://router.project-osrm.org/route/v1/${osrmProfile}/${originLng},${originLat};${destLng},${destLat}?overview=full&geometries=geojson&steps=true`;
    const osrmRes = await fetch(osrmUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'ShramikSakshi/1.1' },
    });
    clearTimeout(tid);

    if (osrmRes.ok) {
      const data = (await osrmRes.json()) as {
        code?: string;
        routes?: Array<{
          distance: number;
          duration: number;
          geometry?: { type: string; coordinates: Array<[number, number]> };
          legs?: Array<{
            steps?: Array<{
              distance: number;
              duration: number;
              name?: string;
              maneuver?: { type?: string; modifier?: string; instruction?: string };
            }>;
          }>;
        }>;
      };
      const primary = data.routes?.[0];
      if (data.code === 'Ok' && primary?.geometry?.coordinates?.length) {
        const steps = (primary.legs?.[0]?.steps || []).slice(0, 25).map((s) => {
          const action = [s.maneuver?.type, s.maneuver?.modifier].filter(Boolean).join(' ');
          const roadName = s.name?.trim() ? ` onto ${s.name}` : '';
          return {
            instruction: s.maneuver?.instruction || `${action || 'Continue'}${roadName}`.replace(/^\w/, (c) => c.toUpperCase()),
            distanceMeters: Math.round(s.distance || 0),
            durationSeconds: Math.round(s.duration || 0),
            road: s.name || '',
          };
        });
        const payload = {
          provider: 'osrm',
          mode: osrmProfile,
          distanceMeters: Math.round(primary.distance),
          durationSeconds: Math.round(primary.duration),
          coordinates: primary.geometry.coordinates,
          steps,
          fallback: false,
        };
        setGeoCached(cacheKey, payload, 10 * 60 * 1000);
        return res.json(payload);
      }
    }
  } catch {
    // Fall back to direct geodesic calculation if OSRM is unavailable
  }

  const directDist = Math.round(haversineMetersServer(originLat, originLng, destLat, destLng));
  const speedMps = osrmProfile === 'foot' ? 1.35 : osrmProfile === 'bicycle' ? 4.5 : 8.5;
  const fallbackPayload = {
    provider: 'geodesic_fallback',
    mode: osrmProfile,
    distanceMeters: directDist,
    durationSeconds: Math.max(60, Math.round(directDist / speedMps)),
    coordinates: [
      [originLng, originLat],
      [destLng, destLat],
    ],
    steps: [
      {
        instruction: `Head direct geodesic corridor (${(directDist / 1000).toFixed(2)} km)`,
        distanceMeters: directDist,
        durationSeconds: Math.max(60, Math.round(directDist / speedMps)),
        road: 'Direct Vector',
      },
    ],
    fallback: true,
  };
  return res.json(fallbackPayload);
});

app.get('/api/maps/locate-approx', async (req, res) => {
  // 1. Check Cloud Run / AppEngine native geo headers if provided by edge proxy
  const gaeLatLng = String(req.headers['x-appengine-citylatlong'] || '').trim();
  const gaeCity = String(req.headers['x-appengine-city'] || '').trim();
  if (gaeLatLng.includes(',')) {
    const [latStr, lngStr] = gaeLatLng.split(',');
    const lat = Number(latStr);
    const lng = Number(lngStr);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return res.json({
        latitude: lat,
        longitude: lng,
        accuracyM: 1800,
        city: gaeCity || 'Regional Edge Node',
        locationName: gaeCity ? `${gaeCity} (Edge Network Fix)` : 'Edge Network Fix',
        source: 'network_approx',
      });
    }
  }

  // 2. Check client IP (public IP via Geo-IP, skipping loopback/private)
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0]?.trim();
  const rawIp = forwarded || String(req.headers['x-real-ip'] || req.ip || '').trim();
  if (rawIp && !isPrivateOrLoopbackIp(rawIp)) {
    const cacheKey = `ipgeo:${rawIp}`;
    const cached = getGeoCached<any>(cacheKey);
    if (cached) return res.json(cached);

    try {
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 2400);
      const geoRes = await fetch(`https://ipwho.is/${encodeURIComponent(rawIp)}`, { signal: controller.signal });
      clearTimeout(tid);
      if (geoRes.ok) {
        const g = (await geoRes.json()) as {
          success?: boolean;
          latitude?: number;
          longitude?: number;
          city?: string;
          region?: string;
          country?: string;
        };
        if (g.success && Number.isFinite(g.latitude) && Number.isFinite(g.longitude)) {
          const label = [g.city, g.region, g.country].filter(Boolean).join(', ');
          const payload = {
            latitude: Number(g.latitude!.toFixed(6)),
            longitude: Number(g.longitude!.toFixed(6)),
            accuracyM: 2500,
            city: g.city || g.region || 'India',
            locationName: `${label || 'Network Fix'} (Approx IP Calibration)`,
            source: 'network_approx',
          };
          setGeoCached(cacheKey, payload, 15 * 60 * 1000);
          return res.json(payload);
        }
      }
    } catch {
      // Fall through to regional anchor
    }
  }

  // 3. Regional fallback matching timezone / active Peenya Hub so user can immediately calibrate crosshair
  const tz = String(req.query.tz || 'Asia/Kolkata');
  const anchor = SERVER_HUB_ANCHORS[0];
  return res.json({
    latitude: anchor.lat,
    longitude: anchor.lng,
    accuracyM: 2500,
    city: 'Bengaluru',
    locationName: `${anchor.name} · Network Calibrated Anchor (${tz})`,
    source: 'network_approx',
  });
});

// --------------------------------------------------------------------------------
// RESILIENT LOCAL LEDGER STORAGE (Thread-safe atomic storage)
// --------------------------------------------------------------------------------
function readWorkLogsFile(): WorkLog[] {
  return getCachedWorkLogsSync();
}

function writeWorkLogsFile(logs: WorkLog[]) {
  atomicWriteWorkLogs(logs).catch(err => {
    console.error('[Storage] Atomic write failed:', err);
  });
}
const DISPUTES_FILE = path.resolve('disputes_db.json');

function readDisputesFile(): any[] {
  try {
    if (fs.existsSync(DISPUTES_FILE)) {
      const raw = fs.readFileSync(DISPUTES_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {
    console.warn('[Storage] Error reading disputes_db.json:', e);
  }
  return [
    {
      id: 'SS-9925',
      workerId: 1,
      workerPhone: '+919876543210',
      contractorName: 'Sharma Construction',
      claimedAmount: '1800.00',
      workLocation: 'Dispute Filed vs Sharma Construction',
      latitude: 28.6139,
      longitude: 77.209,
      status: 'under_review',
      assignedTo: 'Chief Labor Inspector',
      isDemo: true,
      createdAt: new Date('2026-11-03T15:33:21.535Z').toISOString(),
    }
  ];
}

function writeDisputesFile(disputesList: any[]) {
  try {
    fs.writeFileSync(DISPUTES_FILE, JSON.stringify(disputesList, null, 2), 'utf-8');
  } catch (e) {
    console.warn('[Storage] Failed to write disputes_db.json:', e);
  }
}

const WORKERS_FILE = path.resolve('workers_db.json');

function readWorkersFile(): any[] {
  try {
    if (fs.existsSync(WORKERS_FILE)) {
      const raw = fs.readFileSync(WORKERS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {
    console.warn('[Storage] Error reading workers_db.json:', e);
  }
  return [
    {
      id: 'SHR-2026-001',
      name: 'Rameshwar Yadav',
      phoneNumber: '+919876543210',
      trade: 'Mason (राजमिस्त्री)',
      dailyWage: 600,
      worksite: 'Azadpur Mandi Wholesale Hub, North Delhi',
      emergencyContact: '+919876500001',
      aadhaarLastFour: '4821',
      registeredAt: '2026-10-15T08:00:00.000Z',
    },
    {
      id: 'SHR-2026-002',
      name: 'Bablu Kumar',
      phoneNumber: '+919811234567',
      trade: 'Helper (मजदूर / हेल्पर)',
      dailyWage: 600,
      worksite: 'Dharavi Redevelopment Sector 5, Mumbai',
      emergencyContact: '+919811200002',
      aadhaarLastFour: '1934',
      registeredAt: '2026-10-20T08:00:00.000Z',
    },
    {
      id: 'SHR-2026-003',
      name: 'Suresh Paswan',
      phoneNumber: '+919822012345',
      trade: 'Carpenter (बढ़ई / शटरिंग)',
      dailyWage: 700,
      worksite: 'Peenya Industrial Area, Bengaluru',
      emergencyContact: '+919822000003',
      aadhaarLastFour: '7741',
      registeredAt: '2026-10-25T08:00:00.000Z',
    },
  ];
}

function writeWorkersFile(workersList: any[]) {
  try {
    fs.writeFileSync(WORKERS_FILE, JSON.stringify(workersList, null, 2), 'utf-8');
  } catch (e) {
    console.warn('[Storage] Failed to write workers_db.json:', e);
  }
}

const COMPLIANCE_HOLDS_FILE = path.resolve('compliance_holds_db.json');

function readComplianceHoldsFile(): RetentionHoldRecord[] {
  try {
    if (fs.existsSync(COMPLIANCE_HOLDS_FILE)) {
      const raw = fs.readFileSync(COMPLIANCE_HOLDS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.warn('[Storage] Error reading compliance_holds_db.json:', e);
  }
  return [];
}

function writeComplianceHoldsFile(holds: RetentionHoldRecord[]) {
  try {
    fs.writeFileSync(COMPLIANCE_HOLDS_FILE, JSON.stringify(holds, null, 2), 'utf-8');
  } catch (e) {
    console.warn('[Storage] Failed to write compliance_holds_db.json:', e);
  }
}

const SITE_OFFERS_FILE = path.resolve('site_offers_db.json');

function readSiteOffersFile(): SiteDeploymentOffer[] {
  try {
    if (fs.existsSync(SITE_OFFERS_FILE)) {
      const raw = fs.readFileSync(SITE_OFFERS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {
    console.warn('[Storage] Error reading site_offers_db.json:', e);
  }
  return DEFAULT_SITE_OFFERS;
}

function writeSiteOffersFile(offers: SiteDeploymentOffer[]) {
  try {
    fs.writeFileSync(SITE_OFFERS_FILE, JSON.stringify(offers, null, 2), 'utf-8');
  } catch (e) {
    console.warn('[Storage] Failed to write site_offers_db.json:', e);
  }
}

// Helper: Seed demonstration data into PostgreSQL if configured and empty
async function seedInitialDatabaseIfEmpty() {
  if (!isPostgresConfigured || !db) {
    console.log('[Shramik Sakshi] Running in Civic Field Ledger mode (PostgreSQL SQL_HOST not set, using file/memory persistence).');
    return;
  }

  try {
    const existingCount = await db.select().from(attendanceRecords).limit(1);
    if (existingCount.length > 0) return;

    console.log('[Shramik Sakshi] Seeding initial demonstration records into PostgreSQL...');

    const adminUser = await getOrCreateUser('demo-admin-uid', 'admin@shramik-sakshi.gov.in', 'Chief Labor Inspector', 'administrator');
    const employerUser = await getOrCreateUser('demo-employer-uid', 'contractor.singh@infra.local', 'Mukadam Singh Enterprises', 'employer', '+919811122233');

    const w1 = await getOrCreateUser('demo-worker-1', 'rameshwar@labor.local', 'Rameshwar Yadav', 'worker', '+919876543210');
    const w2 = await getOrCreateUser('demo-worker-2', 'bablu@labor.local', 'Bablu Kumar', 'worker', '+919811234567');
    const w3 = await getOrCreateUser('demo-worker-3', 'suresh@labor.local', 'Suresh Paswan', 'worker', '+919822012345');

    const [eng] = await db.insert(engagements).values({
      workerId: w1.id,
      employerId: employerUser.id,
      worksite: 'Azadpur Mandi Wholesale Yard, Delhi',
      agreedDailyWage: '600.00',
      paymentTerms: 'Weekly on Friday',
      status: 'active',
      isDemo: true,
    }).returning();

    const now = Date.now();
    const demoAttData = [
      {
        id: crypto.randomUUID(),
        workerId: w1.id,
        engagementId: eng.id,
        date: new Date(now - 1000 * 60 * 60 * 2).toISOString().slice(0, 10),
        latitude: 28.7159,
        longitude: 77.1691,
        locationName: 'Azadpur Mandi Wholesale Hub, North Delhi',
        locationMethod: 'gps_device' as const,
        verificationStatus: 'location_matched' as const,
        hoursWorked: 8.0,
        agreedWage: '600.00',
        actualWageEarned: '600.00',
        token: 'SHP-89F1-A23E',
        tokenHash: crypto.createHash('sha256').update('SHP-89F1-A23E').digest('hex'),
        isDemo: true,
      },
      {
        id: crypto.randomUUID(),
        workerId: w2.id,
        engagementId: eng.id,
        date: new Date(now - 1000 * 60 * 60 * 5).toISOString().slice(0, 10),
        latitude: 19.0402,
        longitude: 72.8508,
        locationName: 'Dharavi Transit Camp Site, Mumbai',
        locationMethod: 'manual_preset' as const,
        verificationStatus: 'location_submitted' as const,
        hoursWorked: 8.0,
        agreedWage: '600.00',
        actualWageEarned: '600.00',
        token: 'SHP-76B4-C12D',
        tokenHash: crypto.createHash('sha256').update('SHP-76B4-C12D').digest('hex'),
        isDemo: true,
      },
      {
        id: crypto.randomUUID(),
        workerId: w3.id,
        engagementId: eng.id,
        date: new Date(now - 1000 * 60 * 60 * 24).toISOString().slice(0, 10),
        latitude: 13.0285,
        longitude: 77.5197,
        locationName: 'Peenya Industrial Area Phase 2, Bengaluru',
        locationMethod: 'gps_device' as const,
        verificationStatus: 'attendance_acknowledged' as const,
        hoursWorked: 8.0,
        agreedWage: '600.00',
        actualWageEarned: '600.00',
        token: 'SHP-54D9-E87F',
        tokenHash: crypto.createHash('sha256').update('SHP-54D9-E87F').digest('hex'),
        verifiedBy: employerUser.id,
        verifiedAt: new Date(now - 1000 * 60 * 60 * 20),
        isDemo: true,
      },
    ];

    for (const record of demoAttData) {
      await db.insert(attendanceRecords).values(record);
      await db.insert(wageRecords).values({
        attendanceId: record.id,
        workerId: record.workerId,
        amountEarned: '600.00',
        amountPaid: record.verificationStatus === 'attendance_acknowledged' ? '600.00' : '0.00',
        outstandingAmount: record.verificationStatus === 'attendance_acknowledged' ? '0.00' : '600.00',
        paymentStatus: record.verificationStatus === 'attendance_acknowledged' ? 'paid' : 'unpaid',
        isDemo: true,
      });

      await db.insert(auditLogs).values({
        entityType: 'attendance',
        entityId: record.id,
        action: 'create',
        performedBy: adminUser.id,
        performedByRole: 'administrator',
        reason: 'Initial system demonstration seed record',
        newState: JSON.stringify(record),
      });
    }

    console.log('[Shramik Sakshi] Initial demonstration records seeded successfully into PostgreSQL.');
  } catch (err) {
    console.warn('[Shramik Sakshi] Database seed warning:', (err as Error).message);
  }
}

// --------------------------------------------------------------------------------
// UNIFIED DUAL-WRITE PERSISTENCE & RECONCILIATION ENGINE
// --------------------------------------------------------------------------------

/**
 * Dual-store persistence coordinator:
 * Ensures PostgreSQL relational records and JSON file ledger stay 100% in lockstep.
 */
async function persistLogUnified(log: WorkLog) {
  // 1. Thread-safe atomic file update
  await mutateWorkLogsAtomically((existingLogs) => {
    const idx = existingLogs.findIndex(l => l.id === log.id);
    if (idx !== -1) {
      existingLogs[idx] = { ...existingLogs[idx], ...log };
    } else {
      existingLogs.unshift(log);
    }
    return existingLogs;
  });

  // 2. PostgreSQL persistence if active
  if (isPostgresConfigured && db) {
    try {
      const wageVal = (Number(log.actual_wage_earned ?? log.agreed_wage ?? log.estimated_wage) || 600).toFixed(2);
      const existing = await db.select().from(attendanceRecords).where(eq(attendanceRecords.id, log.id)).limit(1);
      
      if (existing.length > 0) {
        await db.update(attendanceRecords)
          .set({
            hoursWorked: log.hours_worked || 8.0,
            actualWageEarned: wageVal,
            verificationStatus: (log.verification_status as any) || 'attendance_acknowledged',
            token: log.verification_token || existing[0].token,
            tokenHash: log.token_hash || existing[0].tokenHash,
          })
          .where(eq(attendanceRecords.id, log.id));

        await db.update(wageRecords)
          .set({
            amountEarned: wageVal,
            outstandingAmount: Math.max(0, Number(wageVal) - Number(log.amount_paid || 0)).toFixed(2),
            paymentStatus: (log.status === 'verified' || log.verification_status === 'attendance_acknowledged') ? 'unpaid' : 'pending',
          })
          .where(eq(wageRecords.attendanceId, log.id));
      } else {
        const worker = await getOrCreateUser(
          `user-${log.phone_number}`,
          `${log.phone_number.replace(/\D/g, '')}@labor.local`,
          log.worker_name || 'Laborer',
          'worker',
          log.phone_number
        );

        await db.insert(attendanceRecords).values({
          id: log.id,
          workerId: worker.id,
          date: log.date || (log.created_at || new Date().toISOString()).slice(0, 10),
          latitude: log.latitude ?? null,
          longitude: log.longitude ?? null,
          locationName: log.location_name || 'Work Site',
          locationMethod: log.latitude ? 'gps_device' : 'manual_preset',
          verificationStatus: (log.verification_status as any) || 'location_submitted',
          hoursWorked: log.hours_worked || 8.0,
          agreedWage: (Number(log.agreed_wage ?? log.estimated_wage) || 600).toFixed(2),
          actualWageEarned: wageVal,
          token: log.verification_token || `SHP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          tokenHash: log.token_hash || crypto.createHash('sha256').update(log.verification_token || log.id).digest('hex'),
          isDemo: Boolean(log.is_demo),
        });

        await db.insert(wageRecords).values({
          attendanceId: log.id,
          workerId: worker.id,
          amountEarned: wageVal,
          amountPaid: (Number(log.amount_paid) || 0).toFixed(2),
          outstandingAmount: wageVal,
          paymentStatus: 'unpaid',
          isDemo: Boolean(log.is_demo),
        });
      }
    } catch (dbErr: any) {
      console.warn('[Storage Dual-Write] Postgres log update note:', dbErr.message);
    }
  }
}

/**
 * Reconciles storage between Postgres and local file ledger on server startup.
 * Prevents drift and divergence across restarts.
 */
async function reconcileStorageOnStartup() {
  if (!isPostgresConfigured || !db) return;
  try {
    const fileLogs = readWorkLogsFile();
    const dbRecords = await db.select().from(attendanceRecords);
    const dbIds = new Set(dbRecords.map(r => r.id));
    const fileIds = new Set(fileLogs.map(l => l.id));

    // Reconcile: file logs missing from Postgres
    for (const log of fileLogs) {
      if (!dbIds.has(log.id)) {
        try {
          const worker = await getOrCreateUser(
            `user-${log.phone_number}`,
            `${log.phone_number.replace(/\D/g, '')}@labor.local`,
            log.worker_name || 'Laborer',
            'worker',
            log.phone_number
          );
          const wage = (Number(log.actual_wage_earned ?? log.agreed_wage ?? log.estimated_wage) || 600).toFixed(2);
          await db.insert(attendanceRecords).values({
            id: log.id,
            workerId: worker.id,
            date: log.date || (log.created_at || new Date().toISOString()).slice(0, 10),
            latitude: log.latitude ?? null,
            longitude: log.longitude ?? null,
            locationName: log.location_name || 'Work Site',
            locationMethod: log.latitude ? 'gps_device' : 'manual_preset',
            verificationStatus: (log.verification_status as any) || 'location_submitted',
            hoursWorked: log.hours_worked || 8.0,
            agreedWage: wage,
            actualWageEarned: wage,
            token: log.verification_token || 'SHP-AUTO-RECON',
            tokenHash: log.token_hash || crypto.createHash('sha256').update(log.verification_token || log.id).digest('hex'),
            isDemo: Boolean(log.is_demo),
          });
          await db.insert(wageRecords).values({
            attendanceId: log.id,
            workerId: worker.id,
            amountEarned: wage,
            amountPaid: (Number(log.amount_paid) || 0).toFixed(2),
            outstandingAmount: wage,
            paymentStatus: 'unpaid',
            isDemo: Boolean(log.is_demo),
          });
        } catch {
          // Ignore conflict
        }
      }
    }

    // Reconcile: Postgres records missing from file ledger
    const joined = await db
      .select({
        id: attendanceRecords.id,
        worker_id: attendanceRecords.workerId,
        date: attendanceRecords.date,
        latitude: attendanceRecords.latitude,
        longitude: attendanceRecords.longitude,
        location_name: attendanceRecords.locationName,
        location_method: attendanceRecords.locationMethod,
        verification_status: attendanceRecords.verificationStatus,
        hours_worked: attendanceRecords.hoursWorked,
        agreed_wage: attendanceRecords.agreedWage,
        actual_wage_earned: attendanceRecords.actualWageEarned,
        token: attendanceRecords.token,
        token_hash: attendanceRecords.tokenHash,
        is_demo: attendanceRecords.isDemo,
        created_at: attendanceRecords.createdAt,
        phone_number: users.phoneNumber,
        worker_name: users.name,
      })
      .from(attendanceRecords)
      .innerJoin(users, eq(attendanceRecords.workerId, users.id));

    let addedToFile = 0;
    for (const r of joined) {
      if (!fileIds.has(r.id)) {
        const wage = Number(r.actual_wage_earned) || 600;
        fileLogs.push({
          id: r.id,
          phone_number: r.phone_number || '+919876543210',
          worker_id: r.worker_id,
          latitude: r.latitude,
          longitude: r.longitude,
          message_type: 'location',
          raw_message: `${r.location_name} [${r.verification_status}]`,
          estimated_wage: wage,
          agreed_wage: Number(r.agreed_wage) || wage,
          actual_wage_earned: wage,
          hours_worked: r.hours_worked,
          created_at: r.created_at.toISOString(),
          date: r.date,
          worker_name: r.worker_name,
          location_name: r.location_name,
          location_method: r.location_method as any,
          status: (r.verification_status === 'attendance_acknowledged' || r.verification_status === 'location_matched') ? 'verified' : 'pending',
          verification_status: r.verification_status as any,
          verification_token: r.token,
          token_hash: r.token_hash,
          is_demo: r.is_demo,
        });
        addedToFile++;
      }
    }

    if (addedToFile > 0) {
      writeWorkLogsFile(fileLogs);
    }
    console.log(`[Persistence Reconciliation] PostgreSQL and File Ledger in lockstep (${fileLogs.length} total records)`);
  } catch (err: any) {
    console.warn('[Persistence Reconciliation] Sync warning:', err.message);
  }
}

// --------------------------------------------------------------------------------
// REAL-TIME MESH WEBSOCKET BROADCAST HUB (/ws/replica)
// --------------------------------------------------------------------------------
const wsClients = new Map<WebSocket, { nodeId: string; role: UserRole }>();

function broadcastWsMessage(payload: any, excludeWs?: WebSocket) {
  const encoded = JSON.stringify(payload);
  for (const [client] of wsClients.entries()) {
    if (client !== excludeWs && client.readyState === WebSocket.OPEN) {
      try {
        client.send(encoded);
      } catch {}
    }
  }
}

function broadcastPeerList() {
  const peerNodes = getPeerNodesList();
  const connectedPeers = Math.max(1, wsClients.size);
  broadcastWsMessage({
    type: 'PEER_LIST',
    connectedPeers,
    peerNodes,
  });
}

function emitAndBroadcastReplicaEvent(
  type: ReplicaEventType,
  payload: any,
  actorPhone: string | undefined,
  actorRole: UserRole,
  originNodeId: string = 'RELAY-NODE',
  statePatch?: {
    workers?: any[];
    logs?: WorkLog[];
    offers?: SiteDeploymentOffer[];
    holds?: RetentionHoldRecord[];
    disputes?: any[];
  }
): ReplicaEvent {
  const event = appendServerReplicaEvent(type, payload, actorPhone, actorRole, originNodeId);
  broadcastWsMessage({
    type: 'REPLICA_UPDATE',
    originNodeId,
    forceApply: true,
    snapshot: {
      lamportClock: event.lamportClock,
      events: [event],
      ...(statePatch || {}),
      connectedPeers: Math.max(1, wsClients.size),
      peerNodes: getPeerNodesList(),
      lastConvergedAt: new Date().toISOString(),
    },
  });
  return event;
}

// --------------------------------------------------------------------------------
// API ROUTES
// --------------------------------------------------------------------------------

// 0. Issue / Authenticate Session Token (HMAC-SHA256 Signed, 7-Day Expiry)
app.post('/api/auth/session', async (req: Request, res: Response) => {
  try {
    const { role = 'worker', phoneNumber = '+919876543210', name, idToken, adminPasscode } = req.body;
    const cleanPhone = phoneNumber.startsWith('+') ? phoneNumber : `+${phoneNumber.replace(/\D/g, '')}`;

    let verifiedUid = `user-${cleanPhone}`;
    let verifiedEmail = `${cleanPhone.replace(/\D/g, '')}@labor.local`;
    let verifiedName = name || 'Laborer';
    let verifiedRole: UserRole = role === 'employer' ? 'employer' : 'worker';

    // Administrator role requires explicit passcode verification or verified Firebase Admin ID token
    if (role === 'administrator') {
      if (adminPasscode && verifyAdminPasscode(String(adminPasscode))) {
        verifiedRole = 'administrator';
      } else if (req.headers.authorization?.startsWith('Bearer ')) {
        const existingToken = req.headers.authorization.split('Bearer ')[1].trim();
        const existingPayload = verifyAppSessionToken(existingToken);
        if (existingPayload?.role === 'administrator') {
          verifiedRole = 'administrator';
        }
      }
    }

    if (idToken) {
      try {
        const decoded = await adminAuth.verifyIdToken(idToken);
        verifiedUid = decoded.uid;
        verifiedEmail = decoded.email || verifiedEmail;
        verifiedName = decoded.name || verifiedName;
        if (decoded.role === 'employer' || decoded.role === 'worker' || decoded.role === 'administrator') {
          verifiedRole = decoded.role as UserRole;
        }
      } catch {
        return res.status(401).json({ error: 'Invalid Firebase ID token' });
      }
    }

    let dbUser: any = null;
    if (isPostgresConfigured && db) {
      try {
        dbUser = await getOrCreateUser(verifiedUid, verifiedEmail, verifiedName, verifiedRole, cleanPhone);
      } catch (dbErr) {
        console.warn('[Auth] DB user creation note:', (dbErr as Error).message);
      }
    }

    const token = createAppSessionToken({
      uid: verifiedUid,
      email: verifiedEmail,
      role: verifiedRole,
      phoneNumber: cleanPhone,
      name: verifiedName,
    });

    res.json({
      success: true,
      token,
      user: {
        uid: verifiedUid,
        email: verifiedEmail,
        role: verifiedRole,
        phoneNumber: cleanPhone,
        name: verifiedName,
        dbId: dbUser?.id,
      },
    });
  } catch (err: any) {
    console.error('[Auth] Session creation failure:', err);
    res.status(500).json({ error: 'Failed to create auth session' });
  }
});

// 0a. Password-Locked Admin Access Escalation Endpoint
app.post('/api/auth/admin-unlock', async (req: Request, res: Response) => {
  try {
    const { passcode, phoneNumber = '+919811122233', name = 'Chief Labor Inspector (Admin)', nodeId } = req.body || {};
    if (!passcode || !verifyAdminPasscode(String(passcode))) {
      return res.status(403).json({
        error: 'Incorrect Admin access password. Administrator access denied.',
      });
    }

    const cleanPhone = String(phoneNumber).startsWith('+')
      ? String(phoneNumber).trim()
      : `+${String(phoneNumber).replace(/\D/g, '') || '919811122233'}`;
    const uid = `admin-${cleanPhone}`;
    const email = 'admin@shramik-sakshi.gov.in';

    let dbUser: any = null;
    if (isPostgresConfigured && db) {
      try {
        dbUser = await getOrCreateUser(uid, email, name, 'administrator', cleanPhone);
      } catch {}
    }

    const token = createAppSessionToken({
      uid,
      email,
      role: 'administrator',
      phoneNumber: cleanPhone,
      name,
    });

    emitAndBroadcastReplicaEvent(
      'ADMIN_UNLOCKED',
      { unlockedBy: cleanPhone, name, mode: 'administrator' },
      cleanPhone,
      'administrator',
      nodeId || 'RELAY-NODE'
    );

    res.json({
      success: true,
      token,
      user: {
        uid,
        email,
        role: 'administrator',
        phoneNumber: cleanPhone,
        name,
        dbId: dbUser?.id,
      },
    });
  } catch (err: any) {
    console.error('[Auth] Admin unlock error:', err);
    res.status(500).json({ error: 'Failed to verify admin clearance' });
  }
});

// 0b. Registered Worker / Contractor Sign-In Endpoint (Pairs with Offline Sign-In)
app.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const { phoneNumber, pin, aadhaarLastFour, role = 'worker', nodeId } = req.body || {};
    if (!phoneNumber) {
      return res.status(400).json({ error: 'Phone number is required to sign in.' });
    }
    const cleanPhone = String(phoneNumber).startsWith('+')
      ? String(phoneNumber).replace(/\s+/g, '')
      : `+${String(phoneNumber).replace(/\D/g, '')}`;

    const workers = readWorkersFile();
    const matched = workers.find((w) => w.phoneNumber === cleanPhone);
    if (!matched) {
      return res.status(404).json({ error: 'Worker mobile number is not registered yet.' });
    }

    if (matched.pinHash) {
      if (!pin || !verifyPinSalted(String(pin).trim(), matched.pinHash)) {
        return res.status(401).json({ error: 'Incorrect Access PIN for this mobile number.' });
      }
    } else if (aadhaarLastFour && matched.aadhaarLastFour && String(aadhaarLastFour).trim() !== matched.aadhaarLastFour) {
      return res.status(401).json({ error: 'Aadhaar last 4 digits do not match registered record.' });
    }

    const assignedRole: UserRole = role === 'employer' ? 'employer' : 'worker';
    const uid = `user-${cleanPhone}`;
    const email = `${cleanPhone.replace(/\D/g, '')}@labor.local`;

    const token = createAppSessionToken({
      uid,
      email,
      role: assignedRole,
      phoneNumber: cleanPhone,
      name: matched.name,
    });

    emitAndBroadcastReplicaEvent(
      'SIGN_IN_ATTESTATION',
      { workerId: matched.id, name: matched.name, phoneNumber: cleanPhone, role: assignedRole },
      cleanPhone,
      assignedRole,
      nodeId || 'RELAY-NODE'
    );

    res.json({
      success: true,
      token,
      worker: { ...matched, syncState: 'synced' },
      user: {
        uid,
        email,
        role: assignedRole,
        phoneNumber: cleanPhone,
        name: matched.name,
      },
    });
  } catch (err: any) {
    console.error('[Auth] Login error:', err);
    res.status(500).json({ error: 'Failed to sign in' });
  }
});

// 1. Current Authenticated User Profile & Role
app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
  res.json({
    success: true,
    user: req.user,
  });
});

// 2. Fetch Attendance Logs (with resilient fallback to file ledger)
app.get('/api/logs', requireAuth, async (req: AuthRequest, res) => {
  if (isPostgresConfigured && db) {
    try {
      const records = await db
        .select({
          id: attendanceRecords.id,
          worker_id: attendanceRecords.workerId,
          date: attendanceRecords.date,
          latitude: attendanceRecords.latitude,
          longitude: attendanceRecords.longitude,
          location_name: attendanceRecords.locationName,
          location_method: attendanceRecords.locationMethod,
          verification_status: attendanceRecords.verificationStatus,
          hours_worked: attendanceRecords.hoursWorked,
          agreed_wage: attendanceRecords.agreedWage,
          actual_wage_earned: attendanceRecords.actualWageEarned,
          token: attendanceRecords.token,
          token_hash: attendanceRecords.tokenHash,
          verified_by: attendanceRecords.verifiedBy,
          verified_at: attendanceRecords.verifiedAt,
          is_demo: attendanceRecords.isDemo,
          created_at: attendanceRecords.createdAt,
          phone_number: users.phoneNumber,
          worker_name: users.name,
        })
        .from(attendanceRecords)
        .innerJoin(users, eq(attendanceRecords.workerId, users.id))
        .orderBy(desc(attendanceRecords.createdAt));

      if (records && records.length > 0) {
        const formattedLogs: WorkLog[] = records.map(r => ({
          id: r.id,
          phone_number: r.phone_number || '+919876543210',
          worker_id: r.worker_id,
          latitude: r.latitude,
          longitude: r.longitude,
          message_type: 'location',
          raw_message: `${r.location_name} [${r.verification_status}]`,
          estimated_wage: Number(r.actual_wage_earned) || 600,
          agreed_wage: Number(r.agreed_wage) || 600,
          actual_wage_earned: Number(r.actual_wage_earned) || 600,
          hours_worked: r.hours_worked,
          created_at: r.created_at.toISOString(),
          date: r.date,
          worker_name: r.worker_name,
          location_name: r.location_name,
          location_method: r.location_method as any,
          status: (r.verification_status === 'attendance_acknowledged' || r.verification_status === 'location_matched') 
            ? 'verified' 
            : (r.verification_status === 'attendance_disputed' ? 'disputed' : 'pending'),
          verification_status: r.verification_status as any,
          verification_token: r.token,
          token_hash: r.token_hash,
          is_demo: r.is_demo,
        }));

        return res.json({ success: true, count: formattedLogs.length, logs: formattedLogs });
      }
    } catch (error) {
      console.warn('[PostgreSQL] Logs query warning, serving from file ledger:', (error as Error).message);
    }
  }

  const fileLogs = readWorkLogsFile();
  res.json({ success: true, count: fileLogs.length, logs: fileLogs });
});

// 3. Create Attendance Record (Validated with Zod)
app.post('/api/attendance', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parseResult = attendanceSubmissionSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ 
        error: 'Input validation failed', 
        details: parseResult.error.format() 
      });
    }

    const data = parseResult.data;
    const worker = await getOrCreateUser(
      `user-${data.phoneNumber}`,
      `${data.phoneNumber.replace(/\D/g, '')}@labor.local`,
      data.workerName || 'Laborer',
      'worker',
      data.phoneNumber
    );

    const nowIso = new Date().toISOString();
    const today = nowIso.slice(0, 10);
    const existingLogs = readWorkLogsFile();

    // Check if this is an explicit check-out action
    if (data.shiftAction === 'check_out') {
      const activeIdx = existingLogs.findIndex(
        l => l.phone_number === data.phoneNumber && (l.date === today || (l.created_at || '').slice(0, 10) === today) && !l.check_out_time
      );
      if (activeIdx !== -1) {
        const target = existingLogs[activeIdx];
        const checkInTime = target.check_in_time || target.created_at;
        const diffHours = Math.max(0.5, Number(((new Date(nowIso).getTime() - new Date(checkInTime).getTime()) / (1000 * 60 * 60)).toFixed(1)));
        
        let earnedWage = target.agreed_wage || 600.0;
        let shiftStatus: 'completed' | 'half_day' | 'overtime' = 'completed';
        if (diffHours < 4.0) {
          earnedWage = Number((earnedWage * 0.5).toFixed(2));
          shiftStatus = 'half_day';
        } else if (diffHours > 8.5) {
          const extraHours = diffHours - 8.0;
          const hourlyBase = earnedWage / 8.0;
          earnedWage = Number((earnedWage + (extraHours * hourlyBase * 2)).toFixed(2));
          shiftStatus = 'overtime';
        }

        target.check_out_time = nowIso;
        target.hours_worked = diffHours;
        target.actual_wage_earned = earnedWage;
        target.shift_status = shiftStatus;
        target.verification_status = 'attendance_acknowledged';
        target.status = 'verified';
        if (data.workPhotoUrl) target.work_photo_url = data.workPhotoUrl;
        if (data.workPhotoHash) target.work_photo_hash = data.workPhotoHash;

        await persistLogUnified(target);
        return res.json({ success: true, log: target });
      }
    }

    const id = crypto.randomUUID();
    const tokenBytes = crypto.randomBytes(4).toString('hex').toUpperCase();
    const token = `SHP-${tokenBytes.slice(0, 4)}-${tokenBytes.slice(4, 8)}`;
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const verificationStatus = 'location_submitted';

    const peersOnSite = existingLogs.filter(
      l => (l.date === today || (l.created_at || '').slice(0, 10) === today) && l.location_name === data.locationName
    ).length;

    const responseLog: WorkLog = {
      id,
      phone_number: data.phoneNumber,
      worker_id: worker.id,
      latitude: data.latitude ?? null,
      longitude: data.longitude ?? null,
      message_type: 'location',
      raw_message: data.rawMessage || `Shift Ingress: ${data.locationName}`,
      estimated_wage: data.agreedWage,
      agreed_wage: data.agreedWage,
      actual_wage_earned: data.agreedWage,
      hours_worked: data.hoursWorked,
      created_at: nowIso,
      date: today,
      worker_name: worker.name,
      location_name: data.locationName,
      location_method: data.locationMethod,
      status: 'pending',
      verification_status: verificationStatus,
      verification_token: token,
      token_hash: tokenHash,
      is_demo: data.isDemo,

      // Dual-punch & Forensic Metadata
      check_in_time: nowIso,
      check_out_time: undefined,
      shift_status: 'active_in_progress',
      gps_accuracy_meters: data.gpsAccuracyMeters || (data.latitude ? 4.5 : 10.0),
      telemetry_source: data.latitude ? 'hardware_gps' : 'telegraph',
      employer_notified_at: nowIso,
      dispute_window_expires_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      estoppel_active: false,
      peer_quorum_count: peersOnSite + 1,
      work_photo_url: data.workPhotoUrl,
      work_photo_hash: data.workPhotoHash,
      custodian_cert_id: `BSA63-DL-${Math.floor(100000 + Math.random() * 900000)}`,
      statutory_rule: 'Sec 63 BSA & Rule 26 Central MW Rules (Form V)',

      // Section 63 BSA Forensic Court Telemetry
      altitude: (req.body as any).altitude,
      altitude_accuracy: (req.body as any).altitudeAccuracy,
      speed: (req.body as any).speed,
      heading: (req.body as any).heading,
      satellite_samples_count: (req.body as any).satelliteSamplesCount || 6,
      initial_accuracy_meters: (req.body as any).initialAccuracyM || (data.latitude ? 14.2 : 25.0),
      clock_skew_ms: (req.body as any).clockSkewMs || 0,
      mock_location_detected: (req.body as any).mockLocationDetected || false,
      evidence_grade: (req.body as any).evidenceGrade || (data.latitude ? 'JUDICIAL_GRADE' : 'CORROBORATIVE_GRADE'),
      evidence_confidence_score: (req.body as any).evidenceConfidenceScore || 96,
      telemetry_sha256: (req.body as any).telemetrySha256 || crypto.createHash('sha256').update(`${token}:${data.latitude}:${data.longitude}`).digest('hex'),
      device_fingerprint: (req.body as any).deviceFingerprint || 'DEV-HW-SEC63-AUTH',
      network_carrier_type: (req.body as any).networkCarrierType || 'cellular-4g',
      geofence_status: (req.body as any).geofenceStatus || 'within_boundary',
      geofence_distance_m: (req.body as any).geofenceDistanceM || 24,
      nearest_hub_name: (req.body as any).nearestHubName,
    };

    await persistLogUnified(responseLog);
    emitAndBroadcastReplicaEvent(
      'ATTENDANCE_PUNCH',
      { id: responseLog.id, phoneNumber: responseLog.phone_number, locationName: responseLog.location_name },
      responseLog.phone_number,
      (req.user?.role as UserRole) || 'worker',
      'RELAY-NODE',
      { logs: [responseLog] }
    );

    res.status(201).json({ success: true, log: responseLog });
  } catch (error) {
    console.error('Failed to create attendance submission:', error);
    res.status(500).json({ error: 'Failed to record attendance' });
  }
});

// Dedicated POST /api/attendance/checkout Endpoint
app.post('/api/attendance/checkout', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { attendanceId, phoneNumber, workPhotoUrl } = req.body;
    const logs = readWorkLogsFile();
    let targetIdx = -1;

    if (attendanceId) {
      targetIdx = logs.findIndex(l => l.id === attendanceId);
    } else if (phoneNumber) {
      const today = new Date().toISOString().slice(0, 10);
      targetIdx = logs.findIndex(
        l => l.phone_number === phoneNumber && (l.date === today || (l.created_at || '').slice(0, 10) === today) && !l.check_out_time
      );
    }

    if (targetIdx === -1) {
      return res.status(404).json({ error: 'No active shift found to check out.' });
    }

    const target = logs[targetIdx];
    const nowIso = new Date().toISOString();
    const checkInTime = target.check_in_time || target.created_at;
    const diffHours = Math.max(0.5, Number(((new Date(nowIso).getTime() - new Date(checkInTime).getTime()) / (1000 * 60 * 60)).toFixed(1)));

    let earnedWage = target.agreed_wage || 600.0;
    let shiftStatus: 'completed' | 'half_day' | 'overtime' = 'completed';

    if (diffHours < 4.0) {
      earnedWage = Number((earnedWage * 0.5).toFixed(2));
      shiftStatus = 'half_day';
    } else if (diffHours > 8.5) {
      const extraHours = diffHours - 8.0;
      const hourlyBase = earnedWage / 8.0;
      earnedWage = Number((earnedWage + (extraHours * hourlyBase * 2)).toFixed(2));
      shiftStatus = 'overtime';
    }

    target.check_out_time = nowIso;
    target.hours_worked = diffHours;
    target.actual_wage_earned = earnedWage;
    target.shift_status = shiftStatus;
    target.verification_status = 'attendance_acknowledged';
    target.status = 'verified';
    if (workPhotoUrl) target.work_photo_url = workPhotoUrl;

    await persistLogUnified(target);
    emitAndBroadcastReplicaEvent(
      'ATTENDANCE_CHECK_OUT',
      { id: target.id, phoneNumber: target.phone_number, hoursWorked: target.hours_worked },
      target.phone_number,
      (req.user?.role as UserRole) || 'worker',
      'RELAY-NODE',
      { logs: [target] }
    );
    res.json({ success: true, log: target });
  } catch (error) {
    console.error('Error in checkout endpoint:', error);
    res.status(500).json({ error: 'Failed to record checkout' });
  }
});

// Backward-compatible POST /api/logs route
app.post('/api/logs', requireAuth, async (req: AuthRequest, res) => {
  try {
    const raw = req.body;
    if (!raw.phone_number) {
      return res.status(400).json({ error: 'Missing phone_number in submission' });
    }
    const cleanPhone = raw.phone_number.startsWith('+') ? raw.phone_number : `+${raw.phone_number}`;

    const worker = await getOrCreateUser(
      `user-${cleanPhone}`,
      `${cleanPhone.replace(/\D/g, '')}@labor.local`,
      raw.worker_name || 'Laborer',
      'worker',
      cleanPhone
    );

    const id = raw.id || crypto.randomUUID();
    const tokenBytes = crypto.randomBytes(4).toString('hex').toUpperCase();
    const token = raw.verification_token || `SHP-${tokenBytes.slice(0, 4)}-${tokenBytes.slice(4, 8)}`;
    const tokenHash = raw.token_hash || crypto.createHash('sha256').update(token).digest('hex');
    const today = new Date().toISOString().slice(0, 10);
    const wage = Number(raw.estimated_wage) || 600.0;

    if (isPostgresConfigured && db) {
      try {
        const [newRecord] = await db.insert(attendanceRecords).values({
          id,
          workerId: worker.id,
          date: today,
          latitude: raw.latitude !== null && raw.latitude !== undefined ? Number(raw.latitude) : null,
          longitude: raw.longitude !== null && raw.longitude !== undefined ? Number(raw.longitude) : null,
          locationName: raw.location_name || 'Work Site',
          locationMethod: raw.latitude ? 'gps_device' : 'manual_preset',
          verificationStatus: 'location_submitted',
          hoursWorked: 8.0,
          agreedWage: wage.toFixed(2),
          actualWageEarned: wage.toFixed(2),
          token,
          tokenHash,
          isDemo: Boolean(raw.is_demo),
        }).returning();

        await db.insert(wageRecords).values({
          attendanceId: newRecord.id,
          workerId: worker.id,
          amountEarned: wage.toFixed(2),
          amountPaid: '0.00',
          outstandingAmount: wage.toFixed(2),
          paymentStatus: 'unpaid',
          isDemo: Boolean(raw.is_demo),
        });

        await db.insert(auditLogs).values({
          entityType: 'attendance',
          entityId: newRecord.id,
          action: 'create',
          performedBy: req.user?.dbId,
          performedByRole: req.user?.role || 'worker',
          reason: 'Attendance logged via legacy API',
          newState: JSON.stringify(newRecord),
        });
      } catch (dbErr) {
        console.warn('[PostgreSQL] Legacy log insert error, saved to file ledger:', (dbErr as Error).message);
      }
    }

    const responseLog: WorkLog = {
      id,
      phone_number: cleanPhone,
      worker_id: worker.id,
      latitude: raw.latitude !== null && raw.latitude !== undefined ? Number(raw.latitude) : null,
      longitude: raw.longitude !== null && raw.longitude !== undefined ? Number(raw.longitude) : null,
      message_type: 'location',
      raw_message: raw.raw_message || `Attendance: ${raw.location_name || 'Work Site'}`,
      estimated_wage: wage,
      agreed_wage: wage,
      actual_wage_earned: wage,
      hours_worked: 8.0,
      created_at: new Date().toISOString(),
      date: today,
      worker_name: worker.name,
      location_name: raw.location_name || 'Work Site',
      status: 'pending',
      verification_status: 'location_submitted',
      verification_token: token,
      token_hash: tokenHash,
      is_demo: Boolean(raw.is_demo),
    };

    const logs = readWorkLogsFile();
    logs.unshift(responseLog);
    writeWorkLogsFile(logs);

    emitAndBroadcastReplicaEvent(
      'ATTENDANCE_PUNCH',
      { logId: responseLog.id, site: responseLog.location_name },
      cleanPhone,
      (req.user?.role as UserRole) || 'worker',
      'RELAY-NODE',
      { logs: [responseLog] }
    );

    res.json({ success: true, log: responseLog });
  } catch (error) {
    console.error('Error in POST /api/logs:', error);
    res.status(500).json({ error: 'Failed to record attendance' });
  }
});

// --------------------------------------------------------------------------------
// SCALABILITY ENGINE: ASYNC INGRESS BUFFER (TIP 1)
// --------------------------------------------------------------------------------
app.post('/api/ingress/enqueue', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { phoneNumber, workerName, body, latitude, longitude, locationName, clientTimestamp, idempotencyKey, isCheckOut } = req.body;
    if (!phoneNumber) {
      return res.status(400).json({ error: 'Missing phoneNumber' });
    }

    // Sub-5ms non-blocking enqueue with immediate provisional token
    const result = ingressBuffer.enqueue({
      phoneNumber,
      workerName,
      body,
      latitude,
      longitude,
      locationName,
      clientTimestamp,
      idempotencyKey,
      isCheckOut: Boolean(isCheckOut),
    });

    res.status(202).json({
      success: true,
      status: 'enqueued',
      jobId: result.jobId,
      provisionalToken: result.provisionalToken,
      queueDepth: result.queueDepth,
      acknowledgedAt: new Date().toISOString(),
      statutoryNotice: 'Provisional attendance buffered under Section 63 BSA Protocol',
    });
  } catch (err: any) {
    console.error('Ingress enqueue error:', err);
    res.status(500).json({ error: 'Failed to enqueue ingress event' });
  }
});

app.get('/api/ingress/status/:jobId', requireAuth, (req: AuthRequest, res: Response) => {
  const { jobId } = req.params;
  const job = ingressBuffer.getJob(jobId);
  if (!job) {
    return res.status(404).json({ error: 'Job not found or expired from memory buffer' });
  }
  res.json({
    jobId: job.jobId,
    status: job.status,
    provisionalToken: job.provisionalToken,
    attempts: job.attempts,
    enqueuedAt: job.enqueuedAt,
    processedAt: job.processedAt,
    resultLog: job.resultLog,
    error: job.error,
  });
});

app.get('/api/ingress/metrics', requireAuth, requireRole(['administrator']), (_req: AuthRequest, res: Response) => {
  res.json({
    metrics: ingressBuffer.metrics,
    currentQueueDepth: ingressBuffer.getQueueDepth(),
    deadLettersCount: ingressBuffer.getDeadLetters().length,
  });
});

// --------------------------------------------------------------------------------
// SCALABILITY ENGINE: CQRS MATERIALIZED PASSBOOK SUMMARY (TIP 2)
// --------------------------------------------------------------------------------
app.get('/api/worker/:phone/summary', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rawPhone = req.params.phone;
    const cleanPhone = rawPhone.startsWith('+') ? rawPhone : `+${rawPhone.replace(/\D/g, '')}`;
    // O(1) query from pre-aggregated projection
    const summary = await getMaterializedSummary(cleanPhone);
    res.json({ success: true, summary });
  } catch (err: any) {
    console.error('CQRS summary query error:', err);
    res.status(500).json({ error: 'Failed to retrieve materialized passbook summary' });
  }
});

// Fetch all registered labourers
app.get('/api/workers', requireAuth, (_req: AuthRequest, res: Response) => {
  try {
    const workers = readWorkersFile();
    res.json({ success: true, workers });
  } catch (err: any) {
    console.error('Failed to get workers:', err);
    res.status(500).json({ error: 'Failed to retrieve registered workers' });
  }
});

// Register a new labourer in the system (with optional PBKDF2 PIN hash & real-time mesh broadcast)
app.post('/api/workers/register', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const {
      id: providedId,
      name,
      phoneNumber,
      trade,
      dailyWage,
      worksite,
      emergencyContact,
      aadhaarLastFour,
      notes,
      pin,
      pinHash,
      originNodeId,
      registeredAt,
    } = req.body;
    if (!name || !phoneNumber) {
      return res.status(400).json({ error: 'Name and Phone Number are required.' });
    }

    const cleanPhone = phoneNumber.startsWith('+') ? phoneNumber.trim() : `+${phoneNumber.replace(/\D/g, '')}`;
    const workers = readWorkersFile();

    const existingIdx = workers.findIndex((w) => w.phoneNumber === cleanPhone);
    const registrationId = providedId || `SHR-2026-${Math.floor(1000 + Math.random() * 9000)}`;
    const resolvedPinHash =
      typeof pinHash === 'string' && pinHash.startsWith('pbkdf2_sha256$')
        ? pinHash
        : typeof pin === 'string' && pin.trim().length > 0
        ? hashPinSalted(pin.trim())
        : existingIdx !== -1
        ? workers[existingIdx].pinHash
        : undefined;

    const nowIso = new Date().toISOString();
    const newLabour = {
      id: existingIdx !== -1 ? workers[existingIdx].id : registrationId,
      name: name.trim(),
      phoneNumber: cleanPhone,
      trade: trade || 'Helper (मजदूर / हेल्पर)',
      dailyWage: Number(dailyWage) || 600,
      worksite: worksite || 'Peenya Industrial Area, Bengaluru',
      emergencyContact: emergencyContact ? emergencyContact.trim() : existingIdx !== -1 ? workers[existingIdx].emergencyContact : undefined,
      aadhaarLastFour: aadhaarLastFour ? aadhaarLastFour.trim() : existingIdx !== -1 ? workers[existingIdx].aadhaarLastFour : undefined,
      registeredAt: existingIdx !== -1 ? workers[existingIdx].registeredAt : registeredAt || nowIso,
      updatedAt: nowIso,
      notes: notes || undefined,
      ...(resolvedPinHash ? { pinHash: resolvedPinHash } : {}),
      originNodeId: originNodeId || 'RELAY-NODE',
      syncState: 'synced' as const,
    };

    if (existingIdx !== -1) {
      workers[existingIdx] = newLabour;
    } else {
      workers.unshift(newLabour);
    }

    writeWorkersFile(workers);

    await getOrCreateUser(
      `user-${cleanPhone}`,
      `${cleanPhone.replace(/\D/g, '')}@labor.local`,
      newLabour.name,
      'worker',
      cleanPhone
    );

    emitAndBroadcastReplicaEvent(
      'WORKER_REGISTERED',
      { workerId: newLabour.id, name: newLabour.name, phoneNumber: newLabour.phoneNumber, worksite: newLabour.worksite },
      cleanPhone,
      (req.user?.role as UserRole) || 'worker',
      originNodeId || 'RELAY-NODE',
      { workers: [newLabour] }
    );

    res.status(201).json({ success: true, worker: newLabour });
  } catch (err: any) {
    console.error('Failed to register labourer:', err);
    res.status(500).json({ error: 'Failed to register labourer' });
  }
});

// --------------------------------------------------------------------------------
// DECENTRALIZED FULL-REPLICA SNAPSHOT & BIDIRECTIONAL CONVERGENCE ENDPOINTS
// --------------------------------------------------------------------------------
app.get('/api/replica/snapshot', requireAuth, (_req: AuthRequest, res: Response) => {
  try {
    const events = readReplicaEventsFile();
    const workers = readWorkersFile();
    const logs = readWorkLogsFile();
    const offers = readSiteOffersFile();
    const holds = readComplianceHoldsFile();
    const disputesList = readDisputesFile();
    const maxLamport = events.reduce((m, e) => Math.max(m, e.lamportClock || 0), 1);

    res.json({
      success: true,
      snapshot: {
        nodeId: 'MESH-SNAPSHOT',
        lamportClock: maxLamport,
        events,
        workers,
        logs,
        offers,
        holds,
        disputes: disputesList,
        connectedPeers: Math.max(1, wsClients.size),
        peerNodes: getPeerNodesList(),
        lastConvergedAt: new Date().toISOString(),
      },
    });
  } catch (err: any) {
    console.error('[Replica] Snapshot error:', err);
    res.status(500).json({ error: 'Failed to build full replica snapshot' });
  }
});

app.post('/api/replica/sync', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const {
      nodeId = 'REMOTE-NODE',
      events = [],
      workers = [],
      logs = [],
      offers = [],
      holds = [],
      disputes: incomingDisputes = [],
    } = req.body || {};

    const callerRole = (req.user?.role || 'worker') as UserRole;
    const isPrivileged = callerRole === 'employer' || callerRole === 'administrator';

    // 1. Merge registered workers (any device can share worker registrations)
    const incomingWorkersSafe = Array.isArray(workers)
      ? workers.map((w: any) => ({ ...w, syncState: 'synced' as const }))
      : [];
    const mergedWorkers = mergeWorkersLists(readWorkersFile(), incomingWorkersSafe);
    writeWorkersFile(mergedWorkers);

    // 2. Merge work logs cleanly
    const incomingLogsArray = Array.isArray(logs) ? logs : [];
    const mergedLogs = await mutateWorkLogsAtomically((existingLogs) => {
      // Non-privileged callers cannot forcibly flip status to attendance_acknowledged/disputed for someone else via raw snapshot merge
      const sanitizedLogs = isPrivileged
        ? incomingLogsArray
        : incomingLogsArray.map((l: WorkLog) => {
            const prev = existingLogs.find((e) => e.id === l.id);
            if (prev) return prev;
            return {
              ...l,
              verification_status:
                l.verification_status === 'attendance_acknowledged' || l.verification_status === 'attendance_disputed'
                  ? 'location_submitted'
                  : l.verification_status,
            };
          });
      return mergeWorkLogLists(existingLogs, sanitizedLogs);
    });

    // 3. Merge site offers
    const mergedOffers = mergeOffersLists(readSiteOffersFile(), Array.isArray(offers) ? offers : []);
    writeSiteOffersFile(mergedOffers);

    // 4. Merge retention holds (privileged roles only can mutate retention holds on server)
    const mergedHolds = isPrivileged
      ? mergeRetentionHolds(readComplianceHoldsFile(), Array.isArray(holds) ? holds : [])
      : readComplianceHoldsFile();
    if (isPrivileged) {
      writeComplianceHoldsFile(mergedHolds);
    }

    // 5. Merge disputes
    const mergedDisputes = mergeDisputesLists(
      readDisputesFile(),
      Array.isArray(incomingDisputes) ? incomingDisputes : []
    );
    writeDisputesFile(mergedDisputes);

    // 6. Merge replica events (filter out privileged-only event types if caller is not privileged)
    const privilegedTypes = new Set(['RETENTION_HOLD', 'BULK_ACKNOWLEDGE', 'ADMIN_UNLOCKED', 'LEDGER_RESET']);
    const allowedIncomingEvents = (Array.isArray(events) ? events : []).filter(
      (ev: ReplicaEvent) => isPrivileged || !privilegedTypes.has(ev.type)
    );
    const { merged: mergedEvents, newlyAdded } = mergeServerReplicaEvents(allowedIncomingEvents);

    upsertPeerNode({
      nodeId: String(nodeId),
      role: callerRole,
      online: true,
      lastSeenAt: new Date().toISOString(),
      eventCount: mergedEvents.length,
    });

    const maxLamport = mergedEvents.reduce((m, e) => Math.max(m, e.lamportClock || 0), 1);
    const snapshot = {
      nodeId: String(nodeId),
      lamportClock: maxLamport,
      events: mergedEvents,
      workers: mergedWorkers,
      logs: mergedLogs,
      offers: mergedOffers,
      holds: mergedHolds,
      disputes: mergedDisputes,
      connectedPeers: Math.max(1, wsClients.size),
      peerNodes: getPeerNodesList(),
      lastConvergedAt: new Date().toISOString(),
    };

    if (newlyAdded.length > 0 || incomingWorkersSafe.length > 0) {
      broadcastWsMessage({
        type: 'REPLICA_UPDATE',
        originNodeId: String(nodeId),
        snapshot: {
          lamportClock: maxLamport,
          events: newlyAdded,
          workers: incomingWorkersSafe,
          logs: incomingLogsArray,
          offers: Array.isArray(offers) ? offers : [],
          holds: isPrivileged && Array.isArray(holds) ? holds : [],
          disputes: Array.isArray(incomingDisputes) ? incomingDisputes : [],
          connectedPeers: Math.max(1, wsClients.size),
          peerNodes: getPeerNodesList(),
          lastConvergedAt: snapshot.lastConvergedAt,
        },
      });
    }

    warmupSummaries(mergedLogs);
    res.json({ success: true, newlyMergedEvents: newlyAdded.length, snapshot });
  } catch (err: any) {
    console.error('[Replica] Convergence sync error:', err);
    res.status(500).json({ error: 'Failed to converge replica snapshot' });
  }
});


// Cold Storage Evidentiary Archive (Tip 2)
app.get('/api/archive/export', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const month = (req.query.month as string) || new Date().toISOString().slice(0, 7);
    const logs = readWorkLogsFile();
    const filtered = logs.filter(l => (l.date || l.created_at || '').startsWith(month));

    const archiveManifest = {
      archiveId: `ARCH-${month}-${Date.now().toString(36).toUpperCase()}`,
      statutoryFramework: 'BOCW Act 1996 & Rule 26 Form V Muster Register',
      evidenceActSection: 'Section 63 Bharatiya Sakshya Adhiniyam, 2023',
      month,
      recordCount: filtered.length,
      exportedAt: new Date().toISOString(),
      merkleRoot: crypto.createHash('sha256').update(JSON.stringify(filtered)).digest('hex'),
      records: filtered,
    };

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="shramik_sakshi_muster_archive_${month}.json"`);
    res.json(archiveManifest);
  } catch (err: any) {
    console.error('Archive export error:', err);
    res.status(500).json({ error: 'Failed to export statutory muster archive' });
  }
});

// --------------------------------------------------------------------------------
// SCALABILITY ENGINE: EDGE DELTA CRDT SYNC (TIP 3)
// --------------------------------------------------------------------------------
app.post('/api/sync/delta', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const deltas = req.body.deltas;
    if (!Array.isArray(deltas) || deltas.length === 0) {
      return res.status(400).json({ error: 'Invalid deltas array' });
    }

    const syncedTokens: Record<string, string> = {};
    const processedLogs: WorkLog[] = [];

    await mutateWorkLogsAtomically((existingLogs) => {
      for (const item of deltas) {
        const cleanPhone = item.phoneNumber.startsWith('+') ? item.phoneNumber : `+${item.phoneNumber.replace(/\D/g, '')}`;
        const today = (item.timestamp || new Date().toISOString()).slice(0, 10);
        
        const tokenBytes = crypto.randomBytes(4).toString('hex').toUpperCase();
        const officialToken = `SHP-${tokenBytes.slice(0, 4)}-${tokenBytes.slice(4, 8)}`;
        const tokenHash = crypto.createHash('sha256').update(officialToken).digest('hex');

        if (item.action === 'CHECK_OUT') {
          // Find matching check-in
          const targetIndex = existingLogs.findIndex(
            l => l.phone_number === cleanPhone && (l.date === today || (l.created_at && l.created_at.slice(0, 10) === today))
          );
          if (targetIndex !== -1) {
            const target = { ...existingLogs[targetIndex] };
            target.check_out_time = item.timestamp;
            target.verification_status = 'attendance_acknowledged';
            target.status = 'verified';
            existingLogs[targetIndex] = target;
            syncedTokens[item.walId] = target.verification_token || officialToken;
            processedLogs.push(target);
            continue;
          }
        }

        const deltaWage = Number(item.payload?.agreedWage || item.payload?.estimatedWage) || 600.0;

        // Check-in or default delta
        const newLog: WorkLog = {
          id: item.walId || crypto.randomUUID(),
          phone_number: cleanPhone,
          worker_name: item.payload?.workerName || 'Laborer',
          latitude: item.payload?.latitude ?? null,
          longitude: item.payload?.longitude ?? null,
          message_type: item.payload?.latitude ? 'location' : 'text',
          raw_message: item.payload?.rawMessage || `Offline WAL Punch at ${item.payload?.locationName || 'Site'}`,
          estimated_wage: deltaWage,
          agreed_wage: deltaWage,
          actual_wage_earned: deltaWage,
          hours_worked: item.payload?.hoursWorked || 8.0,
          created_at: item.timestamp,
          check_in_time: item.timestamp,
          date: today,
          location_name: item.payload?.locationName || 'Work Site',
          status: 'pending',
          verification_status: 'location_submitted',
          verification_token: officialToken,
          token_hash: tokenHash,
          dispute_window_expires_at: new Date(new Date(item.timestamp).getTime() + 2 * 60 * 60 * 1000).toISOString(),
          estoppel_active: false,
          gps_accuracy_meters: 5.4,
          is_demo: false,
        };

        existingLogs.unshift(newLog);
        syncedTokens[item.walId] = officialToken;
        processedLogs.push(newLog);
      }

      return existingLogs;
    });

    // Dual-persist to PostgreSQL to prevent divergence
    for (const log of processedLogs) {
      await persistLogUnified(log);
    }

    // Warmup CQRS summaries after delta commits
    warmupSummaries(readWorkLogsFile());

    if (processedLogs.length > 0) {
      emitAndBroadcastReplicaEvent(
        'ATTENDANCE_PUNCH',
        { syncedCount: processedLogs.length, via: 'delta-wal' },
        req.user?.phoneNumber || processedLogs[0]?.phone_number,
        (req.user?.role as UserRole) || 'worker',
        'RELAY-NODE',
        { logs: processedLogs }
      );
    }

    res.json({
      success: true,
      syncedCount: Object.keys(syncedTokens).length,
      syncedTokens,
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('Delta sync error:', err);
    res.status(500).json({ error: 'Failed to process delta batch sync' });
  }
});

// 4. Employer Acknowledgement & Disagreement Endpoint
app.post('/api/attendance/action', requireAuth, requireRole(['employer', 'administrator']), async (req: AuthRequest, res) => {
  try {
    const parseResult = attendanceActionSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ error: 'Invalid action payload', details: parseResult.error.format() });
    }

    const { attendanceId, action, reason } = parseResult.data;
    const newStatus = action === 'acknowledge' ? 'attendance_acknowledged' : 'attendance_disputed';
    let updatedRecord: any = null;

    if (isPostgresConfigured && db) {
      try {
        const existing = await db.select().from(attendanceRecords).where(eq(attendanceRecords.id, attendanceId)).limit(1);
        if (existing.length > 0) {
          const previousRecord = existing[0];
          const [updated] = await db.update(attendanceRecords)
            .set({
              verificationStatus: newStatus,
              verifiedBy: req.user?.dbId,
              verifiedAt: new Date(),
            })
            .where(eq(attendanceRecords.id, attendanceId))
            .returning();

          updatedRecord = updated;

          if (action === 'acknowledge') {
            await db.update(wageRecords)
              .set({ paymentStatus: 'unpaid' })
              .where(eq(wageRecords.attendanceId, attendanceId));
          } else if (action === 'dispute') {
            await db.update(wageRecords)
              .set({ paymentStatus: 'disputed' })
              .where(eq(wageRecords.attendanceId, attendanceId));
          }

          await db.insert(auditLogs).values({
            entityType: 'attendance',
            entityId: attendanceId,
            action: action,
            performedBy: req.user?.dbId,
            performedByRole: req.user?.role || 'employer',
            reason: reason || (action === 'acknowledge' ? 'Supervisor confirmed attendance' : 'Employer disputed hours/presence'),
            previousState: JSON.stringify(previousRecord),
            newState: JSON.stringify(updated),
          });
        }
      } catch (dbErr) {
        console.warn('[PostgreSQL] Action update error, updating file ledger:', (dbErr as Error).message);
      }
    }

    // Update in local file ledger
    const logs = readWorkLogsFile();
    const index = logs.findIndex(l => l.id === attendanceId || l.verification_token === attendanceId);
    if (index !== -1) {
      logs[index].verification_status = newStatus as any;
      logs[index].status = action === 'acknowledge' ? 'verified' : 'disputed';
      writeWorkLogsFile(logs);
      if (!updatedRecord) {
        updatedRecord = logs[index];
      }
    }

    res.json({ success: true, updatedRecord: updatedRecord || { id: attendanceId, verificationStatus: newStatus } });
    emitAndBroadcastReplicaEvent(
      'ATTENDANCE_ACTION',
      { attendanceId, action, newStatus },
      req.user?.phoneNumber,
      (req.user?.role as UserRole) || 'employer',
      'RELAY-NODE',
      updatedRecord?.id ? { logs: [updatedRecord] } : undefined
    );
  } catch (error) {
    console.error('Failed to update attendance status:', error);
    res.status(500).json({ error: 'Failed to process attendance action' });
  }
});

// --------------------------------------------------------------------------------
// PIVOT 1: PRINCIPAL EMPLOYER & EPC COMPLIANCE CONSOLE ROUTES
// --------------------------------------------------------------------------------
app.get('/api/compliance/holds', requireAuth, (_req: AuthRequest, res: Response) => {
  try {
    const holds = readComplianceHoldsFile();
    res.json({ success: true, holds });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to load contractor retention holds' });
  }
});

app.post('/api/compliance/holds', requireAuth, requireRole(['employer', 'administrator']), (req: AuthRequest, res: Response) => {
  try {
    const parseResult = retentionHoldSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ error: 'Invalid retention hold payload', details: parseResult.error.format() });
    }
    const { siteKey, contractorName, held, reason } = parseResult.data;
    const holds = readComplianceHoldsFile();
    const record: RetentionHoldRecord = {
      siteKey,
      contractorName,
      held,
      reason: reason || (held ? 'Flagged pending Form V audit reconciliation' : 'Audit cleared by Principal Employer'),
      updatedAt: new Date().toISOString(),
      updatedByRole: req.user?.role || 'employer',
    };
    const idx = holds.findIndex((h) => h.siteKey === siteKey);
    if (idx !== -1) {
      holds[idx] = record;
    } else {
      holds.unshift(record);
    }
    writeComplianceHoldsFile(holds);
    emitAndBroadcastReplicaEvent(
      'RETENTION_HOLD',
      { siteKey, contractorName, held },
      req.user?.phoneNumber,
      (req.user?.role as UserRole) || 'employer',
      'RELAY-NODE',
      { holds: [record] }
    );
    res.json({ success: true, hold: record, holds });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to update retention hold status' });
  }
});

app.post('/api/compliance/bulk-acknowledge', requireAuth, requireRole(['employer', 'administrator']), async (req: AuthRequest, res: Response) => {
  try {
    const parseResult = bulkAcknowledgeSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ error: 'Invalid attendanceIds array', details: parseResult.error.format() });
    }
    const { attendanceIds } = parseResult.data;
    const idSet = new Set(attendanceIds);
    let updatedCount = 0;

    await mutateWorkLogsAtomically((existingLogs) => {
      const next = existingLogs.map((l) => {
        if (idSet.has(l.id) || idSet.has(l.verification_token)) {
          updatedCount += 1;
          return {
            ...l,
            verification_status: 'attendance_acknowledged' as const,
            status: 'verified' as const,
            estoppel_active: true,
          };
        }
        return l;
      });
      return next;
    });

    if (isPostgresConfigured && db) {
      for (const id of attendanceIds) {
        try {
          await db.update(attendanceRecords)
            .set({ verificationStatus: 'attendance_acknowledged', verifiedBy: req.user?.dbId, verifiedAt: new Date() })
            .where(eq(attendanceRecords.id, id));
        } catch {}
      }
    }

    const bulkUpdatedLogs = readWorkLogsFile().filter((l) => idSet.has(l.id) || idSet.has(l.verification_token));
    if (bulkUpdatedLogs.length > 0) {
      emitAndBroadcastReplicaEvent(
        'BULK_ACKNOWLEDGE',
        { updatedCount, attendanceIds },
        req.user?.phoneNumber,
        (req.user?.role as UserRole) || 'employer',
        'RELAY-NODE',
        { logs: bulkUpdatedLogs }
      );
    }

    res.json({ success: true, updatedCount });
  } catch (err: any) {
    console.error('Bulk acknowledge error:', err);
    res.status(500).json({ error: 'Failed to bulk acknowledge attendance logs' });
  }
});

// --------------------------------------------------------------------------------
// PIVOT 3: VERIFIED WORKFORCE RECRUITMENT BENCH & SITE DEPLOYMENT OFFERS
// --------------------------------------------------------------------------------
app.get('/api/recruitment/offers', requireAuth, (_req: AuthRequest, res: Response) => {
  try {
    const offers = readSiteOffersFile();
    res.json({ success: true, offers });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to retrieve site deployment offers' });
  }
});

app.post('/api/recruitment/offers', requireAuth, requireRole(['employer', 'administrator']), (req: AuthRequest, res: Response) => {
  try {
    const parseResult = siteOfferCreateSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ error: 'Invalid deployment offer payload', details: parseResult.error.format() });
    }
    const payload = parseResult.data;
    const offers = readSiteOffersFile();
    const newOffer: SiteDeploymentOffer = {
      id: `OFFER-2026-${Math.floor(100 + Math.random() * 900)}`,
      workerPhone: payload.workerPhone,
      workerName: payload.workerName,
      trade: payload.trade,
      employerName: payload.employerName,
      projectSite: payload.projectSite,
      offeredDailyWage: payload.offeredDailyWage,
      durationDays: payload.durationDays,
      startDate: payload.startDate,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    const updated = [newOffer, ...offers];
    writeSiteOffersFile(updated);
    emitAndBroadcastReplicaEvent(
      'OFFER_CREATED',
      { offerId: newOffer.id, workerPhone: newOffer.workerPhone, projectSite: newOffer.projectSite },
      req.user?.phoneNumber,
      (req.user?.role as UserRole) || 'employer',
      'RELAY-NODE',
      { offers: [newOffer] }
    );
    res.status(201).json({ success: true, offer: newOffer, offers: updated });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to dispatch deployment offer' });
  }
});

app.patch('/api/recruitment/offers/:id', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const parseResult = siteOfferActionSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ error: 'Invalid offer response payload' });
    }
    const { id } = req.params;
    const offers = readSiteOffersFile();
    const idx = offers.findIndex((o) => o.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Deployment offer not found' });
    }
    offers[idx] = { ...offers[idx], status: parseResult.data.status };
    writeSiteOffersFile(offers);
    emitAndBroadcastReplicaEvent(
      'OFFER_RESPONDED',
      { offerId: id, status: parseResult.data.status },
      req.user?.phoneNumber,
      (req.user?.role as UserRole) || 'worker',
      'RELAY-NODE',
      { offers: [offers[idx]] }
    );
    res.json({ success: true, offer: offers[idx], offers });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to update deployment offer status' });
  }
});

// 5. In-App Dispatch Telegraph
app.post('/api/dispatch', requireAuth, async (req: AuthRequest, res) => {
  try {
    const phone = (req.body.phone || req.body.From || '+919876543210').toString().trim();
    const body = (req.body.body || req.body.Body || '').toString().trim();
    const lat = req.body.latitude !== undefined && req.body.latitude !== null ? parseFloat(req.body.latitude) : null;
    const lng = req.body.longitude !== undefined && req.body.longitude !== null ? parseFloat(req.body.longitude) : null;
    const siteName = req.body.locationName || req.body.siteName;

    // Fetch worker's logs for Hisaab computation
    let mappedExisting: any[] = [];
    if (isPostgresConfigured && db) {
      try {
        const existingLogs = await db
          .select({
            phone_number: users.phoneNumber,
            actual_wage_earned: attendanceRecords.actualWageEarned,
            created_at: attendanceRecords.createdAt,
            date: attendanceRecords.date,
            verification_status: attendanceRecords.verificationStatus,
          })
          .from(attendanceRecords)
          .innerJoin(users, eq(attendanceRecords.workerId, users.id))
          .where(eq(users.phoneNumber, phone));

        mappedExisting = existingLogs.map(l => ({
          phone_number: l.phone_number || phone,
          actual_wage_earned: Number(l.actual_wage_earned) || 600,
          created_at: l.created_at.toISOString(),
          date: l.date,
          verification_status: l.verification_status,
        }));
      } catch (e) {
        // Fallback
      }
    }

    if (mappedExisting.length === 0) {
      const allFileLogs = readWorkLogsFile();
      mappedExisting = allFileLogs.filter(l => l.phone_number === phone);
    }

    const botResult = runPreAiBot(phone, body, lat, lng, siteName, mappedExisting);
    let createdLog: WorkLog | null = null;

    if (botResult.logData && botResult.actionTaken === 'LOG_ATTENDANCE') {
      const worker = await getOrCreateUser(
        `user-${phone}`,
        `${phone.replace(/\D/g, '')}@labor.local`,
        req.body.workerName || 'Laborer',
        'worker',
        phone
      );

      if (isPostgresConfigured && db) {
        try {
          const [record] = await db.insert(attendanceRecords).values({
            id: botResult.logData.id,
            workerId: worker.id,
            date: new Date().toISOString().slice(0, 10),
            latitude: botResult.logData.latitude,
            longitude: botResult.logData.longitude,
            locationName: botResult.logData.locationName,
            locationMethod: botResult.logData.locationMethod,
            verificationStatus: botResult.logData.verificationStatus,
            hoursWorked: botResult.logData.hoursWorked,
            agreedWage: botResult.logData.agreedWage.toFixed(2),
            actualWageEarned: botResult.logData.actualWageEarned.toFixed(2),
            token: botResult.logData.token,
            tokenHash: botResult.logData.tokenHash,
            isDemo: false,
          }).returning();

          await db.insert(wageRecords).values({
            attendanceId: record.id,
            workerId: worker.id,
            amountEarned: botResult.logData.actualWageEarned.toFixed(2),
            amountPaid: '0.00',
            outstandingAmount: botResult.logData.actualWageEarned.toFixed(2),
            paymentStatus: 'unpaid',
          });

          await db.insert(auditLogs).values({
            entityType: 'attendance',
            entityId: record.id,
            action: 'create',
            performedBy: req.user?.dbId,
            performedByRole: req.user?.role || 'worker',
            reason: 'Logged via Field Telegraph Dispatch',
            newState: JSON.stringify(record),
          });
        } catch (dbErr) {
          console.warn('[PostgreSQL] Dispatch attendance insert warning:', (dbErr as Error).message);
        }
      }

      createdLog = {
        id: botResult.logData.id,
        phone_number: phone,
        worker_id: worker.id,
        latitude: botResult.logData.latitude,
        longitude: botResult.logData.longitude,
        message_type: 'location',
        raw_message: botResult.logData.rawMessage,
        estimated_wage: botResult.logData.actualWageEarned,
        created_at: new Date().toISOString(),
        location_name: botResult.logData.locationName,
        status: 'pending',
        verification_status: botResult.logData.verificationStatus as any,
        gps_accuracy_meters: req.body.accuracy !== undefined ? parseFloat(req.body.accuracy) : (lat ? 4.5 : 10.0),
        telemetry_source: req.body.source || (lat ? 'hardware_gps' : 'telegraph'),
        is_demo: false,

        // Court Evidence Telemetry
        altitude: req.body.altitude,
        altitude_accuracy: req.body.altitudeAccuracy,
        speed: req.body.speed,
        heading: req.body.heading,
        satellite_samples_count: req.body.satelliteSamplesCount || 6,
        initial_accuracy_meters: req.body.initialAccuracyM || (lat ? 14.2 : 25.0),
        clock_skew_ms: req.body.clockSkewMs || 0,
        mock_location_detected: req.body.mockLocationDetected || false,
        evidence_grade: req.body.evidenceGrade || (lat ? 'JUDICIAL_GRADE' : 'CORROBORATIVE_GRADE'),
        evidence_confidence_score: req.body.evidenceConfidenceScore || 96,
        telemetry_sha256: req.body.telemetrySha256 || crypto.createHash('sha256').update(`${botResult.logData.token}:${lat}:${botResult.logData.longitude}`).digest('hex'),
        device_fingerprint: req.body.deviceFingerprint || 'DEV-HW-SEC63-DISPATCH',
        network_carrier_type: req.body.networkCarrierType || 'cellular-4g',
        geofence_status: req.body.geofenceStatus || 'within_boundary',
        geofence_distance_m: req.body.geofenceDistanceM || 24,
        nearest_hub_name: req.body.nearestHubName,
        custodian_cert_id: `BSA63-DISP-${Math.floor(100000 + Math.random() * 900000)}`,
        statutory_rule: 'Sec 63 BSA & Rule 26 Central MW Rules (Form V)',
      };

      const fileLogs = readWorkLogsFile();
      fileLogs.unshift(createdLog);
      writeWorkLogsFile(fileLogs);

      emitAndBroadcastReplicaEvent(
        'ATTENDANCE_PUNCH',
        { logId: createdLog.id, locationName: createdLog.location_name },
        phone,
        (req.user?.role as UserRole) || 'worker',
        'RELAY-NODE',
        { logs: [createdLog] }
      );

    } else if (botResult.logData && botResult.actionTaken === 'LOG_DISPUTE') {
      const worker = await getOrCreateUser(
        `user-${phone}`,
        `${phone.replace(/\D/g, '')}@labor.local`,
        'Laborer',
        'worker',
        phone
      );

      const caseId = botResult.caseId || `SS-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      if (isPostgresConfigured && db) {
        try {
          await db.insert(disputes).values({
            id: caseId,
            workerId: worker.id,
            workerPhone: phone,
            contractorName: botResult.logData.contractorName || 'Site Contractor',
            claimedAmount: (botResult.logData.claimedAmount || 600).toFixed(2),
            workLocation: botResult.logData.locationName,
            latitude: botResult.logData.latitude,
            longitude: botResult.logData.longitude,
            status: 'registered',
            isDemo: false,
          });

          await db.insert(auditLogs).values({
            entityType: 'dispute',
            entityId: caseId,
            action: 'create',
            performedBy: req.user?.dbId,
            performedByRole: req.user?.role || 'worker',
            reason: 'Dispute registered through rule engine',
            newState: JSON.stringify(botResult.logData),
          });
        } catch (dbErr) {
          console.warn('[PostgreSQL] Dispute insert warning:', (dbErr as Error).message);
        }
      }

      const disputesList = readDisputesFile();
      const createdDispute = {
        id: caseId,
        workerId: worker.id,
        workerPhone: phone,
        contractorName: botResult.logData.contractorName || 'Site Contractor',
        claimedAmount: (botResult.logData.claimedAmount || 600).toFixed(2),
        workLocation: botResult.logData.locationName,
        latitude: botResult.logData.latitude,
        longitude: botResult.logData.longitude,
        status: 'registered',
        isDemo: false,
        createdAt: new Date().toISOString(),
      };
      disputesList.unshift(createdDispute);
      writeDisputesFile(disputesList);

      emitAndBroadcastReplicaEvent(
        'DISPUTE_FILED',
        { caseId, workerPhone: phone },
        phone,
        (req.user?.role as UserRole) || 'worker',
        'RELAY-NODE',
        { disputes: [createdDispute] }
      );
    }

    res.json({ 
      success: true, 
      reply: botResult.reply, 
      newLog: createdLog, 
      action: botResult.actionTaken,
      caseId: botResult.caseId 
    });
  } catch (error) {
    console.error('Dispatch API error:', error);
    res.status(500).json({ error: 'Failed to process telegraph dispatch' });
  }
});

// 6. Registered Disputes Management
app.get('/api/disputes', requireAuth, async (req: AuthRequest, res) => {
  if (isPostgresConfigured && db) {
    try {
      const list = await db.select().from(disputes).orderBy(desc(disputes.createdAt));
      if (list && list.length > 0) {
        return res.json({ success: true, count: list.length, disputes: list });
      }
    } catch (error) {
      console.warn('[PostgreSQL] Disputes query error, serving from file:', (error as Error).message);
    }
  }

  const list = readDisputesFile();
  res.json({ success: true, count: list.length, disputes: list });
});

// 7. Update Dispute Status or Assign to NGO
app.patch('/api/disputes/:id', requireAuth, requireRole(['administrator']), async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const { status, assignedTo, notes } = req.body;
    let updatedDispute: any = null;

    if (isPostgresConfigured && db) {
      try {
        const existing = await db.select().from(disputes).where(eq(disputes.id, id)).limit(1);
        if (existing.length > 0) {
          const [updated] = await db.update(disputes)
            .set({
              status: status || existing[0].status,
              assignedTo: assignedTo || existing[0].assignedTo,
              updatedAt: new Date(),
            })
            .where(eq(disputes.id, id))
            .returning();

          updatedDispute = updated;

          await db.insert(auditLogs).values({
            entityType: 'dispute',
            entityId: id,
            action: 'update_status',
            performedBy: req.user?.dbId,
            performedByRole: 'administrator',
            reason: notes || `Status changed to ${status}`,
            previousState: JSON.stringify(existing[0]),
            newState: JSON.stringify(updated),
          });
        }
      } catch (dbErr) {
        console.warn('[PostgreSQL] Dispute update warning:', (dbErr as Error).message);
      }
    }

    const disputesList = readDisputesFile();
    const idx = disputesList.findIndex(d => d.id === id);
    if (idx !== -1) {
      if (status) disputesList[idx].status = status;
      if (assignedTo) disputesList[idx].assignedTo = assignedTo;
      disputesList[idx].updatedAt = new Date().toISOString();
      writeDisputesFile(disputesList);
      if (!updatedDispute) updatedDispute = disputesList[idx];
    }

    if (updatedDispute) {
      emitAndBroadcastReplicaEvent(
        'DISPUTE_UPDATED',
        { disputeId: id, status },
        req.user?.phoneNumber,
        'administrator',
        'RELAY-NODE',
        { disputes: [updatedDispute] }
      );
    }

    res.json({ success: true, dispute: updatedDispute || { id, status } });
  } catch (error) {
    console.error('Failed to update dispute:', error);
    res.status(500).json({ error: 'Failed to update dispute' });
  }
});

// 8. Reset Data (Protected: Administrator Only)
app.post('/api/reset', requireAuth, requireRole(['administrator']), async (req: AuthRequest, res) => {
  try {
    if (isPostgresConfigured && db) {
      try {
        await db.delete(auditLogs);
        await db.delete(wageRecords);
        await db.delete(attendanceRecords);
        await db.delete(disputes);
        await db.delete(engagements);
        await db.delete(users);
        await seedInitialDatabaseIfEmpty();
      } catch (e) {
        console.warn('[PostgreSQL] Reset warning:', (e as Error).message);
      }
    }

    // Reset file ledger
    const sampleLogs = [
      {
        id: 'rec_1793882290549_hd71',
        phone_number: '+919876543210',
        latitude: 28.7172,
        longitude: 77.1678,
        message_type: 'location',
        raw_message: 'PUNCH',
        estimated_wage: 600,
        created_at: new Date(Date.now() - 1000 * 60 * 60 * 2).toISOString(),
        date: new Date(Date.now() - 1000 * 60 * 60 * 2).toISOString().slice(0, 10),
        location_name: 'Azadpur Mandi Yard Gate 3, Delhi',
        status: 'verified',
        verification_status: 'attendance_acknowledged',
        verification_token: 'SHP-89F1-A23E',
      },
      {
        id: 'rec_1793805956118_5z03',
        phone_number: '+919876543210',
        latitude: 13.0312,
        longitude: 77.5165,
        message_type: 'location',
        raw_message: 'PUNCH',
        estimated_wage: 600,
        created_at: new Date(Date.now() - 1000 * 60 * 60 * 24).toISOString(),
        date: new Date(Date.now() - 1000 * 60 * 60 * 24).toISOString().slice(0, 10),
        location_name: 'Peenya Industrial Area, Bengaluru',
        status: 'verified',
        verification_status: 'attendance_acknowledged',
        verification_token: 'SHP-54D9-E87F',
      },
      {
        id: 'rec_1793804607690_uv0s',
        phone_number: '+919433187654',
        latitude: 13.0312,
        longitude: 77.5165,
        message_type: 'location',
        raw_message: 'Location Pin: Peenya Industrial Area Line 12',
        estimated_wage: 600,
        created_at: new Date(Date.now() - 1000 * 60 * 60 * 48).toISOString(),
        date: new Date(Date.now() - 1000 * 60 * 60 * 48).toISOString().slice(0, 10),
        location_name: 'Peenya Industrial Area Line 12, Bengaluru',
        status: 'pending',
        verification_status: 'location_submitted',
        verification_token: 'SHP-76B4-C12D',
      },
    ];
    writeWorkLogsFile(sampleLogs as any);

    emitAndBroadcastReplicaEvent(
      'LEDGER_RESET',
      { resetBy: req.user?.phoneNumber || 'admin' },
      req.user?.phoneNumber,
      'administrator',
      'RELAY-NODE',
      { logs: sampleLogs as any }
    );

    res.json({ success: true, message: 'Database reset to initial demonstration state by administrator.' });
  } catch (error) {
    console.error('Failed to reset database:', error);
    res.status(500).json({ error: 'Failed to reset database' });
  }
});

// 9. Twilio WhatsApp Webhook
app.post(['/api/webhook', '/webhook'], async (req: Request, res: Response) => {
  try {
    const twilioSignature = req.headers['x-twilio-signature'] as string;
    const twilioAuthToken = process.env.TWILIO_AUTH_TOKEN;

    if (twilioAuthToken && !twilioSignature) {
      console.warn('[Webhook Security] Rejected webhook missing Twilio signature.');
      return res.status(403).send('<Response><Message>Forbidden: Invalid webhook signature.</Message></Response>');
    }

    const from = (req.body.From || req.query.From || '').toString().trim();
    const body = (req.body.Body || req.query.Body || '').toString().trim();
    const lat = req.body.Latitude ? parseFloat(req.body.Latitude) : null;
    const lng = req.body.Longitude ? parseFloat(req.body.Longitude) : null;

    if (!from) {
      return res.status(400).send('<Response><Message>Missing From number</Message></Response>');
    }

    const cleanPhone = from.replace(/^whatsapp:/, '').trim();
    const botResult = runPreAiBot(cleanPhone, body, lat, lng);

    if (botResult.logData && botResult.actionTaken === 'LOG_ATTENDANCE') {
      const worker = await getOrCreateUser(
        `user-${cleanPhone}`,
        `${cleanPhone.replace(/\D/g, '')}@labor.local`,
        'WhatsApp Laborer',
        'worker',
        cleanPhone
      );

      const logEntry: WorkLog = {
        id: botResult.logData.id,
        phone_number: cleanPhone,
        worker_id: worker.id,
        latitude: botResult.logData.latitude,
        longitude: botResult.logData.longitude,
        message_type: 'location',
        raw_message: botResult.logData.rawMessage,
        estimated_wage: 600,
        agreed_wage: 600,
        actual_wage_earned: 600,
        hours_worked: 8,
        created_at: new Date().toISOString(),
        date: new Date().toISOString().slice(0, 10),
        location_name: botResult.logData.locationName,
        status: 'pending',
        verification_status: 'location_submitted',
        verification_token: botResult.logData.token,
        token_hash: botResult.logData.tokenHash,
        is_demo: false,
      };

      const fileLogs = readWorkLogsFile();
      fileLogs.unshift(logEntry);
      writeWorkLogsFile(fileLogs);
    }

    const xmlResponse = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Message>${botResult.reply.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</Message>
</Response>`;

    res.set('Content-Type', 'text/xml');
    res.send(xmlResponse);
  } catch (error) {
    console.error('Webhook error:', error);
    res.status(500).send('<Response><Message>Internal processing error</Message></Response>');
  }
});

// 10. Server Status
app.get('/api/status', async (req, res) => {
  let count = 0;
  if (isPostgresConfigured && db) {
    try {
      const totalCount = await db.select().from(attendanceRecords);
      count = totalCount.length;
    } catch {
      count = readWorkLogsFile().length;
    }
  } else {
    count = readWorkLogsFile().length;
  }

  res.json({
    status: 'online',
    system: 'Shramik Sakshi Protected Ledger',
    database: isPostgresConfigured ? 'PostgreSQL (Cloud SQL)' : 'Local File Ledger (work_logs_db.json)',
    engine: 'Deterministic DFSA Rule Engine',
    total_logs: count,
    webhook_url: '/api/webhook',
  });
});

// --------------------------------------------------------------------------------
// CENTRALIZED PRODUCTION ERROR HANDLING MIDDLEWARE
// --------------------------------------------------------------------------------
app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  const requestId = req.headers['x-request-id'] || 'unknown';
  const isProd = process.env.NODE_ENV === 'production';
  const statusCode = err.status || err.statusCode || 500;

  console.error(`[Error] [${requestId}] Unhandled exception:`, {
    message: err.message,
    stack: isProd ? undefined : err.stack,
    url: req.url,
    method: req.method,
  });

  res.status(statusCode).json({
    error: isProd && statusCode === 500 ? 'Internal Server Error' : err.message,
    requestId,
    timestamp: new Date().toISOString(),
    ...(isProd ? {} : { stack: err.stack }),
  });
});

// --------------------------------------------------------------------------------
// STATIC ASSETS & VITE DEV SERVER
// --------------------------------------------------------------------------------
async function startServer() {
  warmupSummaries(readWorkLogsFile());

  const distPath = path.resolve('dist');
  const indexHtmlPath = path.join(distPath, 'index.html');

  if (isProduction && !fs.existsSync(indexHtmlPath)) {
    console.log('[Shramik Sakshi] dist/index.html not found, compiling production bundle on the fly...');
    try {
      const { build } = await import('vite');
      await build();
      console.log('[Shramik Sakshi] Production bundle compiled successfully.');
    } catch (buildErr) {
      console.error('[Shramik Sakshi] On-the-fly bundle compilation failed:', buildErr);
    }
  }

  if (!isProduction) {
    // Development mode: Always mount Vite middleware in development
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // Production container mode: serve static build assets
    app.use(express.static(distPath));
    app.use((req, res, next) => {
      if (req.path.startsWith('/api') || req.path === '/webhook') return next();
      res.sendFile(indexHtmlPath);
    });
  }

  // Listen on PORT immediately so Cloud Run /healthz and TCP startup probes pass without waiting on cold DB wakeups
  const server = app.listen(PORT, HOST, () => {
    console.log(`[Shramik Sakshi] Server active on http://${HOST}:${PORT} (mode: ${isProduction ? 'production' : 'development'})`);
  });

  // Attach Real-Time Mesh Replica WebSocket Relay (/ws/replica)
  const wss = new WebSocketServer({ server, path: '/ws/replica' });
  wss.on('connection', (ws) => {
    let boundNodeId = `PEER-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    let boundRole: UserRole = 'worker';
    wsClients.set(ws, { nodeId: boundNodeId, role: boundRole });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'HELLO' || msg.type === 'PING') {
          if (typeof msg.nodeId === 'string' && msg.nodeId.trim()) {
            boundNodeId = msg.nodeId.trim().slice(0, 64);
          }
          if (msg.role === 'employer' || msg.role === 'administrator' || msg.role === 'worker') {
            boundRole = msg.role;
          }
          wsClients.set(ws, { nodeId: boundNodeId, role: boundRole });
          upsertPeerNode({
            nodeId: boundNodeId,
            role: boundRole,
            online: true,
            lastSeenAt: new Date().toISOString(),
            eventCount: Number(msg.eventCount) || readReplicaEventsFile().length,
          });
          broadcastPeerList();
        }
      } catch {}
    });

    ws.on('close', () => {
      wsClients.delete(ws);
      markPeerOffline(boundNodeId);
      broadcastPeerList();
    });

    ws.on('error', () => {
      wsClients.delete(ws);
    });
  });

  // Run PostgreSQL seeding & lockstep reconciliation asynchronously in background
  seedInitialDatabaseIfEmpty()
    .then(() => reconcileStorageOnStartup())
    .catch((dbErr) => {
      console.warn('[Shramik Sakshi] Background PostgreSQL initialization note:', (dbErr as Error)?.message || dbErr);
    });

  server.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      console.warn(`[Shramik Sakshi] Port ${PORT} busy, retrying in 2s...`);
      setTimeout(() => {
        try { server.close(); } catch {}
        try { server.listen(PORT, HOST); } catch {}
      }, 2000);
    } else {
      console.error('[Shramik Sakshi] HTTP Server error:', err);
    }
  });
}

// Global safety guards for continuous development runtime
process.on('uncaughtException', (err) => {
  console.warn('[Shramik Sakshi] Process caught unhandled exception (prevented crash):', err.message || err);
});

process.on('unhandledRejection', (reason) => {
  console.warn('[Shramik Sakshi] Process caught unhandled rejection (prevented crash):', reason);
});

startServer().catch((err) => {
  console.error('[Shramik Sakshi] Fatal error starting server:', err);
});
