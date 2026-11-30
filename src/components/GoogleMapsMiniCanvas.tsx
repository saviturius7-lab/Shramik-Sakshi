import React, { useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Search, X } from 'lucide-react';

interface GoogleMapsMiniCanvasProps {
  apiKey: string;
  lat: number;
  lng: number;
  accuracy: number;
  mapType: 'street' | 'satellite';
  onPinMove: (lat: number, lng: number, customLabel?: string) => void;
  onAuthFailure: (reason?: string) => void;
}

const MiniPlacesSearch: React.FC<{ onPick: (lat: number, lng: number, name: string) => void }> = ({
  onPick,
}) => {
  const placesLib = useMapsLibrary('places');
  const map = useMap();
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const tokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);

  useEffect(() => {
    if (!placesLib || !query.trim()) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        if (!tokenRef.current) tokenRef.current = new placesLib.AutocompleteSessionToken();
        const res = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: query,
          sessionToken: tokenRef.current,
          includedRegionCodes: ['in'],
        });
        if (!cancelled) setSuggestions(res.suggestions || []);
      } catch {
        if (!cancelled) setSuggestions([]);
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [placesLib, query]);

  const handleSelect = async (s: google.maps.places.AutocompleteSuggestion) => {
    if (!s.placePrediction) return;
    try {
      const place = s.placePrediction.toPlace();
      await place.fetchFields({ fields: ['location', 'displayName', 'formattedAddress'] });
      if (place.location) {
        const lat = place.location.lat();
        const lng = place.location.lng();
        const label =
          [place.displayName, place.formattedAddress].filter(Boolean).join(', ') ||
          s.placePrediction.text.text;
        onPick(lat, lng, label);
        map?.panTo({ lat, lng });
        map?.setZoom(16);
      }
    } finally {
      tokenRef.current = null;
      setSuggestions([]);
      setQuery('');
    }
  };

  return (
    <div className="absolute top-2 left-2 right-12 z-20 max-w-xs">
      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-[#3d4a44]" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search gate or landmark on GMap..."
          className="w-full pl-7 pr-6 py-1 bg-white/95 border border-[#232b28] rounded text-[11px] font-semibold text-[#19231f] shadow"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSuggestions([]);
            }}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer text-[#3d4a44]"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>
      {suggestions.length > 0 && (
        <div className="mt-1 bg-white border border-[#232b28] rounded shadow-lg divide-y divide-gray-200 max-h-36 overflow-y-auto">
          {suggestions.map((s, idx) => (
            <button
              key={s.placePrediction?.placeId || idx}
              type="button"
              onClick={() => handleSelect(s)}
              className="w-full text-left px-2.5 py-1.5 text-[11px] hover:bg-[#ecfdf5] font-semibold cursor-pointer block"
            >
              📍 {s.placePrediction?.text.text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

const MiniInner: React.FC<GoogleMapsMiniCanvasProps> = ({
  lat,
  lng,
  accuracy,
  mapType,
  onPinMove,
  onAuthFailure,
}) => {
  const map = useMap();
  const status = useApiLoadingStatus();
  const circleRef = useRef<google.maps.Circle | null>(null);

  useEffect(() => {
    if (status === APILoadingStatus.AUTH_FAILURE || status === APILoadingStatus.FAILED) {
      onAuthFailure('Google Maps mini-map failed to load. Switched to interactive GIS map.');
      return;
    }
    if (status === APILoadingStatus.LOADED) {
      return;
    }
    const timer = window.setTimeout(() => {
      onAuthFailure('Google Maps mini-map timed out while loading. Switched to interactive GIS map.');
    }, 8000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [status, onAuthFailure]);

  useEffect(() => {
    if (!map) return;
    map.panTo({ lat, lng });
  }, [map, lat, lng]);

  useEffect(() => {
    if (!map) return;
    if (circleRef.current) circleRef.current.setMap(null);
    const c = new google.maps.Circle({
      map,
      center: { lat, lng },
      radius: Math.max(accuracy, 5),
      strokeColor: '#dc2626',
      strokeOpacity: 0.85,
      strokeWeight: 1.5,
      fillColor: '#f87171',
      fillOpacity: 0.18,
      clickable: false,
    });
    circleRef.current = c;
    return () => c.setMap(null);
  }, [map, lat, lng, accuracy]);

  return (
    <div className="relative w-full h-56" style={{ minHeight: '220px' }}>
      <MiniPlacesSearch onPick={(nLat, nLng, label) => onPinMove(nLat, nLng, label)} />
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={{ lat, lng }}
        defaultZoom={16}
        mapTypeId={mapType === 'satellite' ? 'hybrid' : 'roadmap'}
        gestureHandling="greedy"
        streetViewControl={true}
        mapTypeControl={false}
        fullscreenControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
        onClick={(ev) => {
          if (ev.detail?.latLng) {
            onPinMove(ev.detail.latLng.lat, ev.detail.latLng.lng);
          }
        }}
      >
        <AdvancedMarker
          position={{ lat, lng }}
          draggable={true}
          onDragEnd={(ev) => {
            if (ev.latLng) {
              onPinMove(ev.latLng.lat(), ev.latLng.lng());
            }
          }}
        >
          <Pin background="#dc2626" borderColor="#232b28" glyphColor="#ffffff" scale={1.1} />
        </AdvancedMarker>
      </GoogleMap>
    </div>
  );
};

class GoogleMapsMiniErrorBoundary extends React.Component<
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
    this.props.onAuthFailure('Google Maps mini-map threw an initialization error. Switched to interactive GIS map.');
  }

  render(): React.ReactNode {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

export const GoogleMapsMiniCanvas: React.FC<GoogleMapsMiniCanvasProps> = (props) => {
  return (
    <GoogleMapsMiniErrorBoundary onAuthFailure={props.onAuthFailure}>
      <APIProvider
        apiKey={props.apiKey}
        libraries={['marker', 'places']}
        language="en"
        region="IN"
      >
        <MiniInner {...props} />
      </APIProvider>
    </GoogleMapsMiniErrorBoundary>
  );
};

export default GoogleMapsMiniCanvas;
