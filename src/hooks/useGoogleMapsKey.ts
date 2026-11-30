import { useCallback, useEffect, useState } from 'react';
import { apiUrl } from '../utils/apiBase';
import { normalizeAndValidateGoogleMapsKey } from '../utils/googleMapsKey';

export type GoogleMapsKeySource = 'env' | 'server' | 'none';

interface GoogleMapsKeyState {
  apiKey: string | null;
  checked: boolean;
  authFailed: boolean;
  errorMessage: string | null;
  keySource: GoogleMapsKeySource;
  markAuthFailed: (reason?: string) => void;
}

// Session-wide circuit breaker so all mounted map instances fall back in lockstep
let sessionAuthFailedReason: string | null = null;

export function resetGoogleMapsSessionFailureForTest(): void {
  sessionAuthFailedReason = null;
}

export function useGoogleMapsKey(): GoogleMapsKeyState {
  const rawEnvKey =
    typeof import.meta !== 'undefined'
      ? ((import.meta as any).env?.VITE_GOOGLE_MAPS_API_KEY as unknown)
      : '';
  const rawEnvString = typeof rawEnvKey === 'string' ? rawEnvKey.trim() : '';
  const validEnvKey = normalizeAndValidateGoogleMapsKey(rawEnvKey);
  const envKeyMalformed = Boolean(rawEnvString) && !validEnvKey;

  const [apiKey, setApiKey] = useState<string | null>(() =>
    sessionAuthFailedReason ? null : validEnvKey
  );
  const [keySource, setKeySource] = useState<GoogleMapsKeySource>(() =>
    validEnvKey && !sessionAuthFailedReason ? 'env' : 'none'
  );
  const [checked, setChecked] = useState<boolean>(
    Boolean(validEnvKey || sessionAuthFailedReason)
  );
  const [authFailed, setAuthFailed] = useState<boolean>(
    Boolean(sessionAuthFailedReason)
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(
    sessionAuthFailedReason
  );

  useEffect(() => {
    const onAuthError = (evt: Event) => {
      const detail = (evt as CustomEvent<{ reason?: string }>).detail;
      const reason =
        detail?.reason ||
        'Google Maps API key unavailable or invalid. Using interactive GIS map.';
      sessionAuthFailedReason = reason;
      setAuthFailed(true);
      setApiKey(null);
      setKeySource('none');
      setChecked(true);
      setErrorMessage(reason);
    };

    window.addEventListener('shramik-gmaps-error', onAuthError);

    if (sessionAuthFailedReason) {
      setAuthFailed(true);
      setApiKey(null);
      setKeySource('none');
      setChecked(true);
      setErrorMessage(sessionAuthFailedReason);
      return () => {
        window.removeEventListener('shramik-gmaps-error', onAuthError);
      };
    }

    if (!validEnvKey) {
      let active = true;
      fetch(apiUrl('/api/maps/config'))
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              configured?: boolean;
              apiKey?: string | null;
              reason?: string | null;
            } | null
          ) => {
            if (!active) return;
            const validServerKey = normalizeAndValidateGoogleMapsKey(data?.apiKey);
            if (data?.configured && validServerKey) {
              setApiKey(validServerKey);
              setKeySource('server');
            } else if (envKeyMalformed || data?.reason) {
              const reason =
                data?.reason ||
                'Configured VITE_GOOGLE_MAPS_API_KEY is invalid or a placeholder. Switched to interactive GIS map.';
              sessionAuthFailedReason = reason;
              setAuthFailed(true);
              setErrorMessage(reason);
              setApiKey(null);
              setKeySource('none');
            } else {
              setApiKey(null);
              setKeySource('none');
            }
            setChecked(true);
          }
        )
        .catch(() => {
          if (!active) return;
          if (envKeyMalformed) {
            const reason =
              'Configured VITE_GOOGLE_MAPS_API_KEY is invalid. Switched to interactive GIS map.';
            sessionAuthFailedReason = reason;
            setAuthFailed(true);
            setErrorMessage(reason);
          }
          setChecked(true);
        });
      return () => {
        active = false;
        window.removeEventListener('shramik-gmaps-error', onAuthError);
      };
    }

    return () => {
      window.removeEventListener('shramik-gmaps-error', onAuthError);
    };
  }, [validEnvKey, envKeyMalformed]);

  const markAuthFailed = useCallback((reason?: string) => {
    const resolvedReason =
      reason ||
      'Google Maps could not be initialized. Switched to interactive GIS map.';
    if (sessionAuthFailedReason === resolvedReason) return;
    sessionAuthFailedReason = resolvedReason;
    setAuthFailed(true);
    setApiKey(null);
    setKeySource('none');
    setChecked(true);
    setErrorMessage(resolvedReason);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('shramik-gmaps-error', {
          detail: { reason: resolvedReason },
        })
      );
    }
  }, []);

  return {
    apiKey: authFailed ? null : apiKey,
    checked,
    authFailed,
    errorMessage,
    keySource: authFailed ? 'none' : keySource,
    markAuthFailed,
  };
}
