const PLACEHOLDER_PATTERNS = [
  'your_',
  'your-',
  'api_key',
  'apikey',
  'placeholder',
  'changeme',
  'replace_me',
  'replace-me',
  'example',
  'dummy',
  'invalid',
  'undefined',
  'null',
  'none',
  'false',
  'true',
  'todo',
  'insert',
  'enter_your',
  'paste_your',
];

/**
 * Validates that a configured Google Maps API key is structurally usable
 * (non-empty, >= 20 chars, URL-safe key characters only, and not a placeholder/sentinel string).
 */
export function normalizeAndValidateGoogleMapsKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/^["']|["']$/g, '');
  if (!trimmed) return null;
  if (trimmed.length < 20) return null;
  if (/\s/.test(trimmed)) return null;
  if (/[<>{}$]/.test(trimmed)) return null;

  const lower = trimmed.toLowerCase();
  if (PLACEHOLDER_PATTERNS.some((pattern) => lower.includes(pattern))) {
    return null;
  }

  // Standard Google Cloud API keys use alphanumeric characters, underscores, and hyphens.
  if (!/^[A-Za-z0-9_-]{20,}$/.test(trimmed)) {
    return null;
  }

  return trimmed;
}

const GMAPS_CONSOLE_ERROR_TOKENS = [
  'InvalidKeyMapError',
  'MissingKeyMapError',
  'ExpiredKeyMapError',
  'RefererNotAllowedMapError',
  'ApiNotActivatedMapError',
  'BillingNotEnabledMapError',
  'DeletedApiProjectMapError',
  'ApiProjectMapError',
  'OverQuotaMapError',
  'RequestDeniedMapError',
  'Google Maps JavaScript API error',
];

/**
 * Matches known Google Maps JavaScript SDK runtime/authentication error strings.
 */
export function isGoogleMapsKeyErrorText(message: string): boolean {
  if (!message) return false;
  return GMAPS_CONSOLE_ERROR_TOKENS.some((token) => message.includes(token));
}
