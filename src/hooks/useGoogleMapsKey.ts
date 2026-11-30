import { useEffect, useState } from 'react';

interface GoogleMapsKeyState {
  apiKey: string | null;
  checked: boolean;
  authFailed: boolean;
  errorMessage: string | null;
  markAuthFailed: (reason?: string) => void;
}

export function useGoogleMapsKey(): GoogleMapsKeyState {
  const envKey =
    (typeof import.meta !== 'undefined' &&
      (import.meta as any).env?.VITE_GOOGLE_MAPS_API_KEY) ||
    '';
  const normalizedEnvKey = String(envKey).trim();

  const [apiKey, setApiKey] = useState<string | null>(normalizedEnvKey || null);
  const [checked, setChecked] = useState<boolean>(Boolean(normalizedEnvKey));
  const [authFailed, setAuthFailed] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const onAuthError = (evt: Event) => {
      const detail = (evt as CustomEvent<{ reason?: string }>).detail;
      setAuthFailed(true);
      setErrorMessage(
        detail?.reason || 'Google Maps API authentication check failed.'
      );
    };
    window.addEventListener('shramik-gmaps-error', onAuthError);

    if (!normalizedEnvKey) {
      let active = true;
      fetch('/api/maps/config')
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { configured?: boolean; apiKey?: string | null } | null) => {
          if (!active) return;
          if (data?.configured && data.apiKey) {
            setApiKey(data.apiKey);
          }
          setChecked(true);
        })
        .catch(() => {
          if (active) setChecked(true);
        });
      return () => {
        active = false;
        window.removeEventListener('shramik-gmaps-error', onAuthError);
      };
    }

    return () => {
      window.removeEventListener('shramik-gmaps-error', onAuthError);
    };
  }, [normalizedEnvKey]);

  const markAuthFailed = (reason?: string) => {
    setAuthFailed(true);
    setErrorMessage(reason || 'Unable to load Google Maps JS SDK.');
  };

  return {
    apiKey: authFailed ? null : apiKey,
    checked,
    authFailed,
    errorMessage,
    markAuthFailed,
  };
}
