import { Capacitor } from '@capacitor/core';

export const DEFAULT_CLOUD_RUN_API_BASE =
  'https://ais-pre-kow6nu3nag7pcrf54yqprh-834356401001.asia-southeast1.run.app';

export function isNativeAndroidRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (Capacitor.isNativePlatform()) {
      return true;
    }
  } catch {
    // Fallback check when running outside Capacitor runtime
  }
  return Boolean(window.ShramikNative?.isNativeBridgeReady?.());
}

export function resolveApiUrl(
  path: string,
  options?: { isNative?: boolean; configuredBase?: string }
): string {
  if (!path) return path;
  if (/^https?:\/\//i.test(path)) {
    return path;
  }

  const isNative = options?.isNative ?? isNativeAndroidRuntime();
  if (!isNative) {
    return path;
  }

  const rawBase = (options?.configuredBase ?? DEFAULT_CLOUD_RUN_API_BASE).trim();
  const normalizedBase = (rawBase || DEFAULT_CLOUD_RUN_API_BASE).replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

export function getApiBaseUrl(): string {
  if (!isNativeAndroidRuntime()) return '';
  const envBase =
    typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL
      ? String((import.meta as any).env.VITE_API_BASE_URL)
      : '';
  return (envBase || DEFAULT_CLOUD_RUN_API_BASE).trim().replace(/\/+$/, '');
}

export function apiUrl(path: string): string {
  const envBase =
    typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL
      ? String((import.meta as any).env.VITE_API_BASE_URL)
      : '';
  return resolveApiUrl(path, {
    isNative: isNativeAndroidRuntime(),
    configuredBase: envBase || DEFAULT_CLOUD_RUN_API_BASE,
  });
}
