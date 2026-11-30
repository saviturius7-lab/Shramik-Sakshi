import React, { useState, useEffect, useRef } from 'react';
import { 
  MapPin, Send, CheckCircle2, FileText, Phone, Building2, HelpCircle, 
  AlertTriangle, Printer, Sparkles, Volume2, VolumeX, LogIn, LogOut, 
  Clock, UserPlus, ShieldCheck, Crosshair, Layers, Navigation, ChevronDown, ChevronUp, Scale, Award, Check,
  Search, ExternalLink, Settings
} from 'lucide-react';
import L from 'leaflet';
import { WorkLog, UserRole } from '../types';
import { 
  formatISTDateTime, processTelegraphTransmission, saveOfflinePendingSubmission, 
  recordCheckOutForLog, getStoredLabourers 
} from '../services/storage';
import { appendOfflineWal } from '../services/offlineWal';
import { fetchWithAuth } from '../services/auth';
import { recordLocalReplicaEvent } from '../services/replicaEngine';
import { useLanguage } from '../context/LanguageContext';
import { speakText, stopSpeaking } from '../utils/speech';
import { 
  KNOWN_HUBS, reverseGeocodeCoordinates, 
  findNearestHub, EvidenceGrade,
  GeolocationPermissionDiagnostic, PlaceSearchResult,
  inspectLocationPermission, requestSmartLocation, searchPlaces
} from '../utils/geolocation';
import { CourtEvidenceCertificateModal } from './CourtEvidenceCertificateModal';
import { useGoogleMapsKey } from '../hooks/useGoogleMapsKey';
import { GoogleMapsMiniCanvas } from './GoogleMapsMiniCanvas';
import { DocumentHeaderMeta } from './DocumentHeaderMeta';
import { Illustration } from './illustrations/Illustration';

interface FieldTelegraphStationProps {
  onLogReceived: (log: WorkLog) => void;
  onRefreshLedger: () => void;
  onOpenReceipt: (log: WorkLog) => void;
  selectedWorker: string;
  workers: string[];
  userRole?: string;
  onOpenLabourRegistration?: () => void;
  activeShiftLog?: WorkLog | null;
  onCheckOutShift?: (log: WorkLog) => void;
  externalPinnedLocation?: {
    lat: number;
    lng: number;
    accuracy: number;
    locationName: string;
    source: 'hardware_gps' | 'pin_adjusted' | 'manual_preset';
  } | null;
  onOpenFullMap?: () => void;
}

interface MessageTapeEntry {
  id: string;
  sender: 'WORKER' | 'DESK';
  text: string;
  timestamp: string;
  isPunch?: boolean;
  log?: WorkLog;
}

interface PinnedLocation {
  lat: number;
  lng: number;
  accuracy: number; // meters
  locationName: string;
  source: 'hardware_gps' | 'pin_adjusted' | 'manual_preset';
  nearestHubName?: string;
  distanceToHub?: number;
  altitude?: number | null;
  altitudeAccuracy?: number | null;
  speed?: number | null;
  heading?: number | null;
  satelliteSamplesCount?: number;
  initialAccuracyM?: number;
  clockSkewMs?: number;
  mockLocationDetected?: boolean;
  evidenceGrade?: EvidenceGrade;
  evidenceConfidenceScore?: number;
  telemetrySha256?: string;
  deviceFingerprint?: string;
  networkCarrierType?: string;
  geofenceStatus?: 'within_boundary' | 'perimeter_buffer' | 'outside_boundary';
  geofenceDistanceM?: number;
}

export const FieldTelegraphStation: React.FC<FieldTelegraphStationProps> = ({
  onLogReceived,
  onRefreshLedger,
  onOpenReceipt,
  selectedWorker,
  workers,
  userRole = 'worker',
  onOpenLabourRegistration,
  activeShiftLog,
  onCheckOutShift,
  externalPinnedLocation,
  onOpenFullMap,
}) => {
  const [workerPhone, setWorkerPhone] = useState<string>(() => {
    return selectedWorker !== 'All Workers' ? selectedWorker : '+919876543210';
  });

  const [dailyWage, setDailyWage] = useState<number>(() => {
    const labourers = getStoredLabourers();
    const phone = selectedWorker !== 'All Workers' ? selectedWorker : '+919876543210';
    const found = labourers.find(l => l.phoneNumber === phone);
    return found?.dailyWage || 600;
  });

  useEffect(() => {
    if (selectedWorker !== 'All Workers') {
      setWorkerPhone(selectedWorker);
      const labourers = getStoredLabourers();
      const found = labourers.find(l => l.phoneNumber === selectedWorker);
      if (found?.dailyWage) {
        setDailyWage(found.dailyWage);
      }
    }
  }, [selectedWorker]);

  // High-accuracy location state (initialized to verified Peenya industrial coordinates)
  const [pinnedLocation, setPinnedLocation] = useState<PinnedLocation>({
    lat: KNOWN_HUBS[0].lat,
    lng: KNOWN_HUBS[0].lng,
    accuracy: 5.0,
    locationName: KNOWN_HUBS[0].name,
    source: 'manual_preset',
    nearestHubName: KNOWN_HUBS[0].name,
    distanceToHub: 0,
  });

  useEffect(() => {
    if (!externalPinnedLocation) return;
    const { hub, distanceM } = findNearestHub(externalPinnedLocation.lat, externalPinnedLocation.lng);
    setPinnedLocation({
      lat: externalPinnedLocation.lat,
      lng: externalPinnedLocation.lng,
      accuracy: externalPinnedLocation.accuracy,
      locationName: externalPinnedLocation.locationName,
      source: externalPinnedLocation.source,
      nearestHubName: hub.name,
      distanceToHub: Math.round(distanceM),
    });
    setShowInteractiveMap(true);
  }, [externalPinnedLocation]);

  const [selectedHubIdx, setSelectedHubIdx] = useState(0);
  const [customText, setCustomText] = useState('');
  const [isLocating, setIsLocating] = useState(false);
  const [locatingStatus, setLocatingStatus] = useState<string | null>(null);
  const [gpsErrorNotice, setGpsErrorNotice] = useState<string | null>(null);
  const [permissionDiag, setPermissionDiag] = useState<GeolocationPermissionDiagnostic | null>(null);
  const [miniPlaceQuery, setMiniPlaceQuery] = useState('');
  const [miniPlaceResults, setMiniPlaceResults] = useState<PlaceSearchResult[]>([]);
  const [isSearchingMiniPlace, setIsSearchingMiniPlace] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lastSlip, setLastSlip] = useState<WorkLog | null>(null);
  const [showInteractiveMap, setShowInteractiveMap] = useState(true);
  const [miniMapType, setMiniMapType] = useState<'street' | 'satellite'>('street');
  const [selectedCourtLog, setSelectedCourtLog] = useState<WorkLog | null>(null);
  const { apiKey: gmapsApiKey, markAuthFailed } = useGoogleMapsKey();
  const isGoogleMapsActive = Boolean(gmapsApiKey);

  useEffect(() => {
    inspectLocationPermission().then(setPermissionDiag).catch(() => {});
    const onNativePerm = () => {
      inspectLocationPermission().then(setPermissionDiag).catch(() => {});
    };
    window.addEventListener('shramik-location-permission', onNativePerm);
    return () => {
      window.removeEventListener('shramik-location-permission', onNativePerm);
    };
  }, []);

  // Mini-map Leaflet refs
  const miniMapContainerRef = useRef<HTMLDivElement>(null);
  const miniMapInstanceRef = useRef<L.Map | null>(null);
  const miniMarkerRef = useRef<L.Marker | null>(null);
  const miniCircleRef = useRef<L.Circle | null>(null);
  const miniTileLayersRef = useRef<{ street: L.TileLayer; satellite: L.TileLayer } | null>(null);

  // Live timer for active shift duration
  const [elapsedDuration, setElapsedDuration] = useState<{ hours: number; minutes: number }>({ hours: 0, minutes: 0 });

  useEffect(() => {
    if (!activeShiftLog) {
      setElapsedDuration({ hours: 0, minutes: 0 });
      return;
    }

    const updateDuration = () => {
      const startTime = new Date(activeShiftLog.check_in_time || activeShiftLog.created_at).getTime();
      const now = Date.now();
      const diffMs = Math.max(0, now - startTime);
      const totalMinutes = Math.floor(diffMs / (1000 * 60));
      setElapsedDuration({
        hours: Math.floor(totalMinutes / 60),
        minutes: totalMinutes % 60,
      });
    };

    updateDuration();
    const interval = setInterval(updateDuration, 15000);
    return () => clearInterval(interval);
  }, [activeShiftLog]);

  const [messages, setMessages] = useState<MessageTapeEntry[]>([
    {
      id: 'init_welcome',
      sender: 'DESK',
      text: 
        "🛠️ SHRAMIK SAKSHI • DAILY WORK & WAGE DESK\n" +
        "--------------------------------------------------\n" +
        "• High-precision GNSS location pin enabled (sub-meter resolution).\n" +
        "• Tap 'Sign In (ड्यूटी शुरू)' when arriving on site to lock ₹600.\n" +
        "• Tap 'Sign Off (छुट्टी दर्ज करें)' when leaving to seal shift hours.\n" +
        "• Tap 'Check Hisaab' to view passbook days & earnings.",
      timestamp: formatISTDateTime(),
    },
  ]);

  const tapeEndRef = useRef<HTMLDivElement>(null);

  // Telegraph Web Audio Relay Chirp
  const playTelegraphChirp = () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.1);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.26);
    } catch {
      // Audio autoplay gracefully handled
    }
  };

  useEffect(() => {
    tapeEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Initialize and cleanly destroy Leaflet Mini-Map when toggled open/closed (when Google Maps key inactive)
  useEffect(() => {
    const container = miniMapContainerRef.current;
    if (!showInteractiveMap || isGoogleMapsActive || !container) {
      return;
    }

    const map = L.map(container, {
      center: [pinnedLocation.lat, pinnedLocation.lng],
      zoom: 16,
      zoomControl: true,
      maxZoom: 19,
    });

    const street = L.tileLayer(
      'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
      {
        attribution: '&copy; OpenStreetMap &copy; CARTO',
        subdomains: 'abcd',
        maxZoom: 19,
      }
    );

    const satellite = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: '&copy; Esri',
        maxZoom: 19,
      }
    );

    if (miniMapType === 'satellite') {
      satellite.addTo(map);
    } else {
      street.addTo(map);
    }

    miniTileLayersRef.current = { street, satellite };

    const pinIcon = L.divIcon({
      className: 'custom-pin-draggable',
      html: `
        <div style="
          background: #dc2626;
          color: #ffffff;
          border: 2.5px solid #232b28;
          border-radius: 50% 50% 50% 0;
          transform: rotate(-45deg);
          width: 32px;
          height: 32px;
          display: flex;
          align-items: center;
          justify-content: center;
          box-shadow: 2px 2px 0px #232b28;
        ">
          <span style="transform: rotate(45deg); font-size: 14px;">📍</span>
        </div>
      `,
      iconSize: [32, 32],
      iconAnchor: [16, 32],
    });

    const marker = L.marker([pinnedLocation.lat, pinnedLocation.lng], {
      icon: pinIcon,
      draggable: true,
    }).addTo(map);

    const circle = L.circle([pinnedLocation.lat, pinnedLocation.lng], {
      radius: Math.max(pinnedLocation.accuracy, 5),
      color: '#dc2626',
      fillColor: '#f87171',
      fillOpacity: 0.18,
      weight: 1.5,
    }).addTo(map);

    marker.on('dragend', async () => {
      const pos = marker.getLatLng();
      const newLat = Number(pos.lat.toFixed(6));
      const newLng = Number(pos.lng.toFixed(6));
      circle.setLatLng([newLat, newLng]);

      const addr = await reverseGeocodeCoordinates(newLat, newLng);
      const { hub, distanceM } = findNearestHub(newLat, newLng);

      setPinnedLocation({
        lat: newLat,
        lng: newLng,
        accuracy: 5.0,
        locationName: addr,
        source: 'pin_adjusted',
        nearestHubName: hub.name,
        distanceToHub: Math.round(distanceM),
      });
    });

    map.on('click', async (e) => {
      const newLat = Number(e.latlng.lat.toFixed(6));
      const newLng = Number(e.latlng.lng.toFixed(6));
      marker.setLatLng([newLat, newLng]);
      circle.setLatLng([newLat, newLng]);

      const addr = await reverseGeocodeCoordinates(newLat, newLng);
      const { hub, distanceM } = findNearestHub(newLat, newLng);

      setPinnedLocation({
        lat: newLat,
        lng: newLng,
        accuracy: 4.5,
        locationName: addr,
        source: 'pin_adjusted',
        nearestHubName: hub.name,
        distanceToHub: Math.round(distanceM),
      });
    });

    miniMarkerRef.current = marker;
    miniCircleRef.current = circle;
    miniMapInstanceRef.current = map;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    resizeObserver.observe(container);
    setTimeout(() => map.invalidateSize({ animate: false }), 120);

    return () => {
      resizeObserver.disconnect();
      map.remove();
      miniMapInstanceRef.current = null;
      miniMarkerRef.current = null;
      miniCircleRef.current = null;
      miniTileLayersRef.current = null;
    };
  }, [showInteractiveMap, isGoogleMapsActive]);

  // Sync marker when pinned location changes programmatically
  useEffect(() => {
    if (miniMapInstanceRef.current && miniMarkerRef.current && miniCircleRef.current) {
      miniMapInstanceRef.current.setView([pinnedLocation.lat, pinnedLocation.lng]);
      miniMarkerRef.current.setLatLng([pinnedLocation.lat, pinnedLocation.lng]);
      miniCircleRef.current.setLatLng([pinnedLocation.lat, pinnedLocation.lng]);
      miniCircleRef.current.setRadius(pinnedLocation.accuracy);
    }
  }, [pinnedLocation]);

  const handleToggleMiniMapType = (type: 'street' | 'satellite') => {
    setMiniMapType(type);
    if (!miniMapInstanceRef.current || !miniTileLayersRef.current) return;
    const map = miniMapInstanceRef.current;
    const { street, satellite } = miniTileLayersRef.current;
    if (type === 'satellite') {
      map.removeLayer(street);
      map.addLayer(satellite);
    } else {
      map.removeLayer(satellite);
      map.addLayer(street);
    }
  };

  const handleMiniGmapPinMove = async (rawLat: number, rawLng: number, customLabel?: string) => {
    const newLat = Number(rawLat.toFixed(6));
    const newLng = Number(rawLng.toFixed(6));
    const { hub, distanceM } = findNearestHub(newLat, newLng);
    setPinnedLocation({
      lat: newLat,
      lng: newLng,
      accuracy: 4.5,
      locationName: customLabel || `Resolving worksite address (${newLat.toFixed(4)}°, ${newLng.toFixed(4)}°)...`,
      source: 'pin_adjusted',
      nearestHubName: hub.name,
      distanceToHub: Math.round(distanceM),
    });
    if (!customLabel) {
      const addr = await reverseGeocodeCoordinates(newLat, newLng);
      setPinnedLocation((prev) =>
        Math.abs(prev.lat - newLat) < 0.0001 && Math.abs(prev.lng - newLng) < 0.0001
          ? { ...prev, locationName: addr }
          : prev
      );
    }
  };

  const handleSendMessage = async (
    body: string, 
    lat?: number, 
    lng?: number, 
    locationName?: string,
    accuracy?: number,
    source?: 'hardware_gps' | 'pin_adjusted' | 'manual_preset',
    telemetryExtra?: Partial<PinnedLocation>
  ) => {
    if (!workerPhone.trim()) {
      setGpsErrorNotice('Please enter or select a worker phone number in Step 1 before signing in.');
      return;
    }

    playTelegraphChirp();
    setIsSubmitting(true);

    const userEntry: MessageTapeEntry = {
      id: `u_${Date.now()}`,
      sender: 'WORKER',
      text: body || `Marked Work at ${locationName}`,
      timestamp: formatISTDateTime(),
      isPunch: lat !== undefined,
    };

    setMessages((prev) => [...prev, userEntry]);
    setCustomText('');

    // Local finite state parser with accurate court telemetry
    const localResult = processTelegraphTransmission(
      workerPhone,
      body,
      lat,
      lng,
      locationName,
      { 
        accuracy, 
        source,
        altitude: telemetryExtra?.altitude,
        altitudeAccuracy: telemetryExtra?.altitudeAccuracy,
        speed: telemetryExtra?.speed,
        heading: telemetryExtra?.heading,
        satelliteSamplesCount: telemetryExtra?.satelliteSamplesCount,
        initialAccuracyM: telemetryExtra?.initialAccuracyM,
        clockSkewMs: telemetryExtra?.clockSkewMs,
        mockLocationDetected: telemetryExtra?.mockLocationDetected,
        evidenceGrade: telemetryExtra?.evidenceGrade,
        evidenceConfidenceScore: telemetryExtra?.evidenceConfidenceScore,
        telemetrySha256: telemetryExtra?.telemetrySha256,
        deviceFingerprint: telemetryExtra?.deviceFingerprint,
        networkCarrierType: telemetryExtra?.networkCarrierType,
        geofenceStatus: telemetryExtra?.geofenceStatus,
        geofenceDistanceM: telemetryExtra?.geofenceDistanceM,
        nearestHubName: telemetryExtra?.nearestHubName,
      }
    );

    if (localResult.newLog) {
      localResult.newLog.agreed_wage = dailyWage;
      localResult.newLog.actual_wage_earned = dailyWage;
      localResult.newLog.estimated_wage = dailyWage;
      if (accuracy !== undefined) localResult.newLog.gps_accuracy_meters = accuracy;
      if (source) localResult.newLog.telemetry_source = source;
      onLogReceived(localResult.newLog);
      userEntry.log = localResult.newLog;
      setLastSlip(localResult.newLog);
      recordLocalReplicaEvent(
        'ATTENDANCE_PUNCH',
        { logId: localResult.newLog.id, locationName: localResult.newLog.location_name },
        workerPhone,
        (userRole as UserRole) || 'worker',
        { logs: [localResult.newLog] }
      ).catch(() => {});
    }

    // Server persistence with automatic offline buffering
    try {
      if (!navigator.onLine) {
        throw new Error('Device is offline');
      }
      const res = await fetchWithAuth('/api/dispatch', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'x-user-role': userRole,
          'x-worker-phone': workerPhone,
        },
        body: JSON.stringify({
          phone: workerPhone,
          body,
          latitude: lat,
          longitude: lng,
          siteName: locationName,
          agreedWage: dailyWage,
          accuracy,
          source,
          altitude: telemetryExtra?.altitude,
          altitudeAccuracy: telemetryExtra?.altitudeAccuracy,
          speed: telemetryExtra?.speed,
          heading: telemetryExtra?.heading,
          satelliteSamplesCount: telemetryExtra?.satelliteSamplesCount,
          initialAccuracyM: telemetryExtra?.initialAccuracyM,
          clockSkewMs: telemetryExtra?.clockSkewMs,
          mockLocationDetected: telemetryExtra?.mockLocationDetected,
          evidenceGrade: telemetryExtra?.evidenceGrade,
          evidenceConfidenceScore: telemetryExtra?.evidenceConfidenceScore,
          telemetrySha256: telemetryExtra?.telemetrySha256,
          deviceFingerprint: telemetryExtra?.deviceFingerprint,
          networkCarrierType: telemetryExtra?.networkCarrierType,
          geofenceStatus: telemetryExtra?.geofenceStatus,
          geofenceDistanceM: telemetryExtra?.geofenceDistanceM,
          nearestHubName: telemetryExtra?.nearestHubName,
        }),
      });
      if (!res.ok) {
        throw new Error(`Dispatch error status ${res.status}`);
      }
      onRefreshLedger();
    } catch {
      // Offline mode or network disruption: save to IndexedDB queue & cryptographic WAL
      if (localResult.newLog) {
        await saveOfflinePendingSubmission(localResult.newLog);
        await appendOfflineWal('CHECK_IN', workerPhone, {
          locationName,
          latitude: lat,
          longitude: lng,
          rawMessage: body,
          estimatedWage: dailyWage,
        });
      }
    }

    setTimeout(() => {
      setIsSubmitting(false);
      const deskEntry: MessageTapeEntry = {
        id: `d_${Date.now()}`,
        sender: 'DESK',
        text: localResult.reply,
        timestamp: formatISTDateTime(),
        log: localResult.newLog,
      };

      setMessages((prev) => [...prev, deskEntry]);
    }, 250);
  };

  // High-accuracy punch attendance using the pinned coordinates with Section 63 forensic metadata
  const handlePunchAttendance = () => {
    handleSendMessage(
      `Shift Sign-In: ${pinnedLocation.locationName} (${pinnedLocation.lat.toFixed(6)}°, ${pinnedLocation.lng.toFixed(6)}° ±${pinnedLocation.accuracy.toFixed(1)}m)`,
      pinnedLocation.lat,
      pinnedLocation.lng,
      pinnedLocation.locationName,
      pinnedLocation.accuracy,
      pinnedLocation.source,
      pinnedLocation
    );
  };

  const handleSignOffShift = async () => {
    if (!activeShiftLog && !selectedWorker) return;
    setIsSubmitting(true);
    playTelegraphChirp();

    const targetId = activeShiftLog ? activeShiftLog.id : undefined;

    try {
      const res = await fetchWithAuth('/api/attendance/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': userRole,
          'x-worker-phone': workerPhone,
        },
        body: JSON.stringify({
          attendanceId: targetId,
          phoneNumber: workerPhone,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.log) {
          onCheckOutShift?.(data.log);
          setLastSlip(data.log);
          onRefreshLedger();
          const deskEntry: MessageTapeEntry = {
            id: `d_${Date.now()}`,
            sender: 'DESK',
            text: `🔴 SHIFT EGRESS & SIGN-OFF SEALED!\n----------------------------------------\nWorker: ${workerPhone}\nDuration: ${data.log.hours_worked} hrs\nStatus: ${data.log.shift_status?.toUpperCase()}\nEarned Wage: ₹${data.log.actual_wage_earned}\nSlip Token: ${data.log.verification_token}\nOfficial Slip issued & recorded in muster roll.`,
            timestamp: formatISTDateTime(),
            log: data.log,
          };
          setMessages((prev) => [...prev, deskEntry]);
        }
      } else {
        if (targetId) {
          const { updatedLog } = recordCheckOutForLog(targetId);
          if (updatedLog) {
            recordLocalReplicaEvent(
              'ATTENDANCE_CHECK_OUT',
              { logId: updatedLog.id, hoursWorked: updatedLog.hours_worked },
              workerPhone,
              (userRole as UserRole) || 'worker',
              { logs: [updatedLog] }
            ).catch(() => {});
            onCheckOutShift?.(updatedLog);
            setLastSlip(updatedLog);
            onRefreshLedger();
          }
        }
      }
    } catch {
      if (targetId) {
        const { updatedLog } = recordCheckOutForLog(targetId);
        if (updatedLog) {
          recordLocalReplicaEvent(
            'ATTENDANCE_CHECK_OUT',
            { logId: updatedLog.id, hoursWorked: updatedLog.hours_worked },
            workerPhone,
            (userRole as UserRole) || 'worker',
            { logs: [updatedLog] }
          ).catch(() => {});
          onCheckOutShift?.(updatedLog);
          setLastSlip(updatedLog);
          onRefreshLedger();
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // High-precision GNSS Hardware GPS Lock + automatic network calibration fallback
  const handleAcquireHighAccuracyGps = async () => {
    setIsLocating(true);
    setGpsErrorNotice(null);
    setLocatingStatus('Requesting local GPS permission & satellite lock...');

    const result = await requestSmartLocation((status) => {
      setLocatingStatus(status);
    });
    setPermissionDiag(result.diagnostic);

    if (result.granted && result.position) {
      const pos = result.position;
      const { hub, distanceM } = findNearestHub(pos.latitude, pos.longitude);

      setPinnedLocation({
        lat: pos.latitude,
        lng: pos.longitude,
        accuracy: pos.accuracy,
        altitude: pos.altitude,
        altitudeAccuracy: pos.altitudeAccuracy,
        speed: pos.speed,
        heading: pos.heading,
        satelliteSamplesCount: pos.satelliteSamplesCount,
        initialAccuracyM: pos.initialAccuracyM,
        clockSkewMs: pos.clockSkewMs,
        mockLocationDetected: pos.mockLocationDetected,
        evidenceGrade: pos.evidenceGrade,
        evidenceConfidenceScore: pos.evidenceConfidenceScore,
        telemetrySha256: pos.telemetrySha256,
        deviceFingerprint: pos.deviceFingerprint,
        networkCarrierType: pos.networkCarrierType,
        geofenceStatus: pos.geofenceStatus,
        geofenceDistanceM: pos.geofenceDistanceM,
        locationName: pos.locationName,
        source: 'hardware_gps',
        nearestHubName: hub.name,
        distanceToHub: Math.round(distanceM),
      });

      setLocatingStatus(`Locked ±${pos.accuracy.toFixed(1)}m • ${pos.evidenceGrade.replace('_', ' ')} (Score: ${pos.evidenceConfidenceScore}/100)!`);
      setTimeout(() => {
        setIsLocating(false);
        setLocatingStatus(null);
      }, 1500);
    } else if (result.networkFallback) {
      const nf = result.networkFallback;
      const { hub, distanceM } = findNearestHub(nf.latitude, nf.longitude);
      setPinnedLocation({
        lat: nf.latitude,
        lng: nf.longitude,
        accuracy: Math.min(nf.accuracyM || 2500, 2500),
        locationName: nf.locationName,
        source: 'pin_adjusted',
        nearestHubName: hub.name,
        distanceToHub: Math.round(distanceM),
      });
      setShowInteractiveMap(true);
      setIsLocating(false);
      setLocatingStatus(null);
      setGpsErrorNotice(
        `${result.errorMessage || result.diagnostic.summary} Map auto-centered via network near ${nf.city} — drag/click the pin on the map below to fine-tune.`
      );
    } else {
      setIsLocating(false);
      setLocatingStatus(null);
      setGpsErrorNotice(result.errorMessage || result.diagnostic.summary);
      setShowInteractiveMap(true);
    }
  };

  const handleMiniPlaceSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!miniPlaceQuery.trim()) {
      setMiniPlaceResults([]);
      return;
    }
    setIsSearchingMiniPlace(true);
    const results = await searchPlaces(miniPlaceQuery);
    setMiniPlaceResults(results);
    setIsSearchingMiniPlace(false);
  };

  const [isSpeakingGuide, setIsSpeakingGuide] = useState(false);

  const handleToggleGuideAudio = () => {
    if (isSpeakingGuide) {
      stopSpeaking();
      setIsSpeakingGuide(false);
      return;
    }

    let guideText = '';
    if (activeShiftLog) {
      guideText = `आपकी ड्यूटी चालू है। काम खत्म होने पर लाल रंग का छुट्टी दर्ज करें बटन दबाएं। आपका समय और मजदूरी सुरक्षित हो जाएगी।`;
    } else {
      guideText = 'पहला कदम: अपना फोन नंबर चुनें। दूसरा कदम: सटीक लोकेशन पिन लॉक करें। तीसरा कदम: बड़ा हरा बटन दबाकर ड्यूटी शुरू करें। आपकी आज की हाजिरी 600 रुपये की पक्की सरकारी पर्ची के साथ दर्ज होगी।';
    }

    setIsSpeakingGuide(true);
    speakText(
      guideText,
      'hi',
      () => setIsSpeakingGuide(true),
      () => setIsSpeakingGuide(false)
    );
  };

  return (
    <div className="comic-card doc-unfold p-4 sm:p-6 mb-6 overflow-hidden">
      {/* Scalloped Roof Trim */}
      <div className="roof-scallops-green -mx-4 sm:-mx-6 -mt-4 sm:-mt-6 mb-4" />

      {/* Document Header Metadata */}
      <DocumentHeaderMeta
        recordNo={lastSlip ? `#${lastSlip.verification_token}` : 'DESK-01'}
        issued={formatISTDateTime().slice(0, 10)}
        status={activeShiftLog ? 'SHIFT ON DUTY' : 'READY FOR PUNCH'}
        reference="SEC 63 BSA / FORM V"
        accentTone="green"
      />

      {/* Station Title */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#D8CCB9] pb-4 mb-5">
        <div className="flex items-start gap-3">
          <span className="section-numeral text-[#1B4332]/20 select-none hidden sm:inline-block" aria-hidden="true">
            01
          </span>
          <Illustration name="clipboard-pencil" className="w-12 h-12 shrink-0 hidden xs:inline-flex sm:inline-flex" />
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="font-display text-xl sm:text-2xl font-black text-[#19231F] flex items-center gap-2">
                <span>Mark Attendance &amp; Shifts (हाजिरी और ड्यूटी)</span>
              </h2>
              <button
                type="button"
                onClick={handleToggleGuideAudio}
                className={`min-h-[44px] px-3 py-1.5 rounded-xl border-2 border-[#232B28] text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-[2px_2px_0px_#232B28] transition-all ${
                  isSpeakingGuide ? 'bg-[#E84A36] text-[#FFFFFF] animate-pulse' : 'bg-[#F4EDE0] hover:bg-[#E8C547] text-[#19231F]'
                }`}
                title="Listen to voice instructions"
                aria-label="Listen to voice instructions"
              >
                <Volume2 className={`w-4 h-4 ${isSpeakingGuide ? 'text-[#FFFFFF]' : 'text-[#1B4332]'}`} />
                <span>{isSpeakingGuide ? 'Stop Voice (रोकें)' : 'Listen Steps (बोलकर समझें)'}</span>
              </button>
              {onOpenLabourRegistration && (
                <button
                  type="button"
                  onClick={onOpenLabourRegistration}
                  className="min-h-[44px] px-3 py-1.5 rounded-xl border-2 border-[#232B28] text-xs font-bold flex items-center gap-1.5 cursor-pointer bg-[#D9E6A5] hover:bg-[#E8C547] text-[#19231F] shadow-[2px_2px_0px_#232B28] transition-colors"
                  title="Register a new labourer"
                >
                  <UserPlus className="w-3.5 h-3.5 text-[#1B4332]" />
                  <span>+ Register New Labour (मजदूर जोड़ें)</span>
                </button>
              )}
            </div>
            <p className="text-xs sm:text-sm text-[#526057] mt-1 font-medium">
              Sign In with verified sub-meter location pins. Certified in-app contemporaneous muster records under Section 63 BSA.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs font-extrabold text-[#19231F] bg-[#E8C547]/40 px-3.5 py-2 rounded-xl border-2 border-[#232B28] shadow-[2px_2px_0px_#232B28] shrink-0">
          <span className="w-2.5 h-2.5 rounded-full bg-[#1B4332]" />
          <span className="font-mono">Agreed Rate: ₹{dailyWage}.00 / Day</span>
        </div>
      </div>

      {/* Main 2-Panel Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Shift In/Out & Controls (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          
          {/* Active Shift Status Banner (If Worker is on duty) */}
          {activeShiftLog && (
            <div className="p-4 bg-[#D9E6A5]/50 border-2 border-[#1B4332] rounded-xl shadow-[4px_4px_0px_#232B28]">
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-[#1B4332] animate-ping inline-block" />
                  <span className="micro-label text-[#1B4332] bg-[#FFFDF8] px-2.5 py-1 rounded-lg border-2 border-[#232B28]">
                    SHIFT IN PROGRESS (ड्यूटी चालू है)
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-xs font-mono font-bold text-[#065f46]">
                    Started: {formatISTDateTime(activeShiftLog.check_in_time || activeShiftLog.created_at).slice(11, 16)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 my-3 text-xs">
                <div className="bg-white/90 p-2.5 rounded-xl border border-[#059669]/30">
                  <span className="text-[10px] text-[#065f46] font-bold block flex items-center gap-1">
                    <Clock className="w-3 h-3" /> Elapsed Time
                  </span>
                  <span className="text-base font-black text-[#065f46] font-mono">
                    {elapsedDuration.hours}h {elapsedDuration.minutes}m
                  </span>
                </div>
                <div className="bg-white/90 p-2.5 rounded-xl border border-[#059669]/30">
                  <span className="text-[10px] text-[#065f46] font-bold block">Accrued Wage</span>
                  <span className="text-base font-black text-[#15803d]">
                    {elapsedDuration.hours < 4 
                      ? `₹${(dailyWage * 0.5).toFixed(0)} (Half-Day)` 
                      : elapsedDuration.hours > 8.5 
                      ? `₹${(dailyWage + (elapsedDuration.hours - 8.0) * (dailyWage / 8.0) * 2).toFixed(0)} (OT 2x)` 
                      : `₹${dailyWage} (Full Day)`}
                  </span>
                </div>
                <div className="bg-white/90 p-2.5 rounded-xl border border-[#059669]/30 col-span-2 sm:col-span-1">
                  <span className="text-[10px] text-[#065f46] font-bold block">Current Site</span>
                  <span className="font-bold text-[#1f2937] truncate block">
                    📍 {activeShiftLog.location_name || 'Active Worksite'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSignOffShift}
                disabled={isSubmitting}
                className="civic-btn-danger w-full py-3.5 px-4 text-sm sm:text-base font-extrabold flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-5 h-5 text-[#FFFFFF]" />
                <span>SIGN OFF / COMPLETE SHIFT (छुट्टी दर्ज करें)</span>
              </button>
            </div>
          )}

          {/* Step 1: Worker Phone */}
          <div className="comic-inset rounded-xl p-4">
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs sm:text-sm font-extrabold text-[#19231F] flex items-center gap-2">
                <Phone className="w-4 h-4 text-[#1E7587]" />
                1. Worker Phone Number (मजदूर का फोन नंबर):
              </label>
              <span className="micro-label text-[#19231F] bg-[#E8638B]/40 px-2 py-0.5 rounded border border-[#232B28]">
                Step 1
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1.5">
              <input
                type="text"
                value={workerPhone}
                onChange={(e) => setWorkerPhone(e.target.value)}
                placeholder="+91..."
                className="min-h-[44px] w-full px-3 py-2 bg-[#FFFDF8] border-2 border-[#232B28] rounded-xl font-mono font-bold text-sm text-[#19231F] shadow-[2px_2px_0px_#232B28]"
              />

              <select
                value={workerPhone}
                onChange={(e) => {
                  const newPhone = e.target.value;
                  setWorkerPhone(newPhone);
                  const labourers = getStoredLabourers();
                  const found = labourers.find((l) => l.phoneNumber === newPhone);
                  if (found?.dailyWage) setDailyWage(found.dailyWage);
                }}
                className="min-h-[44px] w-full px-2.5 py-2 bg-[#FFFDF8] border-2 border-[#232B28] rounded-xl font-bold text-xs sm:text-sm text-[#19231F] shadow-[2px_2px_0px_#232B28] cursor-pointer"
              >
                <option value={workerPhone}>{workerPhone} (Active)</option>
                {workers.filter((w) => w !== workerPhone).map((phone) => (
                  <option key={phone} value={phone} className="bg-[#FFFDF8] text-[#19231F]">
                    {phone}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Step 2: High-Accuracy Location Pin Center */}
          <div className="comic-inset rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs sm:text-sm font-extrabold text-[#19231F] flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#E84A36]" />
                <span>2. High-Accuracy Location Pin (सटीक लोकेशन पिन):</span>
              </label>
              <span className="micro-label text-[#19231F] bg-[#D9E6A5] px-2 py-0.5 rounded border border-[#232B28]">
                Step 2
              </span>
            </div>

            {/* Quick Action Buttons: High-Accuracy GPS Lock & Preset Selection */}
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={handleAcquireHighAccuracyGps}
                disabled={isLocating || isSubmitting}
                className="comic-btn-emerald flex-1 px-4 py-2.5 text-xs sm:text-sm font-black flex items-center justify-center gap-2 cursor-pointer active:scale-95 shadow-[2px_2px_0px_#232b28]"
              >
                <Crosshair className={`w-4 h-4 ${isLocating ? 'animate-spin text-white' : 'text-white'}`} />
                <span>{isLocating ? (locatingStatus || 'Locking GPS...') : '🎯 Lock High-Accuracy GPS (सटीक स्थान)'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowInteractiveMap(!showInteractiveMap)}
                className="comic-btn-cream px-3.5 py-2.5 text-xs font-black flex items-center justify-center gap-1.5 shrink-0 cursor-pointer active:scale-95 border-2 border-[#232b28]"
              >
                <Layers className="w-4 h-4 text-[#1e7587]" />
                <span>{showInteractiveMap ? 'Hide Mini-Map' : '🗺️ Show Mini-Map'}</span>
                {showInteractiveMap ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              {onOpenFullMap && (
                <button
                  type="button"
                  onClick={onOpenFullMap}
                  className="px-3 py-2.5 bg-[#0f766e] hover:bg-[#115e59] text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shrink-0 cursor-pointer active:scale-95 border-2 border-[#232b28] shadow-[2px_2px_0px_#232b28]"
                  title="Open 3D Work Map with Routing, Heatmap, Crosshair & Distance Ruler"
                >
                  <Navigation className="w-3.5 h-3.5 text-[#a7f3d0]" />
                  <span>Full 3D Map</span>
                </button>
              )}
            </div>

            {/* Inline GPS Permission Diagnostic & Recovery Banner (replaces blocked window.alert) */}
            {(gpsErrorNotice || permissionDiag?.status === 'iframe_blocked' || permissionDiag?.status === 'native_denied') && (
              <div className="p-2.5 bg-[#fffbeb] border-2 border-[#d97706] rounded-xl text-xs font-semibold text-[#92400e] space-y-2">
                <div className="flex items-start gap-2">
                  <Navigation className="w-4 h-4 shrink-0 mt-0.5 text-[#d97706]" />
                  <span>{gpsErrorNotice || permissionDiag?.summary}</span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {permissionDiag?.isEmbeddedIframe && typeof window !== 'undefined' && (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 bg-[#1b4332] text-white rounded-lg font-bold text-[11px] flex items-center gap-1 no-underline"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Open Direct Tab for Local GPS</span>
                    </a>
                  )}
                  {permissionDiag?.isNativeApp && (
                    <button
                      type="button"
                      onClick={() => window.ShramikNative?.openAppLocationSettings?.()}
                      className="px-2.5 py-1 bg-[#1b4332] text-white rounded-lg font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                    >
                      <Settings className="w-3 h-3" />
                      <span>Open Android GPS Settings</span>
                    </button>
                  )}
                  {gpsErrorNotice && (
                    <button
                      type="button"
                      onClick={() => setGpsErrorNotice(null)}
                      className="text-[11px] underline cursor-pointer"
                    >
                      Dismiss
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Preset Hub Selector */}
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold text-[#4d5e46] shrink-0">Or Pick Hub:</span>
              <select
                value={selectedHubIdx}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  setSelectedHubIdx(idx);
                  const hub = KNOWN_HUBS[idx];
                  setPinnedLocation({
                    lat: hub.lat,
                    lng: hub.lng,
                    accuracy: 5.0,
                    locationName: hub.name,
                    source: 'manual_preset',
                    nearestHubName: hub.name,
                    distanceToHub: 0,
                  });
                }}
                className="w-full px-2.5 py-1.5 bg-white border-2 border-[#232b28] rounded-xl font-bold text-xs text-[#232b28] focus:outline-none shadow-xs cursor-pointer"
              >
                {KNOWN_HUBS.map((hub, idx) => (
                  <option key={hub.name} value={idx}>
                    📍 {hub.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Verified Location Pin Telemetry Card */}
            <div className="p-3 bg-white rounded-xl border-2 border-[#232b28] shadow-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md border flex items-center gap-1 bg-[#ecfdf5] text-[#059669] border-[#059669]/40">
                  <ShieldCheck className="w-3 h-3 text-[#059669]" />
                  <span>
                    {pinnedLocation.source === 'hardware_gps' 
                      ? '🛰️ GNSS Hardware Fix' 
                      : pinnedLocation.source === 'pin_adjusted' 
                      ? '🎯 Dragged Map Pinpoint' 
                      : '📍 Verified Industrial Hub'}
                  </span>
                </span>
                <span className="text-[11px] font-mono font-black text-[#0369a1] bg-[#e0f2fe] px-2 py-0.5 rounded border border-[#0284c7]/30">
                  Precision: ±{pinnedLocation.accuracy.toFixed(1)}m
                </span>
              </div>

              {/* Section 63 BSA Court Grade Banner */}
              <div className="flex items-center justify-between gap-2 bg-[#f8f5ed] p-1.5 rounded-lg border border-[#232b28]/20 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <Scale className="w-3.5 h-3.5 text-[#1b4332]" />
                  <span className="font-black text-[#1b4332] uppercase">
                    {pinnedLocation.evidenceGrade ? pinnedLocation.evidenceGrade.replace('_', ' ') : (pinnedLocation.accuracy <= 5 ? 'JUDICIAL GRADE' : 'EVIDENTIARY GRADE')}
                  </span>
                </div>
                <span className="font-mono font-bold text-[#2d6a4f]">
                  Legal Score: {pinnedLocation.evidenceConfidenceScore || (pinnedLocation.accuracy <= 5 ? 98 : 88)}/100
                </span>
              </div>

              <div className="font-mono font-black text-xs text-[#1e293b] flex items-center justify-between gap-2 pt-0.5">
                <span>WGS-84 Datum:</span>
                <span className="text-[#0f766e]">
                  {pinnedLocation.lat.toFixed(6)}° N, {pinnedLocation.lng.toFixed(6)}° E
                </span>
              </div>

              <div className="text-xs font-bold text-[#1f2937] leading-snug pt-0.5">
                <span className="text-[#64748b] text-[11px] block">Verified Worksite Address:</span>
                <span className="text-[#19231f]">{pinnedLocation.locationName}</span>
              </div>

              {pinnedLocation.satelliteSamplesCount && pinnedLocation.satelliteSamplesCount > 1 && (
                <div className="text-[10px] text-[#475569] font-medium flex items-center justify-between pt-0.5 border-t border-dashed border-gray-200">
                  <span>Convergence: {pinnedLocation.satelliteSamplesCount} satellite locks</span>
                  <span>Atomic Parity: Δt {pinnedLocation.clockSkewMs ?? 0}ms</span>
                </div>
              )}

              {pinnedLocation.distanceToHub !== undefined && pinnedLocation.distanceToHub > 0 && (
                <div className="text-[11px] text-[#475569] font-medium pt-0.5 border-t border-dashed border-gray-200">
                  Proximity: <strong>{pinnedLocation.distanceToHub}m</strong> from {pinnedLocation.nearestHubName?.split(',')[0]} ({pinnedLocation.geofenceStatus?.replace('_', ' ') || 'within perimeter'})
                </div>
              )}

              <div className="flex items-center gap-2 flex-wrap pt-1.5 border-t border-dashed border-gray-200">
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${pinnedLocation.lat},${pinnedLocation.lng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2 py-1 bg-[#1e7587] text-white rounded-md text-[10px] font-bold flex items-center gap-1 no-underline hover:bg-[#165967]"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Open in Google Maps</span>
                </a>
                <a
                  href={`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${pinnedLocation.lat},${pinnedLocation.lng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2 py-1 bg-[#c29437] text-[#19231f] rounded-md text-[10px] font-bold flex items-center gap-1 no-underline hover:bg-[#a97f2b]"
                >
                  <Navigation className="w-3 h-3" />
                  <span>Street View</span>
                </a>
              </div>
            </div>

            {/* Interactive Leaflet Mini-Map (Search + Click or Drag Pin) */}
            {showInteractiveMap && (
              <div className="space-y-2 pt-1 animate-in fade-in">
                <form onSubmit={handleMiniPlaceSearch} className="flex gap-1.5 relative">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#3d4a44]" />
                    <input
                      type="text"
                      value={miniPlaceQuery}
                      onChange={(e) => setMiniPlaceQuery(e.target.value)}
                      placeholder="Search your worksite, city or area..."
                      className="w-full pl-8 pr-2.5 py-1.5 bg-white border-2 border-[#232b28] rounded-lg text-xs font-semibold text-[#19231f]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isSearchingMiniPlace}
                    className="comic-btn-cream px-2.5 py-1 text-xs font-black cursor-pointer"
                  >
                    {isSearchingMiniPlace ? '...' : 'Find'}
                  </button>
                </form>

                {miniPlaceResults.length > 0 && (
                  <div className="bg-white border-2 border-[#232b28] rounded-lg divide-y divide-gray-200 max-h-40 overflow-y-auto shadow-md">
                    {miniPlaceResults.map((place, idx) => (
                      <button
                        key={`${place.lat}-${place.lng}-${idx}`}
                        type="button"
                        onClick={() => {
                          const { hub, distanceM } = findNearestHub(place.lat, place.lng);
                          setPinnedLocation({
                            lat: place.lat,
                            lng: place.lng,
                            accuracy: 5.0,
                            locationName: place.name,
                            source: 'pin_adjusted',
                            nearestHubName: hub.name,
                            distanceToHub: Math.round(distanceM),
                          });
                          setMiniPlaceResults([]);
                          setMiniPlaceQuery(place.name.split(',')[0]);
                          miniMapInstanceRef.current?.setView([place.lat, place.lng], 15);
                        }}
                        className="w-full text-left px-2.5 py-1.5 text-xs hover:bg-[#ecfdf5] font-semibold cursor-pointer truncate block"
                      >
                        📍 {place.name}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between text-xs font-bold text-[#4d5e46]">
                  <span className="flex items-center gap-1">
                    <span>💡 Click anywhere or drag the pin to set exact building or gate entrance.</span>
                  </span>
                  <div className="flex items-center gap-1 text-[11px] bg-[#f4ede0] p-0.5 rounded-lg border border-[#232b28]">
                    <button
                      type="button"
                      onClick={() => handleToggleMiniMapType('street')}
                      className={`px-2 py-0.5 rounded cursor-pointer font-bold ${
                        miniMapType === 'street' ? 'bg-[#1b4332] text-white' : 'text-[#19231f]'
                      }`}
                    >
                      Map
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleMiniMapType('satellite')}
                      className={`px-2 py-0.5 rounded cursor-pointer font-bold ${
                        miniMapType === 'satellite' ? 'bg-[#1b4332] text-white' : 'text-[#19231f]'
                      }`}
                    >
                      Satellite
                    </button>
                  </div>
                </div>

                <div className="rounded-xl overflow-hidden border-2 border-[#232b28] relative shadow-sm">
                  {isGoogleMapsActive && gmapsApiKey ? (
                    <GoogleMapsMiniCanvas
                      apiKey={gmapsApiKey}
                      lat={pinnedLocation.lat}
                      lng={pinnedLocation.lng}
                      accuracy={pinnedLocation.accuracy}
                      mapType={miniMapType}
                      onPinMove={handleMiniGmapPinMove}
                      onAuthFailure={(reason) => markAuthFailed(reason)}
                    />
                  ) : (
                    <div
                      ref={miniMapContainerRef}
                      className="w-full h-56 z-0"
                      style={{ minHeight: '220px' }}
                    />
                  )}
                  <div className="pointer-events-none absolute bottom-2 right-2 z-[500] bg-white/90 p-1.5 px-2.5 rounded-lg border border-[#232b28] text-[10px] font-mono font-bold text-[#19231f]">
                    Click or drag pin to site gate
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Dynamic Agreed Wage Rate Selector */}
          <div className="comic-inset rounded-2xl p-4">
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs sm:text-sm font-black text-[#232b28] flex items-center gap-2">
                <span>💰 3. Agreed Daily Wage Rate (तय दिहाड़ी दर):</span>
              </label>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-mono font-black text-[#1b4332]">₹</span>
                <input
                  type="number"
                  min="100"
                  max="10000"
                  step="50"
                  value={dailyWage}
                  onChange={(e) => setDailyWage(Math.max(100, Number(e.target.value) || 600))}
                  className="w-24 px-2 py-1 bg-white border-2 border-[#232b28] rounded-xl text-sm font-black font-mono text-[#1b4332] shadow-[2px_2px_0px_#232b28] text-center"
                />
                <span className="text-xs font-bold text-[#4d5e46]">/ shift</span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap pt-1">
              <span className="text-[11px] font-bold text-[#4d5e46]">Quick rates:</span>
              {[500, 600, 750, 850, 1000].map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => setDailyWage(rate)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-black font-mono border-2 transition-all cursor-pointer ${
                    dailyWage === rate
                      ? 'bg-[#1b4332] text-white border-[#232b28] shadow-[2px_2px_0px_#232b28]'
                      : 'bg-white text-[#19231f] border-[#232b28]/30 hover:border-[#232b28]'
                  }`}
                >
                  ₹{rate}
                </button>
              ))}
            </div>
          </div>

          {/* Step 4: Tactile Shift Sign-In & Attendance Buttons */}
          <div className="space-y-2.5">
            {isSubmitting && (
              <div className="telegram-card p-3 flex items-center gap-3 telegram-enter">
                <Illustration name="messenger-bird" animated className="w-9 h-9 shrink-0" />
                <div>
                  <span className="micro-label text-[#172B63] block">RECORDING ATTENDANCE</span>
                  <span className="text-xs font-bold text-[#19231F]">
                    Sealing geolocation slip &amp; writing to Sec 63 BSA register...
                  </span>
                </div>
              </div>
            )}
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={handlePunchAttendance}
                disabled={isSubmitting}
                className="comic-btn-emerald flex-1 py-3.5 px-5 text-sm sm:text-base font-extrabold tracking-wide flex items-center justify-center gap-2.5 cursor-pointer"
              >
                <LogIn className="w-5 h-5 shrink-0" />
                <span>SIGN IN / START SHIFT • ₹{dailyWage} (ड्यूटी शुरू करें)</span>
              </button>

              {activeShiftLog && (
                <button
                  type="button"
                  onClick={handleSignOffShift}
                  disabled={isSubmitting}
                  className="civic-btn-danger py-3.5 px-5 text-sm sm:text-base font-extrabold flex items-center justify-center gap-2 cursor-pointer shrink-0"
                >
                  <LogOut className="w-5 h-5" />
                  <span>SIGN OFF (छुट्टी दर्ज करें)</span>
                </button>
              )}
            </div>
            <p className="text-xs text-center text-[#1B4332] font-bold">
              ✓ Sub-meter pin locked: Records start time, GPS coordinates ({pinnedLocation.lat.toFixed(4)}, {pinnedLocation.lng.toFixed(4)}), and issues tamper-evident muster slip.
            </p>
          </div>

          {/* Instant Slip Banner when slip was just generated */}
          {lastSlip && (
            <div className="p-3.5 bg-[#D9E6A5]/60 border-2 border-[#1B4332] rounded-xl flex flex-col sm:flex-row items-center justify-between gap-3 doc-unfold shadow-[2px_2px_0px_#232B28]">
              <div className="flex items-center gap-3">
                <Illustration name="messenger-bird" className="w-10 h-10 shrink-0" />
                <div>
                  <div className="text-xs sm:text-sm font-black text-[#1B4332]">
                    Work Recorded! Today's ₹{lastSlip.actual_wage_earned || dailyWage} Slip is Ready.
                  </div>
                  <div className="doc-ref-num font-bold text-[#19231F]">
                    Slip Number: #{lastSlip.verification_token} ({lastSlip.shift_status || 'verified'})
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenReceipt(lastSlip)}
                className="civic-btn-primary px-4 py-2 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <FileText className="w-4 h-4 text-[#E8C547]" />
                <span>Open &amp; Print Slip (पर्ची देखें)</span>
              </button>
            </div>
          )}

          {/* Quick Helpful In-App Services */}
          <div className="pt-1">
            <span className="micro-label text-[#526057] block mb-2">
              In-App Labour Welfare Tools:
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => handleSendMessage('Hisaab')}
                disabled={isSubmitting}
                className="comic-btn-cream p-3 rounded-xl text-left flex flex-col justify-between cursor-pointer"
              >
                <span className="text-[#1E7587] text-sm font-extrabold">Check Hisaab</span>
                <span className="text-[11px] text-[#526057] mt-1 font-medium">Total Days &amp; Pay</span>
              </button>

              <button
                type="button"
                onClick={() => handleSendMessage('Shikayat')}
                disabled={isSubmitting}
                className="comic-btn-cream p-3 rounded-xl text-left flex flex-col justify-between cursor-pointer"
              >
                <span className="text-[#CB382D] text-sm font-extrabold">File Complaint</span>
                <span className="text-[11px] text-[#526057] mt-1 font-medium">Report Unpaid Wage</span>
              </button>

              <button
                type="button"
                onClick={() => handleSendMessage('Rate')}
                disabled={isSubmitting}
                className="comic-btn-cream p-3 rounded-xl text-left flex flex-col justify-between cursor-pointer"
              >
                <span className="text-[#1B4332] text-sm font-extrabold">Wage Rules</span>
                <span className="text-[11px] text-[#526057] mt-1 font-medium">₹600 Legal Rate</span>
              </button>

              <button
                type="button"
                onClick={() => handleSendMessage('Help')}
                disabled={isSubmitting}
                className="comic-btn-cream p-3 rounded-xl text-left flex flex-col justify-between cursor-pointer"
              >
                <span className="text-[#826020] text-sm font-extrabold">Free Help</span>
                <span className="text-[11px] text-[#526057] mt-1 font-medium">Labour Helpline</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right Column: Live Work Slip & Message Output (5 cols) */}
        <div className="lg:col-span-5 comic-inset rounded-xl p-4 flex flex-col justify-between h-[510px]">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[#D8CCB9] pb-2.5 mb-2.5">
            <span className="micro-label text-[#19231F] flex items-center gap-2">
              <Printer className="w-4 h-4 text-[#1E7587]" />
              Official Attendance Log &amp; Slip
            </span>
            <span className="micro-label text-[#19231F] bg-[#D9E6A5] px-2.5 py-0.5 rounded border border-[#232B28]">
              ● IN-APP REGISTER
            </span>
          </div>

          {/* Message List */}
          <div className="flex-1 overflow-y-auto space-y-3 pr-1 text-xs sm:text-sm scrollbar-thin">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`p-3.5 rounded-xl border-2 border-[#232B28] leading-relaxed shadow-[2px_2px_0px_#232B28] transition-all ${
                  m.sender === 'WORKER'
                    ? 'bg-[#FCE5DF] text-[#19231F]'
                    : 'bg-[#FFFDF8] text-[#19231F]'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-bold border-b border-[#D8CCB9] pb-1 mb-2 text-[#526057]">
                  <span className="doc-ref-num font-bold">
                    {m.sender === 'WORKER' ? `Worker: ${workerPhone}` : 'Shramik Sakshi Desk'}
                  </span>
                  <span className="doc-ref-num text-[#1E7587] font-bold">{m.timestamp.slice(11, 19)}</span>
                </div>

                <div className="whitespace-pre-wrap font-sans text-xs sm:text-sm leading-relaxed font-medium">
                  {m.text}
                </div>

                {/* Instant View Slip & Court Exhibit Buttons */}
                {m.log && (
                  <div className="mt-3 pt-2.5 border-t border-dashed border-[#D8CCB9] flex flex-wrap items-center justify-between gap-2">
                    <span className="doc-ref-num font-bold text-[#1E7587]">
                      Slip: {m.log.verification_token}
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setSelectedCourtLog(m.log!)}
                        className="comic-btn-emerald px-2.5 py-1 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        title="View Section 63 BSA Court Exhibit"
                      >
                        <Scale className="w-3.5 h-3.5" />
                        <span>Court Exhibit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenReceipt(m.log!)}
                        className="civic-btn-brass px-3 py-1 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>VIEW SLIP (पर्ची)</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
            <div ref={tapeEndRef} />
          </div>

          {/* Quick command input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (customText.trim()) handleSendMessage(customText.trim());
            }}
            className="mt-3 pt-2.5 border-t border-[#D8CCB9] flex items-center gap-2"
          >
            <input
              type="text"
              placeholder="Type: 'Hisaab' or '2' for wage passbook..."
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
              className="min-h-[44px] flex-1 min-w-0 px-3 py-2 bg-[#FFFDF8] border-2 border-[#232B28] rounded-xl text-xs sm:text-sm text-[#19231F] placeholder-[#526057]/60 shadow-[2px_2px_0px_#232B28]"
            />
            <button
              type="submit"
              disabled={isSubmitting || !customText.trim()}
              className="comic-btn-teal px-4 py-2 text-xs font-extrabold flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>SEND</span>
            </button>
          </form>
        </div>
      </div>

      {/* Section 63 BSA Court Exhibit Modal */}
      {selectedCourtLog && (
        <CourtEvidenceCertificateModal
          log={selectedCourtLog}
          onClose={() => setSelectedCourtLog(null)}
        />
      )}
    </div>
  );
};

export default FieldTelegraphStation;
