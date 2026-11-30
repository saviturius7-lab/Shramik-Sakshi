import React, { useEffect, useMemo, useRef, useState } from 'react';
import { UserRole, WorkLog } from '../types';
import {
  Compass,
  FileText,
  Crosshair,
  ShieldCheck,
  Navigation,
  Maximize2,
  Minimize2,
  LocateFixed,
  Scale,
  Search,
  Layers,
  MapPin,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Settings,
  Lock,
  Unlock,
  Ruler,
  Route as RouteIcon,
  X,
  Flame,
  RotateCw,
  Box,
} from 'lucide-react';
import L from 'leaflet';
import { useLanguage } from '../context/LanguageContext';
import { useGoogleMapsKey } from '../hooks/useGoogleMapsKey';
import {
  GoogleMapsWorksiteCanvas,
  GoogleMapTravelMode,
} from './GoogleMapsWorksiteCanvas';
import {
  VectorGisWorksiteCanvas,
  VectorMapStyle,
  isWebGLSupported,
} from './VectorGisWorksiteCanvas';
import {
  HighAccuracyPosition,
  KNOWN_HUBS,
  PlaceSearchResult,
  GeolocationPermissionDiagnostic,
  calculateDistanceMeters,
  findNearestHub,
  inspectLocationPermission,
  requestSmartLocation,
  reverseGeocodeCoordinates,
  searchPlaces,
} from '../utils/geolocation';
import { CourtEvidenceCertificateModal } from './CourtEvidenceCertificateModal';

export interface SelectedMapPinPayload {
  lat: number;
  lng: number;
  accuracy: number;
  locationName: string;
  source: 'hardware_gps' | 'pin_adjusted' | 'manual_preset';
}

interface LiveMapProps {
  logs: WorkLog[];
  selectedWorker: string;
  userRole?: UserRole;
  onOpenReceipt: (log: WorkLog) => void;
  onAttendanceAction?: (id: string, action: 'acknowledge' | 'dispute') => void;
  onUseLocationForAttendance?: (pin: SelectedMapPinPayload) => void;
}

type MapLayerStyle = 'voyager' | 'street' | 'satellite';
type PinStatusFilter = 'all' | 'verified' | 'pending' | 'disputed';

interface PositionedLog {
  log: WorkLog;
  rawLat: number;
  rawLng: number;
  displayLat: number;
  displayLng: number;
  wasSpread: boolean;
}

interface DroppedPinState {
  lat: number;
  lng: number;
  accuracy: number;
  locationName: string;
  nearestHubName: string;
  distanceToHubM: number;
  source: 'hardware_gps' | 'pin_adjusted' | 'network_approx';
}

function getLogCategory(log: WorkLog): 'verified' | 'pending' | 'disputed' {
  if (log.verification_status === 'attendance_disputed' || log.status === 'disputed') {
    return 'disputed';
  }
  if (log.verification_status === 'attendance_acknowledged' || log.status === 'verified') {
    return 'verified';
  }
  return 'pending';
}

function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

/**
 * Deterministic small spiral spread for overlapping pins at the same worksite
 * so multiple workers remain individually visible & clickable without hiding each other.
 */
function spreadOverlappingLogs(logs: WorkLog[]): PositionedLog[] {
  const buckets = new Map<string, WorkLog[]>();

  logs.forEach((log) => {
    const lat = Number(log.latitude);
    const lng = Number(log.longitude);
    if (isNaN(lat) || isNaN(lng)) return;
    const key = `${lat.toFixed(4)}:${lng.toFixed(4)}`;
    const group = buckets.get(key);
    if (group) {
      group.push(log);
    } else {
      buckets.set(key, [log]);
    }
  });

  const positioned: PositionedLog[] = [];
  buckets.forEach((group) => {
    group.forEach((log, index) => {
      const rawLat = Number(log.latitude);
      const rawLng = Number(log.longitude);
      if (group.length === 1 || index === 0) {
        positioned.push({
          log,
          rawLat,
          rawLng,
          displayLat: rawLat,
          displayLng: rawLng,
          wasSpread: false,
        });
      } else {
        const angle = (index * 2 * Math.PI) / Math.max(group.length - 1, 1);
        const metersOffset = 18 + Math.floor((index - 1) / 6) * 12;
        const dLat = (metersOffset / 111320) * Math.cos(angle);
        const dLng =
          (metersOffset / (111320 * Math.max(0.2, Math.cos((rawLat * Math.PI) / 180)))) *
          Math.sin(angle);
        positioned.push({
          log,
          rawLat,
          rawLng,
          displayLat: rawLat + dLat,
          displayLng: rawLng + dLng,
          wasSpread: true,
        });
      }
    });
  });

  return positioned;
}

export const LiveMap: React.FC<LiveMapProps> = ({
  logs,
  selectedWorker,
  userRole = 'worker',
  onOpenReceipt,
  onAttendanceAction,
  onUseLocationForAttendance,
}) => {
  const { t } = useLanguage();
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const circlesLayerRef = useRef<L.LayerGroup | null>(null);
  const geofenceLayerRef = useRef<L.LayerGroup | null>(null);
  const userLocLayerRef = useRef<L.LayerGroup | null>(null);
  const measureLayerRef = useRef<L.LayerGroup | null>(null);

  const markerByLogIdRef = useRef<Map<string, L.Marker>>(new Map());
  const circleByLogIdRef = useRef<Map<string, L.Circle>>(new Map());
  const tileLayersRef = useRef<{
    voyager: L.TileLayer;
    street: L.TileLayer;
    satellite: L.TileLayer;
  } | null>(null);

  // Track whether we have done the initial auto-fit for the current selectedWorker
  const lastAutoFittedWorkerRef = useRef<string | null>(null);
  const hasAutoFittedInitialRef = useRef<boolean>(false);

  const [activeSite, setActiveSite] = useState<WorkLog | null>(null);
  const [courtExhibitLog, setCourtExhibitLog] = useState<WorkLog | null>(null);
  const [mapType, setMapType] = useState<MapLayerStyle>('voyager');
  const [gmapTypeId, setGmapTypeId] = useState<'roadmap' | 'satellite' | 'hybrid' | 'terrain'>('roadmap');
  const [vectorStyle, setVectorStyle] = useState<VectorMapStyle>('vector3d');
  const [is3DMode, setIs3DMode] = useState(true);
  const [heatmapEnabled, setHeatmapEnabled] = useState(false);
  const [crosshairMode, setCrosshairMode] = useState(false);
  const [measureMode, setMeasureMode] = useState(false);
  const [rotateDeltaNonce, setRotateDeltaNonce] = useState<{ delta: number; nonce: number } | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState<boolean>(() => !isWebGLSupported());
  const [routeEnabled, setRouteEnabled] = useState(true);
  const [travelMode, setTravelMode] = useState<GoogleMapTravelMode>('DRIVING');
  const [flyToRequest, setFlyToRequest] = useState<{ lat: number; lng: number; zoom: number; nonce: number } | null>(null);
  const [fitAllNonce, setFitAllNonce] = useState(0);
  const [statusFilter, setStatusFilter] = useState<PinStatusFilter>('all');
  const [pinSearch, setPinSearch] = useState('');
  const [showGeofences, setShowGeofences] = useState(true);
  const [isExpanded, setIsExpanded] = useState(false);

  const { apiKey: gmapsApiKey, markAuthFailed } = useGoogleMapsKey();
  const isGoogleMapsActive = Boolean(gmapsApiKey);
  const isVectorWebGLActive = !isGoogleMapsActive && !webglUnavailable;

  // Interactive Local GPS Permission & Locate State
  const [permissionDiag, setPermissionDiag] = useState<GeolocationPermissionDiagnostic | null>(null);
  const [isLocatingUser, setIsLocatingUser] = useState(false);
  const [locateStatus, setLocateStatus] = useState<string | null>(null);
  const [hoveredLogId, setHoveredLogId] = useState<string | null>(null);

  // Interactive Click-to-Pin & Place Search State
  const [dropPinMode, setDropPinMode] = useState(true);
  const [droppedPin, setDroppedPin] = useState<DroppedPinState | null>(null);
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState<PlaceSearchResult[]>([]);
  const [isSearchingPlaces, setIsSearchingPlaces] = useState(false);
  const [tileNotice, setTileNotice] = useState<string | null>(null);

  const validLocations = useMemo(() => {
    return logs.filter(
      (l) =>
        l.latitude !== null &&
        l.longitude !== null &&
        !isNaN(Number(l.latitude)) &&
        !isNaN(Number(l.longitude))
    );
  }, [logs]);

  const filteredLocations = useMemo(() => {
    const query = pinSearch.trim().toLowerCase();
    return validLocations.filter((l) => {
      if (statusFilter !== 'all' && getLogCategory(l) !== statusFilter) {
        return false;
      }
      if (!query) return true;
      return (
        (l.location_name || '').toLowerCase().includes(query) ||
        l.phone_number.toLowerCase().includes(query) ||
        (l.worker_name || '').toLowerCase().includes(query) ||
        (l.verification_token || '').toLowerCase().includes(query)
      );
    });
  }, [validLocations, statusFilter, pinSearch]);

  const positionedLogs = useMemo(() => spreadOverlappingLogs(filteredLocations), [filteredLocations]);

  // Keep selected activeSite synchronized when logs refresh (e.g. after Acknowledge/Dispute)
  useEffect(() => {
    if (!activeSite) return;
    const latest = logs.find((l) => l.id === activeSite.id);
    if (latest && latest !== activeSite) {
      setActiveSite(latest);
    }
  }, [logs, activeSite]);

  // Inspect local location permission on mount & on native permission updates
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

  // Place a custom inspection / attendance pin at any map coordinate
  const placeCustomPinAt = async (
    lat: number,
    lng: number,
    accuracy = 5.0,
    source: 'hardware_gps' | 'pin_adjusted' | 'network_approx' = 'pin_adjusted',
    knownName?: string
  ) => {
    const cleanLat = Number(lat.toFixed(6));
    const cleanLng = Number(lng.toFixed(6));
    const { hub, distanceM } = findNearestHub(cleanLat, cleanLng);

    setDroppedPin({
      lat: cleanLat,
      lng: cleanLng,
      accuracy,
      locationName: knownName || `Resolving street address (${cleanLat.toFixed(4)}°, ${cleanLng.toFixed(4)}°)...`,
      nearestHubName: hub.name,
      distanceToHubM: Math.round(distanceM),
      source,
    });

    if (!knownName) {
      const resolved = await reverseGeocodeCoordinates(cleanLat, cleanLng);
      setDroppedPin((prev) =>
        prev && Math.abs(prev.lat - cleanLat) < 0.0001 && Math.abs(prev.lng - cleanLng) < 0.0001
          ? { ...prev, locationName: resolved }
          : prev
      );
    }
  };

  // Initialize Leaflet fallback map ONLY when both Google Maps key is inactive AND WebGL is unavailable
  useEffect(() => {
    if (isGoogleMapsActive || isVectorWebGLActive) {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        markersLayerRef.current = null;
        circlesLayerRef.current = null;
        geofenceLayerRef.current = null;
        userLocLayerRef.current = null;
        measureLayerRef.current = null;
        tileLayersRef.current = null;
      }
      return;
    }

    const container = mapContainerRef.current;
    if (!container) return;

    if (!mapInstanceRef.current) {
      const initialLat = validLocations.length > 0 ? Number(validLocations[0].latitude) : 20.5937;
      const initialLng = validLocations.length > 0 ? Number(validLocations[0].longitude) : 78.9629;
      const initialZoom = validLocations.length > 0 ? 11 : 5;

      const map = L.map(container, {
        center: [initialLat, initialLng],
        zoom: initialZoom,
        zoomControl: false,
        maxZoom: 19,
        minZoom: 3,
        zoomSnap: 0.25,
        zoomDelta: 0.5,
        wheelPxPerZoomLevel: 65,
        wheelDebounceTime: 25,
        inertia: true,
        inertiaDeceleration: 2400,
        inertiaMaxSpeed: 1800,
        zoomAnimation: true,
        fadeAnimation: true,
        markerZoomAnimation: true,
      });

      L.control.zoom({ position: 'topright' }).addTo(map);
      L.control.scale({ imperial: false, metric: true, position: 'bottomleft' }).addTo(map);

      let tileErrorCount = 0;
      const attachTileEvents = (layer: L.TileLayer) => {
        layer.on('tileload', () => {
          tileErrorCount = 0;
          setTileNotice(null);
        });
        layer.on('tileerror', () => {
          tileErrorCount += 1;
          if (tileErrorCount >= 4) {
            setTileNotice('Tile server slow or offline — try switching map style or check network.');
          }
        });
        return layer;
      };

      const voyagerLayer = attachTileEvents(
        L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
          attribution: '&copy; OpenStreetMap &copy; CARTO | Shramik Sakshi',
          subdomains: 'abcd',
          maxZoom: 19,
        })
      );

      const streetLayer = attachTileEvents(
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap | Shramik Sakshi',
          maxZoom: 19,
        })
      );

      const satelliteLayer = attachTileEvents(
        L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          {
            attribution: '&copy; Esri World Imagery | Shramik Sakshi',
            maxZoom: 19,
          }
        )
      );

      voyagerLayer.addTo(map);
      tileLayersRef.current = {
        voyager: voyagerLayer,
        street: streetLayer,
        satellite: satelliteLayer,
      };

      geofenceLayerRef.current = L.layerGroup().addTo(map);
      circlesLayerRef.current = L.layerGroup().addTo(map);
      measureLayerRef.current = L.layerGroup().addTo(map);
      markersLayerRef.current = L.layerGroup().addTo(map);
      userLocLayerRef.current = L.layerGroup().addTo(map);
      mapInstanceRef.current = map;

      // Ensure tiles size correctly right after initial paint
      requestAnimationFrame(() => {
        map.invalidateSize({ animate: false });
      });
    }

    const observer = new ResizeObserver(() => {
      mapInstanceRef.current?.invalidateSize({ animate: false });
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [isGoogleMapsActive, isVectorWebGLActive]);

  // Attach interactive click-on-map listener based on dropPinMode
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || isGoogleMapsActive || isVectorWebGLActive) return;

    const handleMapClick = (e: L.LeafletMouseEvent) => {
      if (!dropPinMode) return;
      placeCustomPinAt(e.latlng.lat, e.latlng.lng, 4.5, 'pin_adjusted');
    };

    map.on('click', handleMapClick);
    return () => {
      map.off('click', handleMapClick);
    };
  }, [dropPinMode, isGoogleMapsActive, isVectorWebGLActive]);

  // Render geofence hub boundaries cleanly (click hub circle to jump / inspect hub)
  useEffect(() => {
    const geofenceLayer = geofenceLayerRef.current;
    const map = mapInstanceRef.current;
    if (!geofenceLayer || !map) return;
    geofenceLayer.clearLayers();

    if (!showGeofences) return;

    KNOWN_HUBS.forEach((hub) => {
      const boundary = L.circle([hub.lat, hub.lng], {
        radius: hub.radiusM,
        color: '#1e7587',
        fillColor: '#1e7587',
        fillOpacity: 0.05,
        weight: 1.5,
        dashArray: '6, 6',
        interactive: true,
      });
      boundary.bindTooltip(`Authorized Worksite Zone: ${hub.name.split('(')[0].trim()} (${(hub.radiusM / 1000).toFixed(1)}km)`, {
        direction: 'top',
        sticky: true,
      });
      boundary.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        map.flyTo([hub.lat, hub.lng], 14, { animate: true, duration: 0.7 });
        placeCustomPinAt(hub.lat, hub.lng, 5.0, 'pin_adjusted', hub.name);
      });
      geofenceLayer.addLayer(boundary);
    });
  }, [showGeofences, isGoogleMapsActive]);

  // Build work-log pins cleanly WITHOUT clearing on hover/active click!
  useEffect(() => {
    const map = mapInstanceRef.current;
    const markersLayer = markersLayerRef.current;
    const circlesLayer = circlesLayerRef.current;

    if (!map || !markersLayer || !circlesLayer) return;

    markersLayer.clearLayers();
    circlesLayer.clearLayers();
    markerByLogIdRef.current.clear();
    circleByLogIdRef.current.clear();

    const bounds = L.latLngBounds([]);

    positionedLogs.forEach(({ log, rawLat, rawLng, displayLat, displayLng, wasSpread }) => {
      bounds.extend([rawLat, rawLng]);
      const accuracyMeters = Number(log.gps_accuracy_meters) || 8.0;
      const isHardware = log.telemetry_source === 'hardware_gps';
      const category = getLogCategory(log);

      const pinBg =
        category === 'disputed'
          ? '#9b2226'
          : category === 'verified'
          ? '#1b4332'
          : '#b45309';

      const ringColor =
        category === 'disputed'
          ? '#ef4444'
          : isHardware
          ? '#10b981'
          : '#d97706';

      const circle = L.circle([rawLat, rawLng], {
        radius: Math.max(accuracyMeters, 8),
        color: ringColor,
        fillColor: ringColor,
        fillOpacity: 0.14,
        weight: 1.5,
        dashArray: isHardware ? undefined : '4, 4',
      });
      circlesLayer.addLayer(circle);
      circleByLogIdRef.current.set(log.id, circle);

      if (wasSpread) {
        const tether = L.polyline(
          [
            [rawLat, rawLng],
            [displayLat, displayLng],
          ],
          {
            color: '#232b28',
            weight: 1.25,
            dashArray: '3, 3',
            opacity: 0.65,
          }
        );
        circlesLayer.addLayer(tether);
      }

      const customIcon = L.divIcon({
        className: 'custom-vintage-pin',
        html: `
          <div style="position: relative; width: 36px; height: 36px; cursor: pointer;">
            <div style="
              background: ${pinBg};
              color: #ffffff;
              border: 2.5px solid #232b28;
              border-radius: 50% 50% 50% 0;
              transform: rotate(-45deg);
              width: 30px;
              height: 30px;
              display: flex;
              align-items: center;
              justify-content: center;
              box-shadow: 2px 2px 0px #232b28;
              margin: 3px;
            ">
              <span style="transform: rotate(45deg); font-size: 13px;">${category === 'disputed' ? '⚠️' : '📍'}</span>
            </div>
            <div style="
              position: absolute;
              bottom: -2px;
              right: -4px;
              background: ${isHardware ? '#059669' : '#b45309'};
              color: white;
              font-size: 9px;
              font-weight: 800;
              padding: 1px 4px;
              border-radius: 5px;
              border: 1px solid #1c2421;
              white-space: nowrap;
              font-family: monospace;
            ">
              ±${Math.round(accuracyMeters)}m
            </div>
          </div>
        `,
        iconSize: [36, 36],
        iconAnchor: [18, 36],
        popupAnchor: [0, -34],
      });

      const marker = L.marker([displayLat, displayLng], {
        icon: customIcon,
        zIndexOffset: 0,
      });

      const grade =
        log.evidence_grade || (accuracyMeters <= 5 ? 'JUDICIAL_GRADE' : 'EVIDENTIARY_GRADE');
      const score = log.evidence_confidence_score || (accuracyMeters <= 5 ? 98 : 88);

      const popupContent = `
        <div style="font-family: 'Inter', system-ui, sans-serif; min-width: 235px; padding: 6px 4px; background: #fffef9; color: #232b28;">
          <div style="border-bottom: 1.5px solid #232b28; padding-bottom: 5px; margin-bottom: 6px;">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px;">
              <span style="font-size: 10px; color: ${isHardware ? '#059669' : '#b45309'}; font-weight: 900; text-transform: uppercase;">
                ${isHardware ? 'JUDICIAL GNSS FIX' : 'WORKSITE PIN'}
              </span>
              <span style="font-size: 10px; font-weight: 800; background: #e0f2fe; color: #0284c7; padding: 1px 5px; border-radius: 4px; border: 1px solid #0284c7;">
                ±${accuracyMeters.toFixed(1)}m
              </span>
            </div>
            <h4 style="font-weight: 900; margin: 3px 0 0 0; color: #232b28; font-size: 13px; line-height: 1.3;">
              ${log.location_name || 'Work Site'}
            </h4>
          </div>

          <div style="background: #f0fdf4; border: 1px solid #bbf7d0; padding: 5px 6px; border-radius: 5px; margin-bottom: 6px; font-size: 10px;">
            <div style="font-weight: 900; color: #166534; display: flex; justify-content: space-between;">
              <span>SEC 63 BSA: ${grade.replace('_', ' ')}</span>
              <span>${score}/100</span>
            </div>
            <div style="color: #475569; font-size: 9px; margin-top: 2px;">
              WGS-84 Datum · Clock Δt ${log.clock_skew_ms ?? 0}ms
            </div>
          </div>

          <div style="background: #f8fafc; padding: 5px 6px; border-radius: 5px; border: 1px solid #cbd5e1; margin-bottom: 6px;">
            <div style="font-family: monospace; font-size: 11px; color: #0f172a; font-weight: 800;">
              Lat: ${rawLat.toFixed(6)}° N
            </div>
            <div style="font-family: monospace; font-size: 11px; color: #0f172a; font-weight: 800;">
              Lng: ${rawLng.toFixed(6)}° E
            </div>
          </div>

          <div style="font-size: 11px; color: #334155; margin-bottom: 3px;">
            <strong>Worker:</strong> <span style="font-family: monospace; font-weight: 700;">${log.worker_name ? `${log.worker_name} · ` : ''}${log.phone_number}</span>
          </div>
          <div style="font-size: 11px; color: #166534; font-weight: 800; margin-bottom: 4px;">
            Daily Wage: ₹${(Number(log.actual_wage_earned ?? log.estimated_wage) || 600).toFixed(2)}
          </div>
          <div style="font-family: monospace; font-size: 10px; color: #1e7587; font-weight: bold; border-top: 1px dashed #cbd5e1; padding-top: 4px;">
            Docket: #${log.verification_token}
          </div>
        </div>
      `;

      marker.bindPopup(popupContent);
      marker.on('click', () => {
        setActiveSite(log);
        map.flyTo([displayLat, displayLng], Math.max(map.getZoom(), 15), {
          animate: true,
          duration: 0.6,
          easeLinearity: 0.25,
        });
        marker.openPopup();
      });

      markersLayer.addLayer(marker);
      markerByLogIdRef.current.set(log.id, marker);
    });

    // Auto-fit bounds ONLY on initial valid pin load or when selectedWorker changes
    const shouldAutoFit =
      positionedLogs.length > 0 &&
      bounds.isValid() &&
      (!hasAutoFittedInitialRef.current || lastAutoFittedWorkerRef.current !== selectedWorker);

    if (shouldAutoFit) {
      hasAutoFittedInitialRef.current = true;
      lastAutoFittedWorkerRef.current = selectedWorker;
      map.flyToBounds(bounds, {
        padding: [48, 48],
        maxZoom: 14,
        duration: 0.7,
        easeLinearity: 0.25,
      });
    }
  }, [positionedLogs, selectedWorker, isGoogleMapsActive]);

  // Lightweight in-place highlight when hovering/selecting without rebuilding markers or moving camera
  useEffect(() => {
    circleByLogIdRef.current.forEach((circle, id) => {
      const highlighted = hoveredLogId === id || activeSite?.id === id;
      circle.setStyle({
        fillOpacity: highlighted ? 0.34 : 0.14,
        weight: highlighted ? 2.5 : 1.5,
      });
    });
    markerByLogIdRef.current.forEach((marker, id) => {
      const highlighted = hoveredLogId === id || activeSite?.id === id;
      marker.setZIndexOffset(highlighted ? 600 : 0);
    });
  }, [hoveredLogId, activeSite?.id]);

  // Render dropped/user pin and dashed geodesic distance line to active site
  useEffect(() => {
    const userLayer = userLocLayerRef.current;
    const measureLayer = measureLayerRef.current;
    if (!userLayer || !measureLayer) return;

    userLayer.clearLayers();
    measureLayer.clearLayers();

    if (droppedPin) {
      const accuracyCircle = L.circle([droppedPin.lat, droppedPin.lng], {
        radius: Math.max(droppedPin.accuracy, 5),
        color: '#2563eb',
        fillColor: '#60a5fa',
        fillOpacity: 0.22,
        weight: 2,
      });

      const pinIcon = L.divIcon({
        className: 'custom-user-drop-pin',
        html: `
          <div style="position: relative; width: 32px; height: 32px;">
            <div style="
              width: 22px;
              height: 22px;
              background: ${droppedPin.source === 'hardware_gps' ? '#2563eb' : '#dc2626'};
              border: 3px solid #ffffff;
              border-radius: 50%;
              box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);
              margin: 5px;
            "></div>
          </div>
        `,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });

      const droppedMarker = L.marker([droppedPin.lat, droppedPin.lng], {
        icon: pinIcon,
        draggable: true,
        zIndexOffset: 900,
      });

      droppedMarker.bindPopup(`
        <div style="font-family: 'Inter', sans-serif; min-width: 200px; padding: 4px;">
          <strong style="color: ${droppedPin.source === 'hardware_gps' ? '#1e40af' : '#9b2226'}; font-size: 12px;">
            ${droppedPin.source === 'hardware_gps' ? '📡 Your Live Device Location' : '📍 Custom Map Inspection Pin'}
          </strong>
          <div style="font-size: 11px; margin-top: 3px; color: #19231f; font-weight: 600;">
            ${droppedPin.locationName}
          </div>
          <div style="font-family: monospace; font-size: 10px; color: #475569; margin-top: 3px;">
            ${droppedPin.lat.toFixed(6)}°, ${droppedPin.lng.toFixed(6)}° (±${droppedPin.accuracy}m)
          </div>
          <div style="font-size: 10px; color: #1b4332; font-weight: 700; margin-top: 3px;">
            ${formatDistance(droppedPin.distanceToHubM)} from ${droppedPin.nearestHubName.split('(')[0].trim()}
          </div>
        </div>
      `);

      droppedMarker.on('dragend', () => {
        const pos = droppedMarker.getLatLng();
        placeCustomPinAt(pos.lat, pos.lng, 4.5, 'pin_adjusted');
      });

      userLayer.addLayer(accuracyCircle);
      userLayer.addLayer(droppedMarker);

      // Draw geodesic line between dropped/user pin and selected activeSite
      if (activeSite && activeSite.latitude !== null && activeSite.longitude !== null) {
        const siteLat = Number(activeSite.latitude);
        const siteLng = Number(activeSite.longitude);
        const distM = calculateDistanceMeters(droppedPin.lat, droppedPin.lng, siteLat, siteLng);
        const line = L.polyline(
          [
            [droppedPin.lat, droppedPin.lng],
            [siteLat, siteLng],
          ],
          {
            color: '#2563eb',
            weight: 2.5,
            dashArray: '6, 6',
            opacity: 0.85,
          }
        );
        line.bindTooltip(`Distance to site: ${formatDistance(distM)}`, {
          permanent: true,
          direction: 'center',
          className: 'bg-white px-2 py-0.5 border border-[#2563eb] rounded text-[11px] font-bold',
        });
        measureLayer.addLayer(line);
      }
    }
  }, [droppedPin, activeSite, isGoogleMapsActive]);

  const handleToggleMapType = (type: MapLayerStyle) => {
    const map = mapInstanceRef.current;
    const layers = tileLayersRef.current;
    if (!map || !layers) return;

    Object.values(layers).forEach((l) => {
      if (map.hasLayer(l)) map.removeLayer(l);
    });
    map.addLayer(layers[type]);
    setMapType(type);
  };

  const handleFlyToPin = (item: PositionedLog) => {
    setActiveSite(item.log);
    if (isGoogleMapsActive || isVectorWebGLActive) {
      setFlyToRequest({ lat: item.displayLat, lng: item.displayLng, zoom: 16, nonce: Date.now() });
      return;
    }
    const map = mapInstanceRef.current;
    if (!map) return;
    map.flyTo([item.displayLat, item.displayLng], 16, {
      animate: true,
      duration: 0.75,
      easeLinearity: 0.25,
    });
    const marker = markerByLogIdRef.current.get(item.log.id);
    if (marker) {
      setTimeout(() => {
        marker.openPopup();
      }, 360);
    }
  };

  const handleFitAllPins = () => {
    if (isGoogleMapsActive || isVectorWebGLActive) {
      setFitAllNonce((n) => n + 1);
      return;
    }
    const map = mapInstanceRef.current;
    if (!map) return;
    const pts: [number, number][] = positionedLogs.map((p) => [p.rawLat, p.rawLng]);
    if (droppedPin) pts.push([droppedPin.lat, droppedPin.lng]);
    if (pts.length === 0) {
      map.flyTo([20.5937, 78.9629], 5, { animate: true, duration: 0.7 });
      return;
    }
    const bounds = L.latLngBounds(pts);
    if (bounds.isValid()) {
      map.flyToBounds(bounds, {
        padding: [48, 48],
        maxZoom: 15,
        duration: 0.75,
        easeLinearity: 0.25,
      });
    }
  };

  const handleToggleExpand = () => {
    setIsExpanded((prev) => !prev);
    setTimeout(() => {
      mapInstanceRef.current?.invalidateSize({ animate: true });
    }, 150);
  };

  const handleLocateMe = async () => {
    setIsLocatingUser(true);
    setLocateStatus('Requesting local GPS permission...');

    const result = await requestSmartLocation((status) => {
      setLocateStatus(status);
    });
    setPermissionDiag(result.diagnostic);

    if (result.granted && result.position) {
      const pos: HighAccuracyPosition = result.position;
      setLocateStatus(`GPS Locked! ${pos.locationName} (±${pos.accuracy}m)`);
      const { hub, distanceM } = findNearestHub(pos.latitude, pos.longitude);
      setDroppedPin({
        lat: pos.latitude,
        lng: pos.longitude,
        accuracy: pos.accuracy,
        locationName: pos.locationName,
        nearestHubName: hub.name,
        distanceToHubM: Math.round(distanceM),
        source: 'hardware_gps',
      });

      if (isGoogleMapsActive || isVectorWebGLActive) {
        setFlyToRequest({ lat: pos.latitude, lng: pos.longitude, zoom: 16, nonce: Date.now() });
      } else {
        mapInstanceRef.current?.flyTo([pos.latitude, pos.longitude], 16.5, {
          animate: true,
          duration: 0.9,
          easeLinearity: 0.25,
        });
      }
    } else if (result.networkFallback) {
      const net = result.networkFallback;
      const { hub, distanceM } = findNearestHub(net.latitude, net.longitude);
      setDroppedPin({
        lat: net.latitude,
        lng: net.longitude,
        accuracy: net.accuracyM,
        locationName: net.locationName,
        nearestHubName: hub.name,
        distanceToHubM: Math.round(distanceM),
        source: 'network_approx',
      });
      setCrosshairMode(true);
      setLocateStatus(
        `Preview frame blocked hardware GPS — centered via network fix (${net.city}). Pan crosshair or drag pin to exact gate, or open Direct Tab for ±3m GNSS.`
      );
      if (isGoogleMapsActive || isVectorWebGLActive) {
        setFlyToRequest({ lat: net.latitude, lng: net.longitude, zoom: 14, nonce: Date.now() });
      } else {
        mapInstanceRef.current?.flyTo([net.latitude, net.longitude], 14, { animate: true, duration: 0.8 });
      }
    } else {
      setLocateStatus(result.errorMessage || result.diagnostic.summary);
    }

    setIsLocatingUser(false);
  };

  const handlePlaceSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!placeQuery.trim()) {
      setPlaceResults([]);
      return;
    }
    setIsSearchingPlaces(true);
    const results = await searchPlaces(placeQuery);
    setPlaceResults(results);
    setIsSearchingPlaces(false);
  };

  const handleSelectSearchPlace = (place: PlaceSearchResult) => {
    setPlaceResults([]);
    setPlaceQuery(place.name.split(',')[0]);
    placeCustomPinAt(place.lat, place.lng, 5.0, 'pin_adjusted', place.name);
    if (isGoogleMapsActive || isVectorWebGLActive) {
      setFlyToRequest({ lat: place.lat, lng: place.lng, zoom: 15, nonce: Date.now() });
    } else {
      mapInstanceRef.current?.flyTo([place.lat, place.lng], 15, {
        animate: true,
        duration: 0.8,
        easeLinearity: 0.25,
      });
    }
  };

  const distanceBetweenPinAndSiteM = useMemo(() => {
    if (!droppedPin || !activeSite || activeSite.latitude === null || activeSite.longitude === null) {
      return null;
    }
    return calculateDistanceMeters(
      droppedPin.lat,
      droppedPin.lng,
      Number(activeSite.latitude),
      Number(activeSite.longitude)
    );
  }, [droppedPin, activeSite]);

  return (
    <div
      className={`civic-card p-4 sm:p-6 mb-6 overflow-hidden bg-[#fffdfa] ${
        isExpanded ? 'fixed inset-3 z-50 flex flex-col mb-0 shadow-2xl' : ''
      }`}
    >
      {/* Header and Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 border-b border-[#1c2421]/15 pb-3.5 mb-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono font-bold text-[#1e7587] mb-1 flex-wrap">
            <span className="uppercase tracking-wider">{t.surveyPlotBadge}</span>
            <span className="text-[#1c2421]/30">·</span>
            <span className="text-[#1b4332] tabular-nums">
              {positionedLogs.length} / {validLocations.length} {t.plottedStationsCount}
            </span>
            <span className="text-[#1c2421]/30">·</span>
            <span className="inline-flex items-center gap-1 text-[#0369a1]">
              <ShieldCheck className="w-3.5 h-3.5" />
              {isGoogleMapsActive
                ? 'Google Maps Platform (GMap)'
                : isVectorWebGLActive
                ? '3D WebGL Vector GIS & OSRM Routing'
                : 'WGS-84 Interactive GIS'}
            </span>
            {permissionDiag && (
              <>
                <span className="text-[#1c2421]/30">·</span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border ${
                    permissionDiag.status === 'granted'
                      ? 'bg-[#ecfdf5] text-[#047857] border-[#10b981]/50'
                      : permissionDiag.status === 'prompt'
                      ? 'bg-[#eff6ff] text-[#1d4ed8] border-[#3b82f6]/40'
                      : 'bg-[#fef2f2] text-[#b91c1c] border-[#ef4444]/40'
                  }`}
                >
                  {permissionDiag.status === 'granted' ? (
                    <Unlock className="w-3 h-3" />
                  ) : (
                    <Lock className="w-3 h-3" />
                  )}
                  <span>
                    {permissionDiag.status === 'granted'
                      ? 'GPS Permission Granted'
                      : permissionDiag.status === 'prompt'
                      ? 'GPS Permission Ready'
                      : permissionDiag.status === 'iframe_blocked'
                      ? 'Preview Frame Blocks GPS (Network Fallback Active)'
                      : permissionDiag.status === 'native_denied'
                      ? 'Android GPS Off'
                      : permissionDiag.status === 'native_coarse'
                      ? 'Coarse GPS Only'
                      : 'Location Blocked'}
                  </span>
                </span>
              </>
            )}
          </div>
          <h3 className="text-lg sm:text-xl font-black text-[#19231f] flex items-center gap-2">
            <Compass className="w-5 h-5 text-[#1e7587] shrink-0" />
            <span>{t.mapChartTitle}</span>
          </h3>
        </div>

        {/* Map Type Switcher & Interactive Feature Controls */}
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {isGoogleMapsActive ? (
            <div className="flex items-center bg-[#f4ede0] p-1 rounded border border-[#1c2421]/40">
              {(['roadmap', 'satellite', 'hybrid', 'terrain'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setGmapTypeId(mode)}
                  className={`px-2 py-1 text-xs font-bold rounded capitalize transition-colors cursor-pointer whitespace-nowrap ${
                    gmapTypeId === mode ? 'bg-[#1b4332] text-white' : 'text-[#19231f] hover:bg-white/70'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          ) : isVectorWebGLActive ? (
            <div className="flex items-center bg-[#f4ede0] p-1 rounded border border-[#1c2421]/40">
              {(
                [
                  { id: 'vector3d', label: '3D Streets' },
                  { id: 'bright', label: 'Clean GIS' },
                  { id: 'satellite', label: 'Satellite HD' },
                  { id: 'voyager', label: 'Atlas' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setVectorStyle(s.id)}
                  className={`px-2.5 py-1 text-xs font-bold rounded transition-colors cursor-pointer whitespace-nowrap ${
                    vectorStyle === s.id ? 'bg-[#1b4332] text-white' : 'text-[#19231f] hover:bg-white/70'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center bg-[#f4ede0] p-1 rounded border border-[#1c2421]/40">
              <button
                type="button"
                onClick={() => handleToggleMapType('voyager')}
                className={`px-2.5 py-1 text-xs font-bold rounded transition-colors cursor-pointer whitespace-nowrap ${
                  mapType === 'voyager' ? 'bg-[#1b4332] text-white' : 'text-[#19231f] hover:bg-white/70'
                }`}
              >
                Clean GIS
              </button>
              <button
                type="button"
                onClick={() => handleToggleMapType('street')}
                className={`px-2.5 py-1 text-xs font-bold rounded transition-colors cursor-pointer whitespace-nowrap ${
                  mapType === 'street' ? 'bg-[#1b4332] text-white' : 'text-[#19231f] hover:bg-white/70'
                }`}
              >
                Street
              </button>
              <button
                type="button"
                onClick={() => handleToggleMapType('satellite')}
                className={`px-2.5 py-1 text-xs font-bold rounded transition-colors cursor-pointer whitespace-nowrap ${
                  mapType === 'satellite' ? 'bg-[#1b4332] text-white' : 'text-[#19231f] hover:bg-white/70'
                }`}
              >
                Satellite HD
              </button>
            </div>
          )}

          {/* Road Route & Travel Mode Control (Always Available across GMap + 3D Vector GIS) */}
          <div className="flex items-center gap-1 bg-[#eff6ff] p-1 rounded border border-[#2563eb]/40">
            <button
              type="button"
              onClick={() => setRouteEnabled((v) => !v)}
              className={`px-2 py-1 text-xs font-bold rounded flex items-center gap-1 cursor-pointer ${
                routeEnabled ? 'bg-[#1d4ed8] text-white' : 'text-[#1e40af]'
              }`}
              title="Compute live road route & turn-by-turn directions between your pin and selected site"
            >
              <RouteIcon className="w-3.5 h-3.5" />
              <span>Route</span>
            </button>
            {routeEnabled && (
              <select
                aria-label="Travel mode"
                value={travelMode}
                onChange={(e) => setTravelMode(e.target.value as GoogleMapTravelMode)}
                className="bg-white border border-[#2563eb]/30 rounded px-1.5 py-0.5 text-[11px] font-bold text-[#1e40af] cursor-pointer"
              >
                <option value="DRIVING">Drive</option>
                <option value="TWO_WHEELER">2-Wheeler</option>
                <option value="WALKING">Walk</option>
              </select>
            )}
          </div>

          {isVectorWebGLActive && (
            <>
              <button
                type="button"
                onClick={() => setIs3DMode((v) => !v)}
                className={`px-2.5 py-1.5 text-xs font-bold rounded border border-[#1c2421] flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  is3DMode ? 'bg-[#19231f] text-[#fde047]' : 'bg-white text-[#3d4a44]'
                }`}
                title="Tilt camera to view extruded 3D buildings"
              >
                <Box className="w-3.5 h-3.5" />
                <span>{is3DMode ? '3D Tilt: ON' : '3D Tilt'}</span>
              </button>
              <button
                type="button"
                onClick={() => setRotateDeltaNonce({ delta: 45, nonce: Date.now() })}
                className="civic-btn-secondary px-2 py-1.5 text-xs font-bold flex items-center gap-1 cursor-pointer"
                title="Rotate map compass +45°"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setHeatmapEnabled((v) => !v)}
                className={`px-2.5 py-1.5 text-xs font-bold rounded border border-[#1c2421] flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  heatmapEnabled ? 'bg-[#9b2226] text-white' : 'bg-white text-[#3d4a44]'
                }`}
                title="Toggle workforce attendance density heatmap"
              >
                <Flame className="w-3.5 h-3.5" />
                <span>Heatmap</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCrosshairMode((v) => !v);
                  setMeasureMode(false);
                }}
                className={`px-2.5 py-1.5 text-xs font-bold rounded border border-[#1c2421] flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  crosshairMode ? 'bg-[#1b4332] text-white' : 'bg-white text-[#3d4a44]'
                }`}
                title="Precision center crosshair lock (drag map under center target)"
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>Crosshair Lock</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMeasureMode((v) => !v);
                  setCrosshairMode(false);
                }}
                className={`px-2.5 py-1.5 text-xs font-bold rounded border border-[#1c2421] flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  measureMode ? 'bg-[#b45309] text-white' : 'bg-white text-[#3d4a44]'
                }`}
                title="Click multiple points on the map to measure road/corridor span"
              >
                <Ruler className="w-3.5 h-3.5" />
                <span>Ruler</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setDropPinMode((v) => !v)}
            className={`px-2.5 py-1.5 text-xs font-bold rounded border border-[#1c2421] flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              dropPinMode ? 'bg-[#fef2f2] text-[#9b2226]' : 'bg-white text-[#3d4a44]'
            }`}
            title="Click anywhere on the map to drop and inspect a custom pin"
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>{dropPinMode ? 'Tap Map to Pin: ON' : 'Tap Map to Pin: OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowGeofences((v) => !v)}
            className={`px-2.5 py-1.5 text-xs font-bold rounded border border-[#1c2421] flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              showGeofences ? 'bg-[#e0f2fe] text-[#0369a1]' : 'bg-white text-[#3d4a44]'
            }`}
            title="Toggle authorized worksite geofence boundaries"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Zones</span>
          </button>

          <button
            type="button"
            onClick={handleFitAllPins}
            className="civic-btn-secondary px-2.5 py-1.5 text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title="Smoothly zoom to frame all worker pins"
          >
            <LocateFixed className="w-3.5 h-3.5 text-[#1b4332]" />
            <span>Fit All</span>
          </button>

          <button
            type="button"
            onClick={handleLocateMe}
            disabled={isLocatingUser}
            className="civic-btn-primary px-3 py-1.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            title="Ask local GPS permission and center map on your live position"
          >
            <Crosshair className={`w-3.5 h-3.5 ${isLocatingUser ? 'animate-spin' : ''}`} />
            <span>
              {isLocatingUser
                ? 'Locating...'
                : permissionDiag?.status === 'granted'
                ? 'Locate Me'
                : 'Allow GPS & Locate'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleToggleExpand}
            className="civic-btn-secondary p-1.5 text-xs font-bold cursor-pointer"
            title={isExpanded ? 'Exit full view' : 'Expand map workspace'}
            aria-label={isExpanded ? 'Minimize map' : 'Expand map'}
          >
            {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Interactive Place Search & Quick Hub Jump Bar */}
      <div className="mb-3 flex flex-col md:flex-row gap-2 relative">
        <form onSubmit={handlePlaceSearchSubmit} className="flex-1 flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#3d4a44]" />
            <input
              type="text"
              value={placeQuery}
              onChange={(e) => setPlaceQuery(e.target.value)}
              placeholder="Search any city, highway, industrial area or site in India (e.g. Peenya, Pune MIDC, Delhi)..."
              className="w-full pl-9 pr-8 py-2 bg-[#fcfbf7] border-2 border-[#1c2421]/40 rounded-lg text-xs sm:text-sm font-semibold text-[#19231f] focus:outline-none focus:border-[#1b4332]"
            />
            {placeQuery && (
              <button
                type="button"
                onClick={() => {
                  setPlaceQuery('');
                  setPlaceResults([]);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#3d4a44] hover:text-[#19231f] cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={isSearchingPlaces}
            className="civic-btn-secondary px-3.5 py-2 text-xs font-black cursor-pointer shrink-0"
          >
            {isSearchingPlaces ? 'Searching...' : 'Search Map'}
          </button>
        </form>

        {/* Quick Hub Jump Selector */}
        <select
          aria-label="Jump to authorized industrial zone"
          defaultValue=""
          onChange={(e) => {
            const idx = Number(e.target.value);
            const hub = KNOWN_HUBS[idx];
            if (!hub) return;
            placeCustomPinAt(hub.lat, hub.lng, 5.0, 'pin_adjusted', hub.name);
            if (isGoogleMapsActive || isVectorWebGLActive) {
              setFlyToRequest({ lat: hub.lat, lng: hub.lng, zoom: 14, nonce: Date.now() });
            } else {
              mapInstanceRef.current?.flyTo([hub.lat, hub.lng], 14, { animate: true, duration: 0.75 });
            }
          }}
          className="px-3 py-2 bg-[#f4ede0] border-2 border-[#1c2421]/40 rounded-lg text-xs font-bold text-[#19231f] cursor-pointer md:max-w-[260px]"
        >
          <option value="" disabled>
            🏭 Quick Jump to Industrial Zone...
          </option>
          {KNOWN_HUBS.map((hub, idx) => (
            <option key={hub.name} value={idx}>
              {hub.name.split('(')[0].trim()}
            </option>
          ))}
        </select>

        {/* Place Search Results Dropdown */}
        {placeResults.length > 0 && (
          <div className="absolute left-0 right-0 top-full mt-1 z-[1000] bg-white border-2 border-[#1c2421] rounded-lg shadow-xl divide-y divide-[#1c2421]/10 max-h-60 overflow-y-auto">
            {placeResults.map((place, idx) => (
              <button
                key={`${place.lat}-${place.lng}-${idx}`}
                type="button"
                onClick={() => handleSelectSearchPlace(place)}
                className="w-full text-left px-3.5 py-2.5 hover:bg-[#ecfdf5] flex items-center justify-between gap-3 cursor-pointer text-xs"
              >
                <div className="min-w-0">
                  <div className="font-bold text-[#19231f] truncate">{place.name}</div>
                  <div className="font-mono text-[10px] text-[#1e7587]">
                    {place.lat.toFixed(5)}°, {place.lng.toFixed(5)}°
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-[#f4ede0] border border-[#1c2421]/20 shrink-0">
                  {place.source === 'hub' ? 'Worksite Zone' : 'Place Match'}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Quick 1-Tap City Hub Switcher */}
      <div className="mb-3 flex items-center gap-1.5 overflow-x-auto pb-1">
        <span className="text-[11px] font-black text-[#3d4a44] shrink-0">Work Hubs:</span>
        {KNOWN_HUBS.slice(0, 5).map((hub) => (
          <button
            key={hub.name}
            type="button"
            onClick={() => {
              if (isGoogleMapsActive || isVectorWebGLActive) {
                setFlyToRequest({ lat: hub.lat, lng: hub.lng, zoom: 14.5, nonce: Date.now() });
              } else {
                mapInstanceRef.current?.flyTo([hub.lat, hub.lng], 14.5, { animate: true, duration: 0.75 });
              }
            }}
            className="px-2.5 py-1 bg-[#f4ede0] hover:bg-[#e8f5e9] border border-[#1c2421]/30 rounded text-[11px] font-bold text-[#19231f] whitespace-nowrap cursor-pointer shrink-0"
          >
            📍 {hub.name.split('(')[0].split(',')[0].trim()}
          </button>
        ))}
        <button
          type="button"
          onClick={handleFitAllPins}
          className="px-2.5 py-1 bg-[#e0f2fe] hover:bg-[#bae6fd] border border-[#0284c7]/40 rounded text-[11px] font-bold text-[#0369a1] whitespace-nowrap cursor-pointer shrink-0"
        >
          🇮🇳 All India Pins
        </button>
      </div>

      {/* Location Permission / Status Diagnostic Banner */}
      {(locateStatus ||
        permissionDiag?.status === 'iframe_blocked' ||
        permissionDiag?.status === 'denied' ||
        permissionDiag?.status === 'native_denied' ||
        permissionDiag?.status === 'native_coarse' ||
        tileNotice) && (
        <div
          className={`mb-3 px-3.5 py-2.5 rounded-lg border text-xs font-semibold flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
            permissionDiag?.status === 'granted' && !tileNotice
              ? 'bg-[#ecfdf5] border-[#059669]/50 text-[#065f46]'
              : 'bg-[#fffbeb] border-[#d97706] text-[#92400e]'
          }`}
        >
          <div className="flex items-start sm:items-center gap-2 min-w-0">
            <Navigation className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
            <span className="leading-snug">
              {tileNotice || locateStatus || permissionDiag?.summary}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {permissionDiag?.isEmbeddedIframe && permissionDiag.status !== 'granted' && typeof window !== 'undefined' && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 bg-[#1b4332] text-white rounded font-bold text-[11px] flex items-center gap-1 no-underline hover:bg-[#2d6a4f]"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Open Direct Tab for GPS</span>
              </a>
            )}
            {permissionDiag?.isNativeApp &&
              (permissionDiag.status === 'native_denied' || permissionDiag.status === 'native_coarse') && (
                <button
                  type="button"
                  onClick={() => window.ShramikNative?.openAppLocationSettings?.()}
                  className="px-2.5 py-1 bg-[#1b4332] text-white rounded font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                >
                  <Settings className="w-3 h-3" />
                  <span>Open Android GPS Settings</span>
                </button>
              )}
            {locateStatus && (
              <button
                type="button"
                onClick={() => setLocateStatus(null)}
                className="text-[11px] underline cursor-pointer"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}

      {/* Dropped Inspection Pin Action Strip */}
      {droppedPin && (
        <div className="mb-3 p-3 bg-[#eff6ff] border-2 border-[#2563eb]/60 rounded-lg flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-black uppercase text-[#1e40af] bg-white px-2 py-0.5 rounded border border-[#2563eb]/40">
                {droppedPin.source === 'hardware_gps'
                  ? '📡 Live GPS Fix'
                  : droppedPin.source === 'network_approx'
                  ? '🌐 Network Calibrated Pin (Drag!)'
                  : '📍 Dropped Map Pin (Draggable)'}
              </span>
              <span className="text-xs font-mono font-bold text-[#0f172a]">
                {droppedPin.lat.toFixed(6)}°, {droppedPin.lng.toFixed(6)}° (±{droppedPin.accuracy}m)
              </span>
              {distanceBetweenPinAndSiteM !== null && (
                <span className="text-[11px] font-bold text-[#1d4ed8] inline-flex items-center gap-1 bg-white px-2 py-0.5 rounded border border-[#93c5fd]">
                  <Ruler className="w-3 h-3" />
                  <span>Direct: {formatDistance(distanceBetweenPinAndSiteM)}</span>
                </span>
              )}
            </div>
            <div className="text-xs font-bold text-[#1e293b] truncate">
              {droppedPin.locationName} · {formatDistance(droppedPin.distanceToHubM)} from{' '}
              {droppedPin.nearestHubName.split('(')[0].trim()}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {onUseLocationForAttendance && (
              <button
                type="button"
                onClick={() =>
                  onUseLocationForAttendance({
                    lat: droppedPin.lat,
                    lng: droppedPin.lng,
                    accuracy: droppedPin.accuracy,
                    locationName: droppedPin.locationName,
                    source: droppedPin.source === 'hardware_gps' ? 'hardware_gps' : 'pin_adjusted',
                  })
                }
                className="civic-btn-primary px-3 py-1.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-[#4ade80]" />
                <span>Use Pin for Attendance</span>
              </button>
            )}
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${droppedPin.lat},${droppedPin.lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="civic-btn-secondary px-2.5 py-1.5 text-xs font-bold flex items-center gap-1 no-underline"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Google Maps</span>
            </a>
            <a
              href={`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${droppedPin.lat},${droppedPin.lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="civic-btn-secondary px-2.5 py-1.5 text-xs font-bold flex items-center gap-1 no-underline"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Street View</span>
            </a>
            <button
              type="button"
              onClick={() => setDroppedPin(null)}
              className="p-1.5 text-[#475569] hover:text-[#19231f] cursor-pointer"
              title="Clear dropped pin"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Split Fluid Layout: Interactive Pin Directory + Map Viewport */}
      <div className={`grid grid-cols-1 lg:grid-cols-12 gap-4 ${isExpanded ? 'flex-1 min-h-0' : ''}`}>
        {/* Left Pin Directory */}
        <div className="lg:col-span-4 flex flex-col border border-[#1c2421]/25 rounded-md bg-[#fcfbf7] overflow-hidden">
          <div className="p-2.5 border-b border-[#1c2421]/15 space-y-2 bg-[#f7f3e8]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#3d4a44]" />
              <input
                type="text"
                value={pinSearch}
                onChange={(e) => setPinSearch(e.target.value)}
                placeholder="Filter worker, slip #, worksite..."
                className="w-full pl-8 pr-2.5 py-1.5 bg-white border border-[#1c2421]/30 rounded text-xs font-semibold text-[#19231f] focus:outline-none focus:border-[#1b4332]"
              />
            </div>
            <div className="flex items-center gap-1 overflow-x-auto">
              {(['all', 'verified', 'pending', 'disputed'] as PinStatusFilter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setStatusFilter(f)}
                  className={`px-2 py-1 text-[11px] font-bold rounded capitalize cursor-pointer whitespace-nowrap transition-colors ${
                    statusFilter === f
                      ? 'bg-[#1b4332] text-white'
                      : 'bg-white text-[#3d4a44] border border-[#1c2421]/20 hover:bg-[#ede8d8]'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#1c2421]/10 max-h-[360px] lg:max-h-[430px]">
            {positionedLogs.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#3d4a44] font-medium">
                No geotagged muster pins match this filter.
              </div>
            ) : (
              positionedLogs.map((item) => {
                const { log, rawLat, rawLng } = item;
                const cat = getLogCategory(log);
                const selected = activeSite?.id === log.id;
                return (
                  <button
                    key={log.id}
                    type="button"
                    onMouseEnter={() => setHoveredLogId(log.id)}
                    onMouseLeave={() => setHoveredLogId(null)}
                    onClick={() => handleFlyToPin(item)}
                    className={`w-full text-left p-2.5 transition-colors cursor-pointer flex items-start justify-between gap-2 ${
                      selected ? 'bg-[#e8f5e9]' : 'hover:bg-[#f4ede0]/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-[#19231f] truncate flex items-center gap-1.5">
                        <MapPin
                          className={`w-3.5 h-3.5 shrink-0 ${
                            cat === 'disputed'
                              ? 'text-[#9b2226]'
                              : cat === 'verified'
                              ? 'text-[#1b4332]'
                              : 'text-[#b45309]'
                          }`}
                        />
                        <span className="truncate">{log.location_name || 'Work Site'}</span>
                      </div>
                      <div className="text-[11px] text-[#3d4a44] font-mono mt-0.5 truncate">
                        {log.worker_name ? `${log.worker_name} · ` : ''}
                        {log.phone_number}
                      </div>
                      <div className="text-[10px] font-mono text-[#1e7587] mt-0.5 tabular-nums">
                        {rawLat.toFixed(5)}°, {rawLng.toFixed(5)}° · ±{Math.round(log.gps_accuracy_meters || 8)}m
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-bold uppercase shrink-0 mt-0.5 ${
                        cat === 'disputed'
                          ? 'text-[#9b2226]'
                          : cat === 'verified'
                          ? 'text-[#1b4332]'
                          : 'text-[#8c6721]'
                      }`}
                    >
                      {cat}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Map Canvas (Google Maps Platform -> 3D WebGL Vector GIS -> Leaflet fallback) */}
        <div className="lg:col-span-8 flex flex-col border border-[#1c2421]/30 rounded-md overflow-hidden bg-white relative">
          {isGoogleMapsActive && gmapsApiKey ? (
            <div className={`w-full z-0 ${isExpanded ? 'flex-1 min-h-[420px]' : 'h-[400px] sm:h-[460px] min-h-[400px]'}`}>
              <GoogleMapsWorksiteCanvas
                apiKey={gmapsApiKey}
                positionedLogs={positionedLogs}
                selectedWorker={selectedWorker}
                activeSite={activeSite}
                hoveredLogId={hoveredLogId}
                droppedPin={
                  droppedPin
                    ? {
                        ...droppedPin,
                        source: droppedPin.source === 'hardware_gps' ? 'hardware_gps' : 'pin_adjusted',
                      }
                    : null
                }
                dropPinMode={dropPinMode}
                showGeofences={showGeofences}
                gmapTypeId={gmapTypeId}
                flyToRequest={flyToRequest}
                fitAllNonce={fitAllNonce}
                routeEnabled={routeEnabled}
                travelMode={travelMode}
                userRole={userRole}
                onSelectSite={setActiveSite}
                onHoverSite={setHoveredLogId}
                onDropPinAt={placeCustomPinAt}
                onOpenReceipt={onOpenReceipt}
                onOpenCourtExhibit={setCourtExhibitLog}
                onAttendanceAction={onAttendanceAction}
                onAuthFailure={(reason) => markAuthFailed(reason)}
              />
            </div>
          ) : isVectorWebGLActive ? (
            <div className={`w-full z-0 ${isExpanded ? 'flex-1 min-h-[420px]' : 'h-[400px] sm:h-[460px] min-h-[400px]'}`}>
              <VectorGisWorksiteCanvas
                positionedLogs={positionedLogs}
                selectedWorker={selectedWorker}
                activeSite={activeSite}
                hoveredLogId={hoveredLogId}
                droppedPin={droppedPin}
                dropPinMode={dropPinMode}
                showGeofences={showGeofences}
                mapStyle={vectorStyle}
                is3DMode={is3DMode}
                heatmapEnabled={heatmapEnabled}
                crosshairMode={crosshairMode}
                measureMode={measureMode}
                routeEnabled={routeEnabled}
                travelMode={
                  travelMode === 'WALKING'
                    ? 'walking'
                    : travelMode === 'TWO_WHEELER'
                    ? 'two_wheeler'
                    : 'driving'
                }
                flyToRequest={flyToRequest}
                fitAllNonce={fitAllNonce}
                rotateDeltaNonce={rotateDeltaNonce}
                userRole={userRole}
                onSelectSite={setActiveSite}
                onHoverSite={setHoveredLogId}
                onDropPinAt={placeCustomPinAt}
                onOpenReceipt={onOpenReceipt}
                onOpenCourtExhibit={setCourtExhibitLog}
                onAttendanceAction={onAttendanceAction}
                onWebGLUnavailable={() => setWebglUnavailable(true)}
              />
            </div>
          ) : (
            <div
              ref={mapContainerRef}
              className={`w-full z-0 ${isExpanded ? 'flex-1 min-h-[420px]' : 'h-[400px] sm:h-[460px] min-h-[400px]'}`}
            />
          )}

          {/* Compact Map Legend */}
          <div className={`pointer-events-none absolute ${isGoogleMapsActive || isVectorWebGLActive ? 'bottom-16' : 'top-3'} left-3 z-[400] bg-[#fffdfa]/92 border border-[#1c2421]/40 px-2.5 py-1.5 rounded text-[11px] font-bold text-[#19231f] shadow-sm space-y-1`}>
            <div className="flex items-center gap-1.5 text-[#1b4332]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#1b4332] inline-block" />
              <span>Verified Hardware GNSS</span>
            </div>
            <div className="flex items-center gap-1.5 text-[#b45309]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#b45309] inline-block" />
              <span>Pending Supervisor Review</span>
            </div>
            <div className="flex items-center gap-1.5 text-[#9b2226]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#9b2226] inline-block" />
              <span>Disputed / Flagged Pin</span>
            </div>
            {dropPinMode && (
              <div className="pt-1 border-t border-[#1c2421]/15 text-[10px] text-[#1e40af]">
                Click anywhere on map to drop pin &amp; route
              </div>
            )}
          </div>

          {/* Selection Footer Strip */}
          <div className="bg-[#faf5e8] border-t border-[#1c2421]/25 p-3 px-4 text-xs flex flex-wrap items-center justify-between gap-3 text-[#19231f]">
            <div className="flex flex-wrap items-center gap-2 font-bold text-[#3d4a44]">
              <span>{t.surveyScaleLabel}</span>
              <span className="text-[#1c2421]/30">·</span>
              <span className="text-[#1b4332]">{t.gpsProtocolActive} (Sec 63 BSA)</span>
            </div>

            {activeSite ? (
              <div className="flex flex-wrap items-center gap-2">
                <div className="text-right mr-1">
                  <span className="font-mono font-black text-[#1e7587] block">
                    {activeSite.worker_name || activeSite.phone_number} · #{activeSite.verification_token}
                  </span>
                  <span className="font-mono text-[11px] text-[#3d4a44] tabular-nums">
                    {Number(activeSite.latitude).toFixed(6)}°, {Number(activeSite.longitude).toFixed(6)}° (±
                    {activeSite.gps_accuracy_meters || 8}m)
                  </span>
                </div>
                {onAttendanceAction && (userRole === 'employer' || userRole === 'administrator') && (
                  <>
                    <button
                      type="button"
                      onClick={() => onAttendanceAction(activeSite.id, 'acknowledge')}
                      className="px-2.5 py-1.5 bg-[#1b4332] hover:bg-[#2d6a4f] text-white rounded text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Confirm</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onAttendanceAction(activeSite.id, 'dispute')}
                      className="px-2.5 py-1.5 bg-[#9b2226] hover:bg-[#ae2012] text-white rounded text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>Flag</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => onOpenReceipt(activeSite)}
                  className="civic-btn-primary px-3 py-1.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{t.viewVoucherBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCourtExhibitLog(activeSite)}
                  className="civic-btn-brass px-3 py-1.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Scale className="w-3.5 h-3.5" />
                  <span>Court Exhibit</span>
                </button>
                {activeSite.latitude !== null && activeSite.longitude !== null && (
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${activeSite.latitude},${activeSite.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="civic-btn-secondary px-2.5 py-1.5 text-xs font-bold flex items-center gap-1 no-underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Maps</span>
                  </a>
                )}
              </div>
            ) : (
              <span className="text-xs text-[#3d4a44] font-semibold">
                Click any site in the list or tap on the map to pin & inspect telemetry
              </span>
            )}
          </div>
        </div>
      </div>

      {courtExhibitLog && (
        <CourtEvidenceCertificateModal
          log={courtExhibitLog}
          onClose={() => setCourtExhibitLog(null)}
        />
      )}
    </div>
  );
};

export default LiveMap;
