import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'in.shramiksakshi.app',
  appName: 'Shramik Sakshi',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    allowNavigation: [
      'ais-pre-kow6nu3nag7pcrf54yqprh-834356401001.asia-southeast1.run.app',
      'ais-dev-kow6nu3nag7pcrf54yqprh-834356401001.asia-southeast1.run.app',
      'nominatim.openstreetmap.org',
    ],
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
