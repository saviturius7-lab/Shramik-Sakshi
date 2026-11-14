export interface ShramikNativeBridge {
  isMockLocationEnabled?: () => boolean;
  getLocationPermissionLevel?: () => 'precise' | 'coarse' | 'denied';
  getPlatformInfo?: () => string;
  isNativeBridgeReady?: () => boolean;
  getAppVersion?: () => string;
}

declare global {
  interface Window {
    ShramikNative?: ShramikNativeBridge;
  }
}

export {};
