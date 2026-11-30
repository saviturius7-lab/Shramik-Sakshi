import React from 'react';
import ReactDOM from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import App from './App';
import './index.css';

import { isGoogleMapsKeyErrorText } from './utils/googleMapsKey';

if (typeof window !== 'undefined') {
  if (import.meta.env.DEV && 'serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
  }
  (window as any).gm_authFailure = () => {
    window.dispatchEvent(
      new CustomEvent('shramik-gmaps-error', {
        detail: { reason: 'Google Maps API key authentication failed. Switched to interactive GIS map.' },
      })
    );
  };
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    origConsoleError.apply(console, args);
    const msg = args.map((a) => String(a)).join(' ');
    if (isGoogleMapsKeyErrorText(msg)) {
      window.dispatchEvent(
        new CustomEvent('shramik-gmaps-error', {
          detail: { reason: 'Google Maps API key or service check failed. Switched to interactive GIS map.' },
        })
      );
    }
  };
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

