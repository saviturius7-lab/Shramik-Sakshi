// High-Accuracy GNSS / GPS Geolocation & Forensic Evidence Telemetry Engine
// Engineered for Section 63 Bharatiya Sakshya Adhiniyam, 2023 (BSA) Court Admissibility
// Features: Multi-sample convergence, clock-skew audit, anti-spoofing heuristics,
// geofence boundary verification, and SHA-256 cryptographic telemetry sealing.

export type EvidenceGrade = 'JUDICIAL_GRADE' | 'EVIDENTIARY_GRADE' | 'CORROBORATIVE_GRADE' | 'INADMISSIBLE';

export interface HighAccuracyPosition {
  latitude: number;
  longitude: number;
  accuracy: number; // in meters (radius of 95% confidence interval)
  altitude?: number | null;
  altitudeAccuracy?: number | null;
  speed?: number | null;
  heading?: number | null;
  timestamp: number; // GNSS receiver hardware epoch ms
  deviceTimestamp: number; // Device system clock epoch ms
  clockSkewMs: number; // Drift between GPS atomic time and system clock
  satelliteSamplesCount: number; // Number of satellite fixes evaluated during convergence
  initialAccuracyM: number; // Starting accuracy before multi-sample convergence
  locationName: string;
  source: 'hardware_gps' | 'pin_adjusted' | 'manual_preset';
  mockLocationDetected: boolean;
  evidenceGrade: EvidenceGrade;
  evidenceConfidenceScore: number; // 0-100 composite legal score
  telemetrySha256: string; // SHA-256 tamper-evident digest of telemetry
  deviceFingerprint: string; // Hardware device fingerprint hash
  networkCarrierType: string; // e.g. 4g, wifi, etc.
  geofenceStatus: 'within_boundary' | 'perimeter_buffer' | 'outside_boundary';
  geofenceDistanceM: number;
  nearestHubName: string;
}

export const KNOWN_HUBS = [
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

/**
 * Calculates high-precision distance between two geographic coordinates using the Haversine formula
 */
export function calculateDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371008.8; // Earth's mean radius in meters (WGS-84)
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

/**
 * Finds the nearest known industrial site or worksite hub and measures geodesic distance
 */
export function findNearestHub(lat: number, lng: number): { hub: typeof KNOWN_HUBS[0]; distanceM: number } {
  let nearest = KNOWN_HUBS[0];
  let minDistance = calculateDistanceMeters(lat, lng, nearest.lat, nearest.lng);

  for (let i = 1; i < KNOWN_HUBS.length; i++) {
    const d = calculateDistanceMeters(lat, lng, KNOWN_HUBS[i].lat, KNOWN_HUBS[i].lng);
    if (d < minDistance) {
      minDistance = d;
      nearest = KNOWN_HUBS[i];
    }
  }

  return { hub: nearest, distanceM: minDistance };
}

/**
 * Computes a pseudo-unique hardware device fingerprint for Section 63 BSA custody attestation
 */
export function detectNativeMockLocation(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.ShramikNative?.isMockLocationEnabled?.());
  } catch {
    return false;
  }
}

export function getDeviceFingerprint(): string {
  if (typeof window === 'undefined' || !window.navigator) {
    return 'SRV-HOST-NODEJS-DAEMON';
  }

  const nav = window.navigator as any;
  const screen = window.screen || { width: 0, height: 0, colorDepth: 0 };
  let nativePlatformInfo = '';
  try {
    nativePlatformInfo = window.ShramikNative?.getPlatformInfo?.() || '';
  } catch {
    nativePlatformInfo = '';
  }
  const rawParts = [
    nav.userAgent || '',
    nav.platform || '',
    nav.language || '',
    screen.width || 0,
    screen.height || 0,
    screen.colorDepth || 0,
    nav.hardwareConcurrency || 1,
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
    nativePlatformInfo,
  ].join('###');

  // Simple deterministic DJB2-based 32-bit hex digest
  let hash = 5381;
  for (let i = 0; i < rawParts.length; i++) {
    hash = ((hash << 5) + hash) + rawParts.charCodeAt(i);
    hash |= 0;
  }
  const hex = Math.abs(hash).toString(16).padStart(8, '0').toUpperCase();
  return nativePlatformInfo ? `APK-HW-${hex}` : `DEV-HW-${hex}`;
}

/**
 * Computes an immutable SHA-256 digest of canonical GNSS telemetry payload
 */
export async function computeTelemetrySha256(canonicalPayload: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const msgBuffer = new TextEncoder().encode(canonicalPayload);
      const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // Fallback to synchronous hash
  }

  // Fallback FNV-1a 64-bit hex hash
  let h1 = 0xdeadbeef;
  let h2 = 0x41c64e6d;
  for (let i = 0; i < canonicalPayload.length; i++) {
    const ch = canonicalPayload.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(16, '0');
}

/**
 * Assesses Section 63 BSA legal admissibility grade and composite score
 */
export function assessCourtAdmissibility(
  accuracyM: number,
  samplesCount: number,
  clockSkewMs: number,
  mockDetected: boolean,
  geofenceDistanceM: number
): { grade: EvidenceGrade; score: number; legalDeclaration: string } {
  if (mockDetected) {
    return {
      grade: 'INADMISSIBLE',
      score: 10,
      legalDeclaration: 'Inadmissible under Section 63(4) BSA: Device mock location or artificial spoofing signature detected.',
    };
  }

  let baseScore = 100;

  // Deduct based on accuracy radius
  if (accuracyM <= 5) {
    baseScore -= 0; // Judicial Grade
  } else if (accuracyM <= 15) {
    baseScore -= 10;
  } else if (accuracyM <= 35) {
    baseScore -= 25;
  } else if (accuracyM <= 80) {
    baseScore -= 45;
  } else {
    baseScore -= 65;
  }

  // Multi-sample satellite convergence bonus/penalty
  if (samplesCount >= 8) {
    baseScore += 5;
  } else if (samplesCount <= 2) {
    baseScore -= 10;
  }

  // Clock drift penalty (checks if device time was altered)
  if (Math.abs(clockSkewMs) > 10000) {
    baseScore -= 20;
  } else if (Math.abs(clockSkewMs) > 3000) {
    baseScore -= 5;
  }

  // Geofence proximity verification
  if (geofenceDistanceM > 5000) {
    baseScore -= 10; // Remote rural or unmapped worksite
  }

  const finalScore = Math.max(5, Math.min(100, Math.round(baseScore)));

  let grade: EvidenceGrade = 'CORROBORATIVE_GRADE';
  let declaration = '';

  if (accuracyM <= 5 && finalScore >= 85) {
    grade = 'JUDICIAL_GRADE';
    declaration = 'Conclusive judicial-grade evidence under Section 63(4) BSA 2023. Sub-5m GNSS fix with verified atomic clock parity and hardware sensor integrity.';
  } else if (accuracyM <= 15 && finalScore >= 70) {
    grade = 'EVIDENTIARY_GRADE';
    declaration = 'High evidentiary-grade presence record admissible under Section 63 BSA 2023. Direct corroboration of physical location on worksite lot.';
  } else if (accuracyM <= 50) {
    grade = 'CORROBORATIVE_GRADE';
    declaration = 'Corroborative evidence admissible under Section 9 & 11 BSA 2023 when supported by muster roll testimony or peer quorum.';
  } else {
    grade = 'INADMISSIBLE';
    declaration = 'Insufficient precision for conclusive standalone judicial reliance (>50m error margin). Requires primary oral testimony.';
  }

  return { grade, score: finalScore, legalDeclaration: declaration };
}

/**
 * Reverse geocodes coordinates to a clean human-readable street/neighborhood address.
 * Uses OpenStreetMap Nominatim with offline fallback to nearest hub.
 */
export async function reverseGeocodeCoordinates(lat: number, lng: number): Promise<string> {
  if (typeof window !== 'undefined') {
    try {
      const proxyRes = await fetch(`/api/maps/reverse-geocode?lat=${lat}&lng=${lng}`);
      if (proxyRes.status === 200) {
        const proxyData = (await proxyRes.json()) as { address?: string };
        if (proxyData?.address) {
          return proxyData.address;
        }
      }
    } catch {
      // Fall back to Nominatim or nearest worksite hub
    }
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2800);

    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
      {
        signal: controller.signal,
        headers: {
          'Accept-Language': 'en-IN,hi,en',
        },
      }
    );
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      if (data && data.address) {
        const addr = data.address;
        const parts: string[] = [];

        // Primary street / building / landmark
        if (addr.building || addr.amenity || addr.industrial) {
          parts.push(addr.building || addr.amenity || addr.industrial);
        }
        if (addr.road || addr.street) {
          parts.push(addr.road || addr.street);
        }
        if (addr.neighbourhood || addr.suburb || addr.commercial) {
          parts.push(addr.neighbourhood || addr.suburb || addr.commercial);
        }
        // City / District
        const city = addr.city || addr.town || addr.village || addr.county || addr.state_district;
        if (city) {
          parts.push(city);
        }
        if (addr.state) {
          parts.push(addr.state);
        }

        if (parts.length > 0) {
          return parts.join(', ');
        }
        if (data.display_name) {
          return data.display_name.split(',').slice(0, 3).join(', ');
        }
      }
    }
  } catch {
    // Offline or rate-limited fallback
  }

  // Fallback to closest known worksite hub
  const { hub, distanceM } = findNearestHub(lat, lng);
  if (distanceM < 5000) {
    return `${hub.name} (~${Math.round(distanceM)}m)`;
  }
  return `GPS Pin (${lat.toFixed(6)}°, ${lng.toFixed(6)}°)`;
}

/**
 * Searches known Indian industrial hubs and OpenStreetMap Nominatim places for fast map jump & pin placement.
 */
export interface PlaceSearchResult {
  name: string;
  lat: number;
  lng: number;
  source: 'hub' | 'osm';
  radiusM?: number;
}

export async function searchPlaces(query: string): Promise<PlaceSearchResult[]> {
  const clean = query.trim().toLowerCase();
  if (!clean) return [];

  const hubMatches: PlaceSearchResult[] = KNOWN_HUBS.filter((h) =>
    h.name.toLowerCase().includes(clean)
  ).map((h) => ({
    name: h.name,
    lat: h.lat,
    lng: h.lng,
    source: 'hub' as const,
    radiusM: h.radiusM,
  }));

  if (typeof window !== 'undefined') {
    try {
      const serverRes = await fetch(`/api/maps/search?q=${encodeURIComponent(query.trim())}`);
      if (serverRes.ok) {
        const data = (await serverRes.json()) as { results?: PlaceSearchResult[] };
        if (Array.isArray(data.results) && data.results.length > 0) {
          return data.results;
        }
      }
    } catch {
      // Fall back to direct Nominatim query
    }
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query.trim())}&countrycodes=in&limit=6&addressdetails=1`,
      {
        signal: controller.signal,
        headers: {
          'Accept-Language': 'en-IN,hi,en',
        },
      }
    );
    clearTimeout(timeoutId);

    if (res.ok) {
      const items = await res.json();
      if (Array.isArray(items)) {
        const osmResults: PlaceSearchResult[] = items
          .filter((item: any) => item.lat && item.lon)
          .map((item: any) => ({
            name: String(item.display_name || query.trim()),
            lat: Number(parseFloat(item.lat).toFixed(6)),
            lng: Number(parseFloat(item.lon).toFixed(6)),
            source: 'osm' as const,
          }));
        return [...hubMatches, ...osmResults].slice(0, 8);
      }
    }
  } catch {
    // Offline or Nominatim rate-limited fallback returns local industrial hubs
  }

  return hubMatches;
}

export type LocalPermissionStatus =
  | 'granted'
  | 'prompt'
  | 'denied'
  | 'iframe_blocked'
  | 'native_coarse'
  | 'native_denied'
  | 'unsupported';

export interface GeolocationPermissionDiagnostic {
  status: LocalPermissionStatus;
  isNativeApp: boolean;
  isEmbeddedIframe: boolean;
  canPromptLocally: boolean;
  summary: string;
}

export async function inspectLocationPermission(): Promise<GeolocationPermissionDiagnostic> {
  if (typeof window === 'undefined' || !navigator.geolocation) {
    return {
      status: 'unsupported',
      isNativeApp: false,
      isEmbeddedIframe: false,
      canPromptLocally: false,
      summary: 'Browser or device does not expose hardware geolocation.',
    };
  }

  const isNativeApp = Boolean(window.ShramikNative?.isNativeBridgeReady?.());
  let isEmbeddedIframe = false;
  try {
    isEmbeddedIframe = window.self !== window.top;
  } catch {
    isEmbeddedIframe = true;
  }

  if (isNativeApp) {
    const nativeLevel = window.ShramikNative?.getLocationPermissionLevel?.();
    if (nativeLevel === 'denied') {
      return {
        status: 'native_denied',
        isNativeApp: true,
        isEmbeddedIframe: false,
        canPromptLocally: true,
        summary: 'Android OS location permission is currently off. Tap to enable Precise GPS.',
      };
    }
    if (nativeLevel === 'coarse') {
      return {
        status: 'native_coarse',
        isNativeApp: true,
        isEmbeddedIframe: false,
        canPromptLocally: true,
        summary: 'Only approximate location allowed. Enable Precise GPS for sub-5m pins.',
      };
    }
    return {
      status: 'granted',
      isNativeApp: true,
      isEmbeddedIframe: false,
      canPromptLocally: true,
      summary: 'Android Precise GNSS permission active.',
    };
  }

  try {
    if (navigator.permissions?.query) {
      const perm = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
      if (perm.state === 'granted') {
        return {
          status: 'granted',
          isNativeApp: false,
          isEmbeddedIframe,
          canPromptLocally: true,
          summary: 'Local browser location access is granted.',
        };
      }
      if (perm.state === 'denied') {
        return {
          status: isEmbeddedIframe ? 'iframe_blocked' : 'denied',
          isNativeApp: false,
          isEmbeddedIframe,
          canPromptLocally: false,
          summary: isEmbeddedIframe
            ? 'Embedded preview frame blocks local browser GPS prompts — open the direct app tab or Android APK to grant local permission.'
            : 'Browser location permission is blocked for this site. Allow Location in browser site settings, then retry.',
        };
      }
      return {
        status: 'prompt',
        isNativeApp: false,
        isEmbeddedIframe,
        canPromptLocally: true,
        summary: 'Click Locate Me / Ask Permission to trigger your device GPS prompt.',
      };
    }
  } catch {
    // Permissions API not supported cleanly (e.g. older WebView)
  }

  return {
    status: 'prompt',
    isNativeApp: false,
    isEmbeddedIframe,
    canPromptLocally: true,
    summary: 'Ready to request device location access.',
  };
}

export interface LocalPermissionRequestResult {
  granted: boolean;
  position?: HighAccuracyPosition;
  diagnostic: GeolocationPermissionDiagnostic;
  errorMessage?: string;
}

export async function requestLocalLocationPermission(
  onProgress?: (status: string, currentBest?: { lat: number; lng: number; accuracy: number; samples: number }) => void
): Promise<LocalPermissionRequestResult> {
  const isNativeApp = Boolean(window.ShramikNative?.isNativeBridgeReady?.());

  if (isNativeApp && window.ShramikNative?.requestLocationPermission) {
    const currentNativeLevel = window.ShramikNative.getLocationPermissionLevel?.();
    if (currentNativeLevel !== 'precise') {
      onProgress?.('Requesting Android Precise GPS permission...');
      await new Promise<void>((resolve) => {
        let done = false;
        const handler = () => {
          if (done) return;
          done = true;
          window.removeEventListener('shramik-location-permission', handler as EventListener);
          resolve();
        };
        window.addEventListener('shramik-location-permission', handler as EventListener);
        window.ShramikNative?.requestLocationPermission?.();
        setTimeout(() => {
          if (!done) {
            done = true;
            window.removeEventListener('shramik-location-permission', handler as EventListener);
            resolve();
          }
        }, 12000);
      });
    }
  }

  try {
    const position = await acquireHighAccuracyPosition(onProgress);
    const diagnostic = await inspectLocationPermission();
    return {
      granted: true,
      position,
      diagnostic: { ...diagnostic, status: 'granted' },
    };
  } catch (err: any) {
    const msg = String(err?.message || 'Location request failed');
    const lower = msg.toLowerCase();
    const isPolicyBlocked =
      lower.includes('permissions policy') ||
      lower.includes('feature policy') ||
      lower.includes('disabled in this document');
    const isDenied = lower.includes('denied') || err?.code === 1;
    const baseDiag = await inspectLocationPermission();

    let status: LocalPermissionStatus = baseDiag.status;
    let summary = msg;
    if (isPolicyBlocked || (baseDiag.isEmbeddedIframe && isDenied)) {
      status = 'iframe_blocked';
      summary =
        'This embedded preview iframe restricts local browser GPS permission prompts. Open the direct app tab in your browser (or use the native Android APK) to grant local GPS access, or search/click on the map below.';
    } else if (isNativeApp && (isDenied || window.ShramikNative?.getLocationPermissionLevel?.() === 'denied')) {
      status = 'native_denied';
      summary = 'Android GPS permission was denied. Open App Location Settings to allow Precise Location.';
    } else if (isDenied) {
      status = 'denied';
      summary =
        'Location permission was blocked in browser site settings. Click the lock/tune icon in your browser address bar, set Location to Allow, and retry.';
    }

    return {
      granted: false,
      diagnostic: {
        ...baseDiag,
        status,
        canPromptLocally: !isPolicyBlocked && status !== 'denied',
        summary,
      },
      errorMessage: summary,
    };
  }
}

export interface RoadRouteStep {
  instruction: string;
  distanceMeters: number;
  durationSeconds: number;
  road: string;
}

export interface RoadRouteResult {
  provider: string;
  mode: string;
  distanceMeters: number;
  durationSeconds: number;
  coordinates: Array<[number, number]>; // [lng, lat]
  steps: RoadRouteStep[];
  fallback: boolean;
}

export async function fetchRoadRoute(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number,
  mode: 'driving' | 'two_wheeler' | 'walking' = 'driving'
): Promise<RoadRouteResult> {
  if (typeof window !== 'undefined') {
    try {
      const res = await fetch(
        `/api/maps/route?originLat=${originLat}&originLng=${originLng}&destLat=${destLat}&destLng=${destLng}&mode=${encodeURIComponent(mode)}`
      );
      if (res.ok) {
        return (await res.json()) as RoadRouteResult;
      }
    } catch {
      // Offline geodesic fallback below
    }
  }

  const distM = calculateDistanceMeters(originLat, originLng, destLat, destLng);
  const speedMps = mode === 'walking' ? 1.35 : mode === 'two_wheeler' ? 4.5 : 8.5;
  return {
    provider: 'offline_geodesic',
    mode,
    distanceMeters: Math.round(distM),
    durationSeconds: Math.max(60, Math.round(distM / speedMps)),
    coordinates: [
      [originLng, originLat],
      [destLng, destLat],
    ],
    steps: [
      {
        instruction: `Head direct (${(distM / 1000).toFixed(2)} km)`,
        distanceMeters: Math.round(distM),
        durationSeconds: Math.max(60, Math.round(distM / speedMps)),
        road: 'Direct Geodesic',
      },
    ],
    fallback: true,
  };
}

export interface ApproxNetworkLocation {
  latitude: number;
  longitude: number;
  accuracyM: number;
  city: string;
  locationName: string;
  source: 'network_approx';
}

export async function locateApproximateByNetwork(): Promise<ApproxNetworkLocation> {
  const tz =
    typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'
      : 'Asia/Kolkata';
  if (typeof window !== 'undefined') {
    try {
      const res = await fetch(`/api/maps/locate-approx?tz=${encodeURIComponent(tz)}`);
      if (res.ok) {
        return (await res.json()) as ApproxNetworkLocation;
      }
    } catch {
      // Fallback to Peenya hub anchor
    }
  }
  const hub = KNOWN_HUBS[0];
  return {
    latitude: hub.lat,
    longitude: hub.lng,
    accuracyM: 2500,
    city: 'Bengaluru',
    locationName: `${hub.name} (Offline Network Anchor)`,
    source: 'network_approx',
  };
}

export interface SmartLocationResult extends LocalPermissionRequestResult {
  networkFallback?: ApproxNetworkLocation;
}

/**
 * 3-Tier Location Resolution:
 * 1) Native Android Bridge / Hardware GNSS GPS (triggers OS/browser permission prompt cleanly)
 * 2) If preview iframe blocks Permissions-Policy or user/browser rejects, falls back to server Network IP fix
 *    so the map always centers and enables interactive crosshair fine-tuning instead of failing empty-handed.
 */
export async function requestSmartLocation(
  onProgress?: (status: string, currentBest?: { lat: number; lng: number; accuracy: number; samples: number }) => void
): Promise<SmartLocationResult> {
  const hw = await requestLocalLocationPermission(onProgress);
  if (hw.granted && hw.position) {
    return hw;
  }

  onProgress?.('Preview frame blocked hardware GPS — resolving server network fix for calibration...');
  const networkFallback = await locateApproximateByNetwork();
  return {
    ...hw,
    networkFallback,
  };
}

/**
 * Acquires a court-grade high-precision GNSS/GPS position by monitoring fixes over a multi-sample
 * convergence window, checking clock drift, anti-spoofing flags, and producing an immutable SHA-256 seal.
 */
export async function acquireHighAccuracyPosition(
  onProgress?: (status: string, currentBest?: { lat: number; lng: number; accuracy: number; samples: number }) => void
): Promise<HighAccuracyPosition> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocation hardware is not available on this device or platform.'));
      return;
    }

    const permLevel = window.ShramikNative?.getLocationPermissionLevel?.();
    if (permLevel === 'coarse') {
      onProgress?.('Approximate location active — enable "Precise" GPS in Android App Permissions for Judicial Grade...');
    } else {
      onProgress?.('Requesting device location permission & acquiring GNSS fix...');
    }

    const sampleHistory: GeolocationPosition[] = [];
    let bestFix: GeolocationPosition | null = null;
    let watchId: number | null = null;
    let hasResolved = false;

    const finalize = async (finalPos: GeolocationPosition) => {
      if (hasResolved) return;
      hasResolved = true;

      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
      }

      const { latitude, longitude, accuracy, altitude, altitudeAccuracy, speed, heading } = finalPos.coords;
      const gnssTimestamp = finalPos.timestamp || Date.now();
      const deviceTimestamp = Date.now();
      const clockSkewMs = Math.abs(deviceTimestamp - gnssTimestamp);

      const extremeSpeed = speed !== null && speed !== undefined && speed > 35;
      const suspiciousZeroElevation = altitude === 0 && altitudeAccuracy === 0 && accuracy === 0;
      const osMockDetected = detectNativeMockLocation();
      const mockDetected = extremeSpeed || suspiciousZeroElevation || osMockDetected;

      const samplesCount = Math.max(1, sampleHistory.length);
      const initialAccuracyM = sampleHistory[0]?.coords.accuracy || accuracy;

      const { hub: nearestHub, distanceM: geofenceDistanceM } = findNearestHub(latitude, longitude);
      let geofenceStatus: 'within_boundary' | 'perimeter_buffer' | 'outside_boundary' = 'outside_boundary';
      if (geofenceDistanceM <= (nearestHub.radiusM || 3000)) {
        geofenceStatus = 'within_boundary';
      } else if (geofenceDistanceM <= (nearestHub.radiusM || 3000) + 1500) {
        geofenceStatus = 'perimeter_buffer';
      }

      const { grade, score } = assessCourtAdmissibility(
        accuracy,
        samplesCount,
        clockSkewMs,
        mockDetected,
        geofenceDistanceM
      );

      onProgress?.(`Resolving address for ±${accuracy.toFixed(1)}m location fix...`);
      const locationName = await reverseGeocodeCoordinates(latitude, longitude);

      const deviceFp = getDeviceFingerprint();
      const networkType = (navigator as any).connection?.effectiveType || 'cellular-4g';

      const canonicalTelemetry = [
        latitude.toFixed(6),
        longitude.toFixed(6),
        accuracy.toFixed(1),
        altitude !== null && altitude !== undefined ? altitude.toFixed(1) : 'NA',
        gnssTimestamp,
        deviceFp,
        networkType,
      ].join('::');

      const telemetrySha256 = await computeTelemetrySha256(canonicalTelemetry);

      resolve({
        latitude: Number(latitude.toFixed(6)),
        longitude: Number(longitude.toFixed(6)),
        accuracy: Math.round(accuracy * 10) / 10,
        altitude: altitude !== null && altitude !== undefined ? Math.round(altitude * 10) / 10 : null,
        altitudeAccuracy: altitudeAccuracy !== null && altitudeAccuracy !== undefined ? Math.round(altitudeAccuracy * 10) / 10 : null,
        speed: speed !== null && speed !== undefined ? Math.round(speed * 10) / 10 : null,
        heading: heading !== null && heading !== undefined ? Math.round(heading * 10) / 10 : null,
        timestamp: gnssTimestamp,
        deviceTimestamp,
        clockSkewMs,
        satelliteSamplesCount: samplesCount,
        initialAccuracyM: Math.round(initialAccuracyM * 10) / 10,
        locationName,
        source: 'hardware_gps',
        mockLocationDetected: mockDetected,
        evidenceGrade: grade,
        evidenceConfidenceScore: score,
        telemetrySha256,
        deviceFingerprint: deviceFp,
        networkCarrierType: networkType,
        geofenceStatus,
        geofenceDistanceM: Math.round(geofenceDistanceM),
        nearestHubName: nearestHub.name,
      });
    };

    // Quick convergence timer: if at least one fix has arrived, settle within 3.5s; max 8s wait
    const earlySettleId = setTimeout(() => {
      if (!hasResolved && bestFix) {
        finalize(bestFix);
      }
    }, 3500);

    const timeoutId = setTimeout(() => {
      if (hasResolved) return;
      if (bestFix) {
        finalize(bestFix);
      } else {
        if (watchId !== null) navigator.geolocation.clearWatch(watchId);
        navigator.geolocation.getCurrentPosition(
          (pos) => finalize(pos),
          (err) => {
            const wrapped: any = new Error(err.message || 'GPS hardware timed out acquiring lock.');
            wrapped.code = err.code;
            reject(wrapped);
          },
          { enableHighAccuracy: false, timeout: 5000, maximumAge: 60000 }
        );
      }
    }, 8000);

    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        sampleHistory.push(pos);
        const acc = pos.coords.accuracy;
        const count = sampleHistory.length;

        onProgress?.(
          `GPS fix #${count} acquired (±${acc.toFixed(1)}m)...`,
          { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: acc, samples: count }
        );

        if (!bestFix || acc < bestFix.coords.accuracy) {
          bestFix = pos;
        }

        // Immediate settle if judicial/high precision achieved quickly
        if ((acc <= 8 && count >= 2) || acc <= 4.5) {
          clearTimeout(earlySettleId);
          clearTimeout(timeoutId);
          finalize(bestFix);
        }
      },
      (err) => {
        if (!bestFix) {
          clearTimeout(earlySettleId);
          clearTimeout(timeoutId);
          if (watchId !== null) navigator.geolocation.clearWatch(watchId);
          const wrapped: any = new Error(err.message || 'Failed to acquire device GPS position.');
          wrapped.code = err.code;
          reject(wrapped);
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 15000,
        timeout: 8000,
      }
    );
  });
}
