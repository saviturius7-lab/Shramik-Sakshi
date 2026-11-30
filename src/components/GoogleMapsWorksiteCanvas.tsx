import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  CheckCircle2,
  AlertTriangle,
  FileText,
  Scale,
  ExternalLink,
  Navigation,
  Search,
  X,
  Route as RouteIcon,
} from 'lucide-react';
import type { UserRole, WorkLog } from '../types';
import { KNOWN_HUBS } from '../utils/geolocation';

export interface GoogleMapPositionedLog {
  log: WorkLog;
  rawLat: number;
  rawLng: number;
  displayLat: number;
  displayLng: number;
  wasSpread: boolean;
}

export interface GoogleMapDroppedPin {
  lat: number;
  lng: number;
  accuracy: number;
  locationName: string;
  nearestHubName: string;
  distanceToHubM: number;
  source: 'hardware_gps' | 'pin_adjusted';
}

export type GoogleMapTravelMode = 'DRIVING' | 'TWO_WHEELER' | 'WALKING';

interface GoogleMapsWorksiteCanvasProps {
  apiKey: string;
  positionedLogs: GoogleMapPositionedLog[];
  selectedWorker: string;
  activeSite: WorkLog | null;
  hoveredLogId: string | null;
  droppedPin: GoogleMapDroppedPin | null;
  dropPinMode: boolean;
  showGeofences: boolean;
  gmapTypeId: 'roadmap' | 'satellite' | 'hybrid' | 'terrain';
  flyToRequest: { lat: number; lng: number; zoom: number; nonce: number } | null;
  fitAllNonce: number;
  routeEnabled: boolean;
  travelMode: GoogleMapTravelMode;
  userRole: UserRole;
  onSelectSite: (log: WorkLog | null) => void;
  onHoverSite: (id: string | null) => void;
  onDropPinAt: (lat: number, lng: number, accuracy?: number, source?: 'hardware_gps' | 'pin_adjusted', knownName?: string) => void;
  onOpenReceipt: (log: WorkLog) => void;
  onOpenCourtExhibit: (log: WorkLog) => void;
  onAttendanceAction?: (id: string, action: 'acknowledge' | 'dispute') => void;
  onAuthFailure: (reason?: string) => void;
}

function getCategory(log: WorkLog): 'verified' | 'pending' | 'disputed' {
  if (log.verification_status === 'attendance_disputed' || log.status === 'disputed') {
    return 'disputed';
  }
  if (log.verification_status === 'attendance_acknowledged' || log.status === 'verified') {
    return 'verified';
  }
  return 'pending';
}

function formatDist(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

function formatDurationMs(ms: number): string {
  const mins = Math.max(1, Math.round(ms / 60000));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

// Track AdvancedMarker refs for InfoWindow anchoring
function useAdvancedMarkerRefCallback() {
  const [marker, setMarker] = useState<google.maps.marker.AdvancedMarkerElement | null>(null);
  const refCallback = useCallback((m: google.maps.marker.AdvancedMarkerElement | null) => {
    setMarker(m);
  }, []);
  return [refCallback, marker] as const;
}

interface WorkerAdvancedPinProps {
  item: GoogleMapPositionedLog;
  zIndex: number;
  isSelected: boolean;
  onSelect: (log: WorkLog, marker: google.maps.marker.AdvancedMarkerElement) => void;
  onHover: (id: string | null) => void;
}

const WorkerAdvancedPin: React.FC<WorkerAdvancedPinProps> = ({
  item,
  zIndex,
  isSelected,
  onSelect,
  onHover,
}) => {
  const [markerRef, markerInstance] = useAdvancedMarkerRefCallback();
  const cat = getCategory(item.log);
  const bg = cat === 'disputed' ? '#CB382D' : cat === 'verified' ? '#1B4332' : '#826020';
  const border = isSelected ? '#E8C547' : '#232B28';
  const accuracy = Math.round(Number(item.log.gps_accuracy_meters) || 8);

  return (
    <AdvancedMarker
      ref={markerRef}
      position={{ lat: item.displayLat, lng: item.displayLng }}
      zIndex={zIndex}
      title={`${item.log.location_name || 'Worksite'} · #${item.log.verification_token}`}
      onClick={() => {
        if (markerInstance) {
          onSelect(item.log, markerInstance);
        }
      }}
      onMouseEnter={() => onHover(item.log.id)}
      onMouseLeave={() => onHover(null)}
    >
      <div className="relative flex flex-col items-center cursor-pointer select-none">
        <div
          style={{
            backgroundColor: bg,
            border: `2.5px solid ${border}`,
            boxShadow: isSelected ? '0 0 0 3px rgba(250, 204, 21, 0.55), 2px 3px 6px rgba(0,0,0,0.45)' : '2px 2px 0px #232b28',
          }}
          className="px-2 py-1 rounded-full text-white text-[11px] font-black flex items-center gap-1 whitespace-nowrap transition-transform hover:scale-105"
        >
          <span>{cat === 'disputed' ? '⚠️' : '📍'}</span>
          <span className="font-mono">±{accuracy}m</span>
        </div>
        <div
          style={{
            width: 0,
            height: 0,
            borderLeft: '6px solid transparent',
            borderRight: '6px solid transparent',
            borderTop: `7px solid ${border}`,
          }}
        />
      </div>
    </AdvancedMarker>
  );
};

// Floating Google Places (New) Autocomplete Search Box using modern AutocompleteSuggestion + SessionToken
interface PlacesSearchBoxProps {
  onSelectPlace: (lat: number, lng: number, name: string) => void;
}

const PlacesAutocompleteBar: React.FC<PlacesSearchBoxProps> = ({ onSelectPlace }) => {
  const placesLib = useMapsLibrary('places');
  const map = useMap();
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);

  useEffect(() => {
    if (!placesLib || !query.trim()) {
      setSuggestions([]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
        }
        setLoading(true);
        const res = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: query,
          sessionToken: sessionTokenRef.current,
          includedRegionCodes: ['in'],
        });
        if (!cancelled) {
          setSuggestions(res.suggestions || []);
        }
      } catch {
        if (!cancelled) setSuggestions([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [placesLib, query]);

  const handleChoose = async (suggestion: google.maps.places.AutocompleteSuggestion) => {
    if (!suggestion.placePrediction) return;
    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({
        fields: ['location', 'formattedAddress', 'displayName', 'viewport'],
      });
      const loc = place.location;
      if (loc) {
        const lat = loc.lat();
        const lng = loc.lng();
        const label =
          [place.displayName, place.formattedAddress].filter(Boolean).join(', ') ||
          suggestion.placePrediction.text.text;
        onSelectPlace(lat, lng, label);
        if (map) {
          if (place.viewport) {
            map.fitBounds(place.viewport);
          } else {
            map.panTo({ lat, lng });
            map.setZoom(16);
          }
        }
      }
    } finally {
      sessionTokenRef.current = null;
      setSuggestions([]);
      setQuery('');
    }
  };

  return (
    <div className="relative flex-1 min-w-[210px]">
      <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#3d4a44]" />
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Google Places search in India (city, site, industrial estate)..."
        className="w-full pl-8 pr-7 py-1.5 bg-white border border-[#1c2421]/40 rounded-md text-xs font-semibold text-[#19231f] shadow-sm focus:outline-none focus:border-[#1b4332]"
      />
      {query && (
        <button
          type="button"
          onClick={() => {
            setQuery('');
            setSuggestions([]);
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-[#3d4a44] hover:text-[#19231f] cursor-pointer"
          aria-label="Clear Google Places search"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
      {suggestions.length > 0 && (
        <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border-2 border-[#1c2421] rounded-lg shadow-xl divide-y divide-[#1c2421]/10 max-h-56 overflow-y-auto">
          {suggestions.map((s, idx) => (
            <button
              key={s.placePrediction?.placeId || idx}
              type="button"
              onClick={() => handleChoose(s)}
              className="w-full text-left px-3 py-2 hover:bg-[#ecfdf5] text-xs font-semibold text-[#19231f] cursor-pointer block"
            >
              📍 {s.placePrediction?.text.text}
            </button>
          ))}
        </div>
      )}
      {loading && (
        <div className="absolute right-7 top-1/2 -translate-y-1/2 text-[10px] font-bold text-[#1e7587]">
          ...
        </div>
      )}
    </div>
  );
};

// Inner Map controller bound to Google Maps APIProvider context
const GoogleMapsInnerController: React.FC<GoogleMapsWorksiteCanvasProps> = ({
  positionedLogs,
  selectedWorker,
  activeSite,
  hoveredLogId,
  droppedPin,
  dropPinMode,
  showGeofences,
  gmapTypeId,
  flyToRequest,
  fitAllNonce,
  routeEnabled,
  travelMode,
  userRole,
  onSelectSite,
  onHoverSite,
  onDropPinAt,
  onOpenReceipt,
  onOpenCourtExhibit,
  onAttendanceAction,
  onAuthFailure,
}) => {
  const map = useMap();
  const loadingStatus = useApiLoadingStatus();
  const routesLib = useMapsLibrary('routes');

  const [selectedMarkerEl, setSelectedMarkerEl] =
    useState<google.maps.marker.AdvancedMarkerElement | null>(null);
  const [droppedMarkerRef, droppedMarkerEl] = useAdvancedMarkerRefCallback();
  const [droppedInfoOpen, setDroppedInfoOpen] = useState(false);

  const [routeSummary, setRouteSummary] = useState<{
    distanceMeters: number;
    durationMillis: number;
  } | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);

  const hasAutoFittedRef = useRef(false);
  const lastWorkerRef = useRef<string | null>(null);
  const geofenceCirclesRef = useRef<google.maps.Circle[]>([]);
  const pinCirclesRef = useRef<google.maps.Circle[]>([]);
  const routePolylinesRef = useRef<google.maps.Polyline[]>([]);

  useEffect(() => {
    if (loadingStatus === APILoadingStatus.AUTH_FAILURE || loadingStatus === APILoadingStatus.FAILED) {
      onAuthFailure('Google Maps JavaScript SDK failed to authenticate or load. Switched to interactive GIS map.');
      return;
    }
    if (loadingStatus === APILoadingStatus.LOADED) {
      return;
    }
    const timer = window.setTimeout(() => {
      onAuthFailure('Google Maps JavaScript SDK timed out while loading. Switched to interactive GIS map.');
    }, 8000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [loadingStatus, onAuthFailure]);

  // Fit bounds on initial data load or worker switch or manual Fit All trigger
  const fitAllBounds = useCallback(() => {
    if (!map) return;
    const pts: google.maps.LatLngLiteral[] = positionedLogs.map((p) => ({
      lat: p.rawLat,
      lng: p.rawLng,
    }));
    if (droppedPin) pts.push({ lat: droppedPin.lat, lng: droppedPin.lng });
    if (pts.length === 0) {
      map.panTo({ lat: 20.5937, lng: 78.9629 });
      map.setZoom(5);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    pts.forEach((pt) => bounds.extend(pt));
    map.fitBounds(bounds, 56);
  }, [map, positionedLogs, droppedPin]);

  useEffect(() => {
    if (!map || positionedLogs.length === 0) return;
    if (!hasAutoFittedRef.current || lastWorkerRef.current !== selectedWorker) {
      hasAutoFittedRef.current = true;
      lastWorkerRef.current = selectedWorker;
      fitAllBounds();
    }
  }, [map, positionedLogs, selectedWorker, fitAllBounds]);

  useEffect(() => {
    if (fitAllNonce > 0) fitAllBounds();
  }, [fitAllNonce, fitAllBounds]);

  useEffect(() => {
    if (!map || !flyToRequest) return;
    map.panTo({ lat: flyToRequest.lat, lng: flyToRequest.lng });
    map.setZoom(flyToRequest.zoom);
  }, [map, flyToRequest]);

  // Render Geofence Hub Circles + Pin Accuracy Rings cleanly via google.maps.Circle
  useEffect(() => {
    geofenceCirclesRef.current.forEach((c) => c.setMap(null));
    geofenceCirclesRef.current = [];

    if (!map || !showGeofences) return;

    const created = KNOWN_HUBS.map((hub) => {
      const circle = new google.maps.Circle({
        map,
        center: { lat: hub.lat, lng: hub.lng },
        radius: hub.radiusM,
        strokeColor: '#1E7587',
        strokeOpacity: 0.8,
        strokeWeight: 1.5,
        fillColor: '#1E7587',
        fillOpacity: 0.06,
        clickable: dropPinMode,
      });
      if (dropPinMode) {
        circle.addListener('click', (ev: google.maps.MapMouseEvent) => {
          const lat = ev.latLng?.lat() ?? hub.lat;
          const lng = ev.latLng?.lng() ?? hub.lng;
          onDropPinAt(lat, lng, 5.0, 'pin_adjusted');
        });
      }
      return circle;
    });

    geofenceCirclesRef.current = created;
    return () => {
      created.forEach((c) => c.setMap(null));
    };
  }, [map, showGeofences, dropPinMode, onDropPinAt]);

  useEffect(() => {
    pinCirclesRef.current.forEach((c) => c.setMap(null));
    pinCirclesRef.current = [];
    if (!map) return;

    const circles: google.maps.Circle[] = positionedLogs.map((item) => {
      const cat = getCategory(item.log);
      const isActive = activeSite?.id === item.log.id || hoveredLogId === item.log.id;
      const color = cat === 'disputed' ? '#E84A36' : cat === 'verified' ? '#10B981' : '#E8C547';
      return new google.maps.Circle({
        map,
        center: { lat: item.rawLat, lng: item.rawLng },
        radius: Math.max(Number(item.log.gps_accuracy_meters) || 8, 8),
        strokeColor: color,
        strokeOpacity: 0.85,
        strokeWeight: isActive ? 2.5 : 1.5,
        fillColor: color,
        fillOpacity: isActive ? 0.28 : 0.12,
        clickable: false,
      });
    });

    if (droppedPin) {
      circles.push(
        new google.maps.Circle({
          map,
          center: { lat: droppedPin.lat, lng: droppedPin.lng },
          radius: Math.max(droppedPin.accuracy, 5),
          strokeColor: '#2563eb',
          strokeOpacity: 0.9,
          strokeWeight: 2,
          fillColor: '#60a5fa',
          fillOpacity: 0.22,
          clickable: false,
        })
      );
    }

    pinCirclesRef.current = circles;
    return () => {
      circles.forEach((c) => c.setMap(null));
    };
  }, [map, positionedLogs, droppedPin, activeSite?.id, hoveredLogId]);

  // Modern Routes API: Compute route between droppedPin (origin) and activeSite (destination)
  useEffect(() => {
    routePolylinesRef.current.forEach((p) => p.setMap(null));
    routePolylinesRef.current = [];
    setRouteSummary(null);

    if (
      !map ||
      !routesLib ||
      !routeEnabled ||
      !droppedPin ||
      !activeSite ||
      activeSite.latitude === null ||
      activeSite.longitude === null
    ) {
      return;
    }

    let cancelled = false;
    setRouteLoading(true);

    const request = {
      origin: { lat: droppedPin.lat, lng: droppedPin.lng },
      destination: { lat: Number(activeSite.latitude), lng: Number(activeSite.longitude) },
      travelMode,
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
    };

    (routesLib as any).Route.computeRoutes(request)
      .then(({ routes }: { routes: any[] }) => {
        if (cancelled) return;
        setRouteLoading(false);
        const primary = routes?.[0];
        if (!primary) return;

        const polylines: google.maps.Polyline[] = primary.createPolylines();
        polylines.forEach((poly) => {
          poly.setOptions({
            strokeColor: '#1d4ed8',
            strokeOpacity: 0.9,
            strokeWeight: 5,
          });
          poly.setMap(map);
        });
        routePolylinesRef.current = polylines;

        if (primary.viewport) {
          map.fitBounds(primary.viewport);
        }
        setRouteSummary({
          distanceMeters: primary.distanceMeters ?? 0,
          durationMillis: primary.durationMillis ?? 0,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setRouteLoading(false);
        // Clean geodesic dashed line fallback if Routes API isn't enabled on the key
        const line = new google.maps.Polyline({
          map,
          path: [
            { lat: droppedPin.lat, lng: droppedPin.lng },
            { lat: Number(activeSite.latitude), lng: Number(activeSite.longitude) },
          ],
          strokeColor: '#2563eb',
          strokeOpacity: 0.8,
          strokeWeight: 3,
        });
        routePolylinesRef.current = [line];
      });

    return () => {
      cancelled = true;
      routePolylinesRef.current.forEach((p) => p.setMap(null));
      routePolylinesRef.current = [];
    };
  }, [map, routesLib, routeEnabled, droppedPin, activeSite, travelMode]);

  // Sort south-over-north for clean marker depth overlap
  const sortedLogs = useMemo(() => {
    return [...positionedLogs].sort((a, b) => b.displayLat - a.displayLat);
  }, [positionedLogs]);

  return (
    <div className="relative w-full h-full">
      {/* Interactive Google Places Search Overlay */}
      <div className="absolute top-3 left-3 right-14 z-20 flex flex-wrap items-center gap-2 pointer-events-auto max-w-xl">
        <PlacesAutocompleteBar
          onSelectPlace={(lat, lng, name) => onDropPinAt(lat, lng, 5.0, 'pin_adjusted', name)}
        />
        {(routeLoading || routeSummary) && (
          <div className="bg-[#eff6ff]/95 border border-[#2563eb] text-[#1e40af] px-2.5 py-1 rounded-md text-[11px] font-black shadow-sm flex items-center gap-1.5">
            <RouteIcon className="w-3.5 h-3.5" />
            {routeLoading ? (
              <span>Computing Google Route...</span>
            ) : (
              <span>
                {formatDist(routeSummary!.distanceMeters)} · {formatDurationMs(routeSummary!.durationMillis)} ({travelMode.replace('_', ' ')})
              </span>
            )}
          </div>
        )}
      </div>

      {/* Explicit sized Google Map (CF2 & CF9 & Attribution ID compliant) */}
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={{ lat: 20.5937, lng: 78.9629 }}
        defaultZoom={5}
        mapTypeId={gmapTypeId}
        gestureHandling="greedy"
        streetViewControl={true}
        mapTypeControl={false}
        fullscreenControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
        onClick={(ev) => {
          if (!dropPinMode || !ev.detail?.latLng) return;
          onDropPinAt(ev.detail.latLng.lat, ev.detail.latLng.lng, 4.5, 'pin_adjusted');
        }}
      >
        {sortedLogs.map((item, idx) => {
          const isSelected = activeSite?.id === item.log.id;
          const isHovered = hoveredLogId === item.log.id;
          const zIndex = isSelected ? 1000 : isHovered ? 900 : idx + 1;
          return (
            <WorkerAdvancedPin
              key={item.log.id}
              item={item}
              zIndex={zIndex}
              isSelected={isSelected}
              onSelect={(log, markerEl) => {
                onSelectSite(log);
                setSelectedMarkerEl(markerEl);
                map?.panTo({ lat: item.displayLat, lng: item.displayLng });
                if (map && (map.getZoom() ?? 0) < 15) {
                  map.setZoom(15);
                }
              }}
              onHover={onHoverSite}
            />
          );
        })}

        {/* Dropped / Live GPS Inspection Pin */}
        {droppedPin && (
          <AdvancedMarker
            ref={droppedMarkerRef}
            position={{ lat: droppedPin.lat, lng: droppedPin.lng }}
            draggable={true}
            zIndex={1100}
            title={droppedPin.locationName}
            onClick={() => setDroppedInfoOpen(true)}
            onDragEnd={(ev) => {
              const pos = ev.latLng;
              if (pos) {
                onDropPinAt(pos.lat(), pos.lng(), 4.5, 'pin_adjusted');
              }
            }}
          >
            <Pin
              background={droppedPin.source === 'hardware_gps' ? '#2563eb' : '#dc2626'}
              borderColor="#ffffff"
              glyphColor="#ffffff"
              scale={1.15}
            />
          </AdvancedMarker>
        )}

        {droppedInfoOpen && droppedMarkerEl && droppedPin && (
          <InfoWindow
            anchor={droppedMarkerEl}
            onCloseClick={() => setDroppedInfoOpen(false)}
          >
            <div className="min-w-[200px] p-1 text-[#19231f] font-sans">
              <div className="text-[11px] font-black uppercase text-[#1e40af]">
                {droppedPin.source === 'hardware_gps' ? '📡 Your Live GPS Position' : '📍 Inspection Pin (Draggable)'}
              </div>
              <div className="text-xs font-bold mt-1">{droppedPin.locationName}</div>
              <div className="text-[11px] font-mono text-[#475569] mt-1">
                {droppedPin.lat.toFixed(6)}°, {droppedPin.lng.toFixed(6)}° (±{droppedPin.accuracy}m)
              </div>
              <div className="text-[11px] font-bold text-[#1b4332] mt-1">
                {formatDist(droppedPin.distanceToHubM)} from {droppedPin.nearestHubName.split('(')[0].trim()}
              </div>
            </div>
          </InfoWindow>
        )}

        {/* Active Worksite Pin InfoWindow */}
        {activeSite && selectedMarkerEl && (
          <InfoWindow
            anchor={selectedMarkerEl}
            onCloseClick={() => setSelectedMarkerEl(null)}
          >
            <div className="min-w-[235px] max-w-[280px] p-1 text-[#19231f] font-sans space-y-1.5">
              <div className="flex items-center justify-between gap-2 border-b border-gray-200 pb-1">
                <span className="text-[10px] font-black uppercase text-[#059669]">
                  {activeSite.telemetry_source === 'hardware_gps' ? 'JUDICIAL GNSS FIX' : 'WORKSITE PIN'}
                </span>
                <span className="text-[10px] font-mono font-bold bg-[#e0f2fe] text-[#0369a1] px-1.5 py-0.5 rounded">
                  ±{Math.round(activeSite.gps_accuracy_meters || 8)}m
                </span>
              </div>
              <div className="text-xs font-black leading-snug">
                {activeSite.location_name || 'Work Site'}
              </div>
              <div className="text-[11px] text-[#334155]">
                <strong>Worker:</strong> {activeSite.worker_name ? `${activeSite.worker_name} · ` : ''}
                <span className="font-mono">{activeSite.phone_number}</span>
              </div>
              <div className="text-[11px] font-mono font-bold text-[#0f766e]">
                {Number(activeSite.latitude).toFixed(6)}°, {Number(activeSite.longitude).toFixed(6)}°
              </div>
              <div className="text-[11px] font-black text-[#166534]">
                Wage: ₹{(Number(activeSite.actual_wage_earned ?? activeSite.estimated_wage) || 600).toFixed(2)} · #{activeSite.verification_token}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => onOpenReceipt(activeSite)}
                  className="px-2 py-1 bg-[#1b4332] text-white rounded text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <FileText className="w-3 h-3" />
                  <span>Slip</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenCourtExhibit(activeSite)}
                  className="px-2 py-1 bg-[#8c6721] text-white rounded text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Scale className="w-3 h-3" />
                  <span>Exhibit</span>
                </button>
                {onAttendanceAction && (userRole === 'employer' || userRole === 'administrator') && (
                  <>
                    <button
                      type="button"
                      onClick={() => onAttendanceAction(activeSite.id, 'acknowledge')}
                      className="px-2 py-1 bg-[#047857] text-white rounded text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Confirm</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onAttendanceAction(activeSite.id, 'dispute')}
                      className="px-2 py-1 bg-[#9b2226] text-white rounded text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <AlertTriangle className="w-3 h-3" />
                      <span>Flag</span>
                    </button>
                  </>
                )}
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${activeSite.latitude},${activeSite.longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2 py-1 bg-[#eff6ff] border border-[#2563eb]/40 text-[#1d4ed8] rounded text-[10px] font-bold flex items-center gap-1 no-underline"
                >
                  <Navigation className="w-3 h-3" />
                  <span>Navigate</span>
                </a>
                <a
                  href={`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${activeSite.latitude},${activeSite.longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2 py-1 bg-[#f8fafc] border border-gray-300 text-[#19231f] rounded text-[10px] font-bold flex items-center gap-1 no-underline"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Street View</span>
                </a>
              </div>
            </div>
          </InfoWindow>
        )}
      </GoogleMap>
    </div>
  );
};

class GoogleMapsErrorBoundary extends React.Component<
  { onAuthFailure: (reason?: string) => void; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { onAuthFailure: (reason?: string) => void; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(): void {
    this.props.onAuthFailure('Google Maps component threw an initialization error. Switched to interactive GIS map.');
  }

  render(): React.ReactNode {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

export const GoogleMapsWorksiteCanvas: React.FC<GoogleMapsWorksiteCanvasProps> = (props) => {
  return (
    <GoogleMapsErrorBoundary onAuthFailure={props.onAuthFailure}>
      <APIProvider
        apiKey={props.apiKey}
        libraries={['marker', 'places', 'routes', 'geometry']}
        language="en"
        region="IN"
      >
        <GoogleMapsInnerController {...props} />
      </APIProvider>
    </GoogleMapsErrorBoundary>
  );
};

export default GoogleMapsWorksiteCanvas;
