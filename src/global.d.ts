export interface ShramikNativeBridge {
  isMockLocationEnabled?: () => boolean;
  getLocationPermissionLevel?: () => 'precise' | 'coarse' | 'denied';
  requestLocationPermission?: () => void;
  openAppLocationSettings?: () => void;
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
