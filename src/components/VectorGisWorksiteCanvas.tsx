import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import {
  CheckCircle2,
  Compass,
  Crosshair,
  ExternalLink,
  Flame,
  Navigation,
  Route as RouteIcon,
  Ruler,
  Trash2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { UserRole, WorkLog } from '../types';
import {
  KNOWN_HUBS,
  RoadRouteResult,
  calculateDistanceMeters,
  fetchRoadRoute,
  findNearestHub,
} from '../utils/geolocation';

export type VectorMapStyle = 'vector3d' | 'bright' | 'satellite' | 'voyager';
export type VectorTravelMode = 'driving' | 'two_wheeler' | 'walking';

function resolveMapLibreWorkerUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null') {
    return `${window.location.origin}/maplibre-gl-worker.js`;
  }
  return '/maplibre-gl-worker.js';
}

try {
  if (typeof window !== 'undefined' && typeof maplibregl.setWorkerUrl === 'function') {
    maplibregl.setWorkerUrl(resolveMapLibreWorkerUrl());
  }
} catch {
  // Handled during map initialization
}

export interface VectorPositionedLog {
  log: WorkLog;
  rawLat: number;
  rawLng: number;
  displayLat: number;
  displayLng: number;
  wasSpread: boolean;
}

export interface VectorDroppedPin {
  lat: number;
  lng: number;
  accuracy: number;
  locationName: string;
  nearestHubName: string;
  distanceToHubM: number;
  source: 'hardware_gps' | 'pin_adjusted' | 'network_approx';
}

interface VectorGisWorksiteCanvasProps {
  positionedLogs: VectorPositionedLog[];
  selectedWorker: string;
  activeSite: WorkLog | null;
  hoveredLogId: string | null;
  droppedPin: VectorDroppedPin | null;
  dropPinMode: boolean;
  showGeofences: boolean;
  mapStyle: VectorMapStyle;
  is3DMode: boolean;
  heatmapEnabled: boolean;
  crosshairMode: boolean;
  measureMode: boolean;
  routeEnabled: boolean;
  travelMode: VectorTravelMode;
  flyToRequest: { lat: number; lng: number; zoom: number; nonce: number } | null;
  fitAllNonce: number;
  rotateDeltaNonce: { delta: number; nonce: number } | null;
  userRole: UserRole;
  onSelectSite: (log: WorkLog | null) => void;
  onHoverSite: (id: string | null) => void;
  onDropPinAt: (
    lat: number,
    lng: number,
    accuracy?: number,
    source?: 'hardware_gps' | 'pin_adjusted' | 'network_approx',
    knownName?: string
  ) => void;
  onOpenReceipt: (log: WorkLog) => void;
  onOpenCourtExhibit: (log: WorkLog) => void;
  onAttendanceAction?: (id: string, action: 'acknowledge' | 'dispute') => void;
  onWebGLUnavailable: () => void;
}

export function isWebGLSupported(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
    );
  } catch {
    return false;
  }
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

function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

function formatDurationSec(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

function createCircleRing(lng: number, lat: number, radiusMeters: number, steps = 40): [number, number][] {
  const coords: [number, number][] = [];
  const earthR = 6371008.8;
  const latRad = (lat * Math.PI) / 180;
  for (let i = 0; i <= steps; i++) {
    const angle = (i * 2 * Math.PI) / steps;
    const dLat = (radiusMeters / earthR) * Math.cos(angle);
    const dLng = (radiusMeters / (earthR * Math.max(0.2, Math.cos(latRad)))) * Math.sin(angle);
    coords.push([lng + (dLng * 180) / Math.PI, lat + (dLat * 180) / Math.PI]);
  }
  return coords;
}

function getStyleSpec(style: VectorMapStyle): string | maplibregl.StyleSpecification {
  if (style === 'vector3d') {
    return 'https://tiles.openfreemap.org/styles/liberty';
  }
  if (style === 'bright') {
    return 'https://tiles.openfreemap.org/styles/bright';
  }
  if (style === 'satellite') {
    return {
      version: 8,
      sources: {
        esri: {
          type: 'raster',
          tiles: [
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          ],
          tileSize: 256,
          attribution: '&copy; Esri World Imagery | Shramik Sakshi',
          maxzoom: 19,
        },
        cartoLabels: {
          type: 'raster',
          tiles: ['https://a.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}.png'],
          tileSize: 256,
          maxzoom: 19,
        },
      },
      layers: [
        { id: 'satellite-base', type: 'raster', source: 'esri' },
        { id: 'satellite-labels', type: 'raster', source: 'cartoLabels' },
      ],
    };
  }
  return {
    version: 8,
    sources: {
      voyager: {
        type: 'raster',
        tiles: [
          'https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
          'https://b.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
        ],
        tileSize: 256,
        attribution: '&copy; OpenStreetMap &copy; CARTO',
        maxzoom: 19,
      },
    },
    layers: [{ id: 'voyager-base', type: 'raster', source: 'voyager' }],
  };
}

export const VectorGisWorksiteCanvas: React.FC<VectorGisWorksiteCanvasProps> = ({
  positionedLogs,
  selectedWorker,
  activeSite,
  hoveredLogId,
  droppedPin,
  dropPinMode,
  showGeofences,
  mapStyle,
  is3DMode,
  heatmapEnabled,
  crosshairMode,
  measureMode,
  routeEnabled,
  travelMode,
  flyToRequest,
  fitAllNonce,
  rotateDeltaNonce,
  onSelectSite,
  onHoverSite,
  onDropPinAt,
  onWebGLUnavailable,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const markerElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const droppedMarkerRef = useRef<maplibregl.Marker | null>(null);
  const styleAppliedRef = useRef<VectorMapStyle | null>(null);
  const hasAutoFittedRef = useRef(false);
  const lastWorkerRef = useRef<string | null>(null);

  // Latest prop callbacks inside map event closures
  const dropPinModeRef = useRef(dropPinMode);
  const measureModeRef = useRef(measureMode);
  const onDropPinAtRef = useRef(onDropPinAt);
  const onSelectSiteRef = useRef(onSelectSite);
  const onHoverSiteRef = useRef(onHoverSite);
  dropPinModeRef.current = dropPinMode;
  measureModeRef.current = measureMode;
  onDropPinAtRef.current = onDropPinAt;
  onSelectSiteRef.current = onSelectSite;
  onHoverSiteRef.current = onHoverSite;

  const [mapReady, setMapReady] = useState(false);
  const [styleRevision, setStyleRevision] = useState(0);
  const [crosshairCenter, setCrosshairCenter] = useState<{ lat: number; lng: number }>({
    lat: 13.031245,
    lng: 77.516582,
  });
  const [measurePoints, setMeasurePoints] = useState<Array<[number, number]>>([]);
  const [routeResult, setRouteResult] = useState<RoadRouteResult | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [showRouteSteps, setShowRouteSteps] = useState(false);

  // Clear measure points when exiting measure mode
  useEffect(() => {
    if (!measureMode) {
      setMeasurePoints([]);
    }
  }, [measureMode]);

  const totalMeasureMeters = useMemo(() => {
    let total = 0;
    for (let i = 1; i < measurePoints.length; i++) {
      const [lng1, lat1] = measurePoints[i - 1];
      const [lng2, lat2] = measurePoints[i];
      total += calculateDistanceMeters(lat1, lng1, lat2, lng2);
    }
    return Math.round(total);
  }, [measurePoints]);

  // Helper to install custom GeoJSON sources & layers after every style load
  const installOverlayLayers = (map: maplibregl.Map) => {
    if (!map.getSource('geofence-zones')) {
      map.addSource('geofence-zones', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }
    if (!map.getLayer('geofence-fill')) {
      map.addLayer({
        id: 'geofence-fill',
        type: 'fill',
        source: 'geofence-zones',
        paint: {
          'fill-color': '#1E7587',
          'fill-opacity': 0.08,
        },
      });
    }
    if (!map.getLayer('geofence-outline')) {
      map.addLayer({
        id: 'geofence-outline',
        type: 'line',
        source: 'geofence-zones',
        paint: {
          'line-color': '#1E7587',
          'line-width': 2,
          'line-dasharray': [3, 2],
          'line-opacity': 0.85,
        },
      });
    }

    if (!map.getSource('pin-accuracy-rings')) {
      map.addSource('pin-accuracy-rings', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }
    if (!map.getLayer('pin-accuracy-fill')) {
      map.addLayer({
        id: 'pin-accuracy-fill',
        type: 'fill',
        source: 'pin-accuracy-rings',
        paint: {
          'fill-color': ['get', 'color'],
          'fill-opacity': 0.16,
        },
      });
    }
    if (!map.getLayer('pin-accuracy-stroke')) {
      map.addLayer({
        id: 'pin-accuracy-stroke',
        type: 'line',
        source: 'pin-accuracy-rings',
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 1.5,
          'line-opacity': 0.85,
        },
      });
    }

    if (!map.getSource('workforce-heat')) {
      map.addSource('workforce-heat', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }
    if (!map.getLayer('workforce-heat-layer')) {
      map.addLayer({
        id: 'workforce-heat-layer',
        type: 'heatmap',
        source: 'workforce-heat',
        layout: { visibility: 'none' },
        paint: {
          'heatmap-weight': ['coalesce', ['get', 'weight'], 1],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 4, 0.9, 15, 2.4],
          'heatmap-color': [
            'interpolate',
            ['linear'],
            ['heatmap-density'],
            0,
            'rgba(33,102,172,0)',
            0.25,
            'rgb(56,189,248)',
            0.5,
            'rgb(34,197,94)',
            0.75,
            'rgb(250,204,21)',
            1,
            'rgb(220,38,38)',
          ],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 4, 24, 15, 42],
          'heatmap-opacity': 0.78,
        },
      });
    }

    if (!map.getSource('road-route')) {
      map.addSource('road-route', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }
    if (!map.getLayer('road-route-casing')) {
      map.addLayer({
        id: 'road-route-casing',
        type: 'line',
        source: 'road-route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': 8,
          'line-opacity': 0.92,
        },
      });
    }
    if (!map.getLayer('road-route-line')) {
      map.addLayer({
        id: 'road-route-line',
        type: 'line',
        source: 'road-route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#1d4ed8',
          'line-width': 4.5,
          'line-opacity': 0.95,
        },
      });
    }

    if (!map.getSource('measure-path')) {
      map.addSource('measure-path', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }
    if (!map.getLayer('measure-line')) {
      map.addLayer({
        id: 'measure-line',
        type: 'line',
        source: 'measure-path',
        paint: {
          'line-color': '#dc2626',
          'line-width': 3,
          'line-dasharray': [2, 2],
        },
      });
    }
    if (!map.getLayer('measure-points')) {
      map.addLayer({
        id: 'measure-points',
        type: 'circle',
        source: 'measure-path',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': 6,
          'circle-color': '#dc2626',
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2,
        },
      });
    }
  };

  // Initialize MapLibre GL map once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    if (!isWebGLSupported()) {
      onWebGLUnavailable();
      return;
    }

    let map: maplibregl.Map;
    try {
      if (typeof maplibregl.setWorkerUrl === 'function') {
        maplibregl.setWorkerUrl(resolveMapLibreWorkerUrl());
      }
      const first = positionedLogs[0];
      const initialLat = first ? first.rawLat : 13.031245;
      const initialLng = first ? first.rawLng : 77.516582;
      const initialZoom = first ? 14.2 : 13;

      styleAppliedRef.current = mapStyle;
      map = new maplibregl.Map({
        container,
        style: getStyleSpec(mapStyle),
        center: [initialLng, initialLat],
        zoom: initialZoom,
        pitch: is3DMode ? 50 : 0,
        bearing: is3DMode ? -16 : 0,
        maxZoom: 19,
        minZoom: 3,
        attributionControl: false,
      });

      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
      map.addControl(new maplibregl.ScaleControl({ maxWidth: 110, unit: 'metric' }), 'bottom-left');
      map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    } catch {
      onWebGLUnavailable();
      return;
    }

    let fallbackUsed = false;
    let initialStyleDone = false;

    const triggerVoyagerFallback = () => {
      if (fallbackUsed) return;
      fallbackUsed = true;
      try {
        map.setStyle(getStyleSpec('voyager'));
      } catch {
        onWebGLUnavailable();
      }
    };

    // Safety timer: if OpenFreeMap vector style takes >3.8s or is blocked silently, switch to raster Voyager
    const styleWatchdog = window.setTimeout(() => {
      if (!initialStyleDone && !fallbackUsed) {
        triggerVoyagerFallback();
      }
    }, 3800);

    map.on('error', (ev: any) => {
      const msg = String(ev?.error?.message || ev?.message || '').toLowerCase();
      if (msg.includes('worker failed to load') || msg.includes('failed to initialize webgl')) {
        window.clearTimeout(styleWatchdog);
        onWebGLUnavailable();
        return;
      }
      if (
        !initialStyleDone &&
        !fallbackUsed &&
        (msg.includes('fetch') ||
          msg.includes('load failed') ||
          msg.includes('network') ||
          msg.includes('style') ||
          msg.includes('ajax') ||
          ev?.sourceId === 'openmaptiles')
      ) {
        triggerVoyagerFallback();
      }
    });

    map.on('style.load', () => {
      initialStyleDone = true;
      window.clearTimeout(styleWatchdog);
      installOverlayLayers(map);
      setMapReady(true);
      setStyleRevision((r) => r + 1);
      map.resize();
    });

    map.on('move', () => {
      const c = map.getCenter();
      setCrosshairCenter({
        lat: Number(c.lat.toFixed(6)),
        lng: Number(c.lng.toFixed(6)),
      });
    });

    map.on('click', (e: maplibregl.MapMouseEvent) => {
      const lat = Number(e.lngLat.lat.toFixed(6));
      const lng = Number(e.lngLat.lng.toFixed(6));
      if (measureModeRef.current) {
        setMeasurePoints((prev) => [...prev, [lng, lat]]);
        return;
      }
      if (dropPinModeRef.current) {
        onDropPinAtRef.current(lat, lng, 4.5, 'pin_adjusted');
      }
    });

    mapRef.current = map;

    const ro = new ResizeObserver(() => {
      map.resize();
    });
    ro.observe(container);

    return () => {
      window.clearTimeout(styleWatchdog);
      ro.disconnect();
      markersRef.current.forEach((m) => m.remove());
      markersRef.current.clear();
      markerElsRef.current.clear();
      droppedMarkerRef.current?.remove();
      droppedMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  // Switch style seamlessly when user toggles mapStyle
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleAppliedRef.current === mapStyle) return;
    styleAppliedRef.current = mapStyle;
    setMapReady(false);
    map.setStyle(getStyleSpec(mapStyle));
  }, [mapStyle]);

  // Toggle smooth 3D Pitch / Bearing tilt
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({
      pitch: is3DMode ? 52 : 0,
      bearing: is3DMode ? -18 : 0,
      duration: 650,
    });
  }, [is3DMode]);

  // Rotate camera on compass step button
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !rotateDeltaNonce) return;
    const nextBearing = rotateDeltaNonce.delta === 0 ? 0 : map.getBearing() + rotateDeltaNonce.delta;
    map.easeTo({ bearing: nextBearing, duration: 400 });
  }, [rotateDeltaNonce]);

  // Update GeoJSON geofence circles + pin accuracy rings + heatmap points cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const geofenceSource = map.getSource('geofence-zones') as maplibregl.GeoJSONSource | undefined;
    if (geofenceSource) {
      geofenceSource.setData({
        type: 'FeatureCollection',
        features: showGeofences
          ? KNOWN_HUBS.map((hub) => ({
              type: 'Feature',
              properties: { name: hub.name },
              geometry: {
                type: 'Polygon',
                coordinates: [createCircleRing(hub.lng, hub.lat, hub.radiusM, 48)],
              },
            }))
          : [],
      });
    }

    const ringSource = map.getSource('pin-accuracy-rings') as maplibregl.GeoJSONSource | undefined;
    if (ringSource) {
      const features: GeoJSON.Feature[] = positionedLogs.map((item) => {
        const cat = getCategory(item.log);
        const color = cat === 'disputed' ? '#E84A36' : cat === 'verified' ? '#10B981' : '#E8C547';
        return {
          type: 'Feature',
          properties: { color },
          geometry: {
            type: 'Polygon',
            coordinates: [
              createCircleRing(
                item.rawLng,
                item.rawLat,
                Math.max(Number(item.log.gps_accuracy_meters) || 8, 12),
                28
              ),
            ],
          },
        };
      });

      if (droppedPin) {
        features.push({
          type: 'Feature',
          properties: { color: '#2563eb' },
          geometry: {
            type: 'Polygon',
            coordinates: [createCircleRing(droppedPin.lng, droppedPin.lat, Math.max(droppedPin.accuracy, 10), 28)],
          },
        });
      }

      ringSource.setData({ type: 'FeatureCollection', features });
    }

    const heatSource = map.getSource('workforce-heat') as maplibregl.GeoJSONSource | undefined;
    if (heatSource) {
      heatSource.setData({
        type: 'FeatureCollection',
        features: positionedLogs.map((item) => ({
          type: 'Feature',
          properties: {
            weight: getCategory(item.log) === 'disputed' ? 1.5 : 1.0,
          },
          geometry: {
            type: 'Point',
            coordinates: [item.rawLng, item.rawLat],
          },
        })),
      });
    }

    if (map.getLayer('workforce-heat-layer')) {
      map.setLayoutProperty('workforce-heat-layer', 'visibility', heatmapEnabled ? 'visible' : 'none');
    }
  }, [mapReady, styleRevision, positionedLogs, droppedPin, showGeofences, heatmapEnabled]);

  // Sync HTML markers for worker attendance pins
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current.clear();
    markerElsRef.current.clear();

    const bounds = new maplibregl.LngLatBounds();

    positionedLogs.forEach((item) => {
      bounds.extend([item.rawLng, item.rawLat]);
      const cat = getCategory(item.log);
      const bg = cat === 'disputed' ? '#CB382D' : cat === 'verified' ? '#1B4332' : '#826020';
      const acc = Math.round(Number(item.log.gps_accuracy_meters) || 8);

      const wrapper = document.createElement('div');
      wrapper.style.cursor = 'pointer';
      wrapper.style.display = 'flex';
      wrapper.style.flexDirection = 'column';
      wrapper.style.alignItems = 'center';
      wrapper.title = `${item.log.location_name || 'Worksite'} · #${item.log.verification_token}`;

      const badge = document.createElement('div');
      badge.style.background = bg;
      badge.style.color = '#ffffff';
      badge.style.border = '2.5px solid #232b28';
      badge.style.borderRadius = '9999px';
      badge.style.padding = '3px 8px';
      badge.style.fontSize = '11px';
      badge.style.fontWeight = '900';
      badge.style.fontFamily = 'monospace';
      badge.style.boxShadow = '2px 2px 0px #232b28';
      badge.style.display = 'flex';
      badge.style.alignItems = 'center';
      badge.style.gap = '4px';
      badge.style.whiteSpace = 'nowrap';
      badge.style.transition = 'transform 0.15s ease, box-shadow 0.15s ease';
      badge.innerHTML = `<span>${cat === 'disputed' ? '⚠️' : '📍'}</span><span>±${acc}m</span>`;

      const stem = document.createElement('div');
      stem.style.width = '0';
      stem.style.height = '0';
      stem.style.borderLeft = '6px solid transparent';
      stem.style.borderRight = '6px solid transparent';
      stem.style.borderTop = '7px solid #232b28';

      wrapper.appendChild(badge);
      wrapper.appendChild(stem);

      wrapper.addEventListener('mouseenter', () => {
        onHoverSiteRef.current(item.log.id);
      });
      wrapper.addEventListener('mouseleave', () => {
        onHoverSiteRef.current(null);
      });
      wrapper.addEventListener('click', (ev) => {
        ev.stopPropagation();
        onSelectSiteRef.current(item.log);
        map.flyTo({
          center: [item.displayLng, item.displayLat],
          zoom: Math.max(map.getZoom(), 15),
          duration: 700,
        });
      });

      const marker = new maplibregl.Marker({ element: wrapper, anchor: 'bottom' })
        .setLngLat([item.displayLng, item.displayLat])
        .addTo(map);

      markersRef.current.set(item.log.id, marker);
      markerElsRef.current.set(item.log.id, badge);
    });

    if (
      positionedLogs.length > 0 &&
      !bounds.isEmpty() &&
      (!hasAutoFittedRef.current || lastWorkerRef.current !== selectedWorker)
    ) {
      hasAutoFittedRef.current = true;
      lastWorkerRef.current = selectedWorker;
      const sw = bounds.getSouthWest();
      const ne = bounds.getNorthEast();
      const spanMeters = calculateDistanceMeters(sw.lat, sw.lng, ne.lat, ne.lng);
      if (selectedWorker === 'All Workers' && spanMeters > 120000) {
        // Focus crisp 3D street-level view on primary active worksite cluster instead of zooming out to all-India outline
        const primary = positionedLogs[0];
        map.flyTo({
          center: [primary.rawLng, primary.rawLat],
          zoom: 14.2,
          pitch: is3DMode ? 52 : 0,
          duration: 750,
        });
      } else {
        map.fitBounds(bounds, { padding: 56, maxZoom: 15, duration: 750 });
      }
    }
  }, [positionedLogs, selectedWorker]);

  // Highlight hovered/selected marker badge smoothly without re-creating markers
  useEffect(() => {
    markerElsRef.current.forEach((badge, id) => {
      const selected = activeSite?.id === id;
      const hovered = hoveredLogId === id;
      badge.style.transform = selected || hovered ? 'scale(1.16)' : 'scale(1)';
      badge.style.borderColor = selected ? '#fde047' : '#232b28';
      badge.style.boxShadow = selected
        ? '0 0 0 3px rgba(250, 204, 21, 0.6), 2px 3px 6px rgba(0,0,0,0.45)'
        : '2px 2px 0px #232b28';
      const el = badge.parentElement;
      if (el) el.style.zIndex = selected ? '40' : hovered ? '30' : '10';
    });
  }, [activeSite?.id, hoveredLogId]);

  // Render draggable dropped/user inspection pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    droppedMarkerRef.current?.remove();
    droppedMarkerRef.current = null;

    if (!droppedPin) return;

    const el = document.createElement('div');
    el.style.cursor = 'grab';
    el.style.zIndex = '50';
    const isGps = droppedPin.source === 'hardware_gps';
    const isNet = droppedPin.source === 'network_approx';
    const color = isGps ? '#2563eb' : isNet ? '#7c3aed' : '#dc2626';
    el.innerHTML = `
      <div style="position:relative;width:30px;height:30px;display:flex;align-items:center;justify-content:center;">
        <div style="position:absolute;inset:0;border-radius:9999px;background:${color};opacity:0.28;"></div>
        <div style="width:18px;height:18px;border-radius:9999px;background:${color};border:3px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.45);"></div>
      </div>
    `;

    const popup = new maplibregl.Popup({ offset: 18 }).setHTML(`
      <div style="font-family:Inter,sans-serif;min-width:190px;padding:2px;">
        <div style="font-size:11px;font-weight:900;color:${color};text-transform:uppercase;">
          ${isGps ? '📡 Live GNSS Hardware Fix' : isNet ? '🌐 Network Approx Fix (Drag Pin!)' : '📍 Inspection Pin (Draggable)'}
        </div>
        <div style="font-size:12px;font-weight:700;margin-top:3px;color:#19231f;">${droppedPin.locationName}</div>
        <div style="font-family:monospace;font-size:10px;color:#475569;margin-top:3px;">
          ${droppedPin.lat.toFixed(6)}°, ${droppedPin.lng.toFixed(6)}° (±${droppedPin.accuracy}m)
        </div>
      </div>
    `);

    const marker = new maplibregl.Marker({ element: el, draggable: true })
      .setLngLat([droppedPin.lng, droppedPin.lat])
      .setPopup(popup)
      .addTo(map);

    marker.on('dragend', () => {
      const pos = marker.getLngLat();
      onDropPinAtRef.current(pos.lat, pos.lng, 4.5, 'pin_adjusted');
    });

    droppedMarkerRef.current = marker;
  }, [droppedPin]);

  // Fetch & render live OSRM road route when both droppedPin & activeSite exist
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource('road-route') as maplibregl.GeoJSONSource | undefined;

    if (
      !routeEnabled ||
      !droppedPin ||
      !activeSite ||
      activeSite.latitude === null ||
      activeSite.longitude === null
    ) {
      setRouteResult(null);
      source?.setData({ type: 'FeatureCollection', features: [] });
      return;
    }

    let cancelled = false;
    setRouteLoading(true);
    const destLat = Number(activeSite.latitude);
    const destLng = Number(activeSite.longitude);

    fetchRoadRoute(droppedPin.lat, droppedPin.lng, destLat, destLng, travelMode)
      .then((route) => {
        if (cancelled) return;
        setRouteResult(route);
        setRouteLoading(false);
        const s = mapRef.current?.getSource('road-route') as maplibregl.GeoJSONSource | undefined;
        s?.setData({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'LineString',
                coordinates: route.coordinates,
              },
            },
          ],
        });

        const routeBounds = new maplibregl.LngLatBounds();
        route.coordinates.forEach(([lng, lat]) => routeBounds.extend([lng, lat]));
        if (!routeBounds.isEmpty()) {
          mapRef.current?.fitBounds(routeBounds, { padding: 64, maxZoom: 15, duration: 750 });
        }
      })
      .catch(() => {
        if (!cancelled) setRouteLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mapReady, styleRevision, routeEnabled, droppedPin, activeSite, travelMode]);

  // Update interactive multi-point ruler path
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource('measure-path') as maplibregl.GeoJSONSource | undefined;
    if (!source) return;

    const features: GeoJSON.Feature[] = measurePoints.map(([lng, lat], idx) => ({
      type: 'Feature',
      properties: { idx },
      geometry: { type: 'Point', coordinates: [lng, lat] },
    }));
    if (measurePoints.length >= 2) {
      features.push({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: measurePoints },
      });
    }
    source.setData({ type: 'FeatureCollection', features });
  }, [mapReady, styleRevision, measurePoints]);

  // FlyTo request from parent search/hub/pin list
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToRequest) return;
    map.flyTo({
      center: [flyToRequest.lng, flyToRequest.lat],
      zoom: flyToRequest.zoom,
      duration: 800,
    });
  }, [flyToRequest]);

  // Fit all request from parent
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fitAllNonce === 0) return;
    const bounds = new maplibregl.LngLatBounds();
    positionedLogs.forEach((p) => bounds.extend([p.rawLng, p.rawLat]));
    if (droppedPin) bounds.extend([droppedPin.lng, droppedPin.lat]);
    if (bounds.isEmpty()) {
      map.flyTo({ center: [78.9629, 20.5937], zoom: 4.5, duration: 700 });
      return;
    }
    map.fitBounds(bounds, { padding: 56, maxZoom: 15, duration: 750 });
  }, [fitAllNonce]);

  const nearestToCrosshair = useMemo(
    () => findNearestHub(crosshairCenter.lat, crosshairCenter.lng),
    [crosshairCenter]
  );

  return (
    <div className="relative w-full h-full min-h-[380px] select-none bg-[#e8ece7]">
      <div
        ref={containerRef}
        className={`w-full h-full min-h-[380px] ${crosshairMode || measureMode ? 'cursor-crosshair' : ''}`}
      />
      {!mapReady && (
        <div className="pointer-events-none absolute top-3 right-14 z-20 bg-[#FFFDF8]/95 border border-[#1B4332]/40 px-2.5 py-1 rounded text-[11px] font-bold text-[#1B4332] shadow-xs">
          Loading 3D map tiles...
        </div>
      )}

      {/* Uber/Rapido-Style Precision Center Crosshair HUD */}
      {crosshairMode && (
        <>
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-20">
            <div className="relative flex items-center justify-center">
              <div className="w-11 h-11 rounded-full border-2 border-[#dc2626] bg-[#dc2626]/10 animate-pulse" />
              <Crosshair className="w-6 h-6 text-[#dc2626] absolute" />
            </div>
          </div>
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 bg-[#19231f]/95 text-white px-3 py-2 rounded-lg border-2 border-[#c29437] shadow-lg flex items-center gap-3 max-w-[92%] flex-wrap justify-center">
            <div className="text-[11px] font-mono">
              <div className="font-black text-[#fde047]">
                {crosshairCenter.lat.toFixed(6)}° N, {crosshairCenter.lng.toFixed(6)}° E
              </div>
              <div className="text-[10px] text-[#e0ede5]">
                {formatDistance(nearestToCrosshair.distanceM)} from{' '}
                {nearestToCrosshair.hub.name.split('(')[0].trim()}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onDropPinAt(crosshairCenter.lat, crosshairCenter.lng, 4.5, 'pin_adjusted')}
              className="px-2.5 py-1 bg-[#2d6a4f] hover:bg-[#40916c] text-white rounded text-[11px] font-black flex items-center gap-1 cursor-pointer border border-white/40"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-[#4ade80]" />
              <span>Lock Center Pin</span>
            </button>
          </div>
        </>
      )}

      {/* Multi-Point Distance Ruler HUD */}
      {measureMode && (
        <div className="absolute top-3 left-3 z-30 bg-[#FFFDF8]/95 border-2 border-[#DC2626] rounded-lg px-3 py-2 shadow-md text-xs space-y-1 max-w-xs">
          <div className="font-black text-[#CB382D] flex items-center gap-1.5">
            <Ruler className="w-3.5 h-3.5" />
            <span>Distance Ruler ({measurePoints.length} points)</span>
          </div>
          <div className="font-mono font-bold text-[#19231f]">
            {measurePoints.length < 2
              ? 'Tap 2+ points on the map to measure distance'
              : `Total Span: ${formatDistance(totalMeasureMeters)}`}
          </div>
          {measurePoints.length > 0 && (
            <button
              type="button"
              onClick={() => setMeasurePoints([])}
              className="px-2 py-0.5 bg-[#fef2f2] border border-[#dc2626]/40 text-[#9b2226] rounded text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear Ruler</span>
            </button>
          )}
        </div>
      )}

      {/* Active 3D / Heatmap Mode Status Chips */}
      {(is3DMode || heatmapEnabled) && !crosshairMode && !measureMode && (
        <div className="pointer-events-none absolute top-3 left-3 z-20 flex items-center gap-1.5 flex-wrap">
          {is3DMode && (
            <span className="bg-[#19231f]/90 text-[#fde047] px-2.5 py-1 rounded text-[10px] font-black uppercase tracking-wider border border-[#c29437] shadow-sm inline-flex items-center gap-1">
              <Compass className="w-3 h-3" />
              <span>3D Buildings &amp; Pitch Active</span>
            </span>
          )}
          {heatmapEnabled && (
            <span className="bg-[#9b2226]/90 text-white px-2.5 py-1 rounded text-[10px] font-black uppercase tracking-wider border border-white/30 shadow-sm inline-flex items-center gap-1">
              <Flame className="w-3 h-3" />
              <span>Workforce Density Heatmap</span>
            </span>
          )}
        </div>
      )}

      {/* Turn-by-Turn OSRM Road Route Card */}
      {(routeLoading || routeResult) && (
        <div className="absolute bottom-8 left-3 right-3 sm:right-auto sm:w-80 z-20 bg-[#FFFDF8]/96 border-2 border-[#1D4ED8] rounded-lg shadow-xl overflow-hidden text-xs">
          <div className="bg-[#1D4ED8] text-white px-3 py-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-black truncate">
              <RouteIcon className="w-4 h-4 shrink-0" />
              {routeLoading ? (
                <span>Calculating road route...</span>
              ) : (
                <span className="truncate">
                  {formatDistance(routeResult!.distanceMeters)} · {formatDurationSec(routeResult!.durationSeconds)}
                </span>
              )}
            </div>
            {routeResult && activeSite && (
              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href={`https://www.google.com/maps/dir/?api=1&origin=${droppedPin?.lat},${droppedPin?.lng}&destination=${activeSite.latitude},${activeSite.longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2 py-0.5 bg-white text-[#1d4ed8] rounded text-[10px] font-black inline-flex items-center gap-1 no-underline"
                >
                  <Navigation className="w-3 h-3" />
                  <span>GMap Nav</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
                {routeResult.steps.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowRouteSteps((v) => !v)}
                    className="p-0.5 bg-white/15 rounded cursor-pointer"
                    aria-label="Toggle turn-by-turn directions"
                  >
                    {showRouteSteps ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                  </button>
                )}
              </div>
            )}
          </div>
          {routeResult && showRouteSteps && (
            <div className="max-h-40 overflow-y-auto divide-y divide-gray-200 bg-white">
              {routeResult.steps.map((step, idx) => (
                <div key={idx} className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-[#19231f]">
                    {idx + 1}. {step.instruction}
                  </span>
                  <span className="font-mono text-[10px] text-[#475569] shrink-0">
                    {formatDistance(step.distanceMeters)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default VectorGisWorksiteCanvas;
