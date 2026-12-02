import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'in.shramiksakshi.app',
  appName: 'Shramik Sakshi',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    allowNavigation: [
      'ais-pre-uoqvwycrm5u3fbnfejrbix-231442645315.asia-northeast1.run.app',
      'ais-dev-uoqvwycrm5u3fbnfejrbix-231442645315.asia-northeast1.run.app',
      'nominatim.openstreetmap.org',
      'gen-lang-client-0502150102.firebaseapp.com',
      'accounts.google.com',
      'firestore.googleapis.com',
    ],
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
