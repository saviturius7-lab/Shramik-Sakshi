import React from 'react';
import ReactDOM from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import App from './App';
import './index.css';

if (typeof window !== 'undefined') {
  if (import.meta.env.DEV && 'serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
  }
  (window as any).gm_authFailure = () => {
    window.dispatchEvent(
      new CustomEvent('shramik-gmaps-error', {
        detail: { reason: 'Google Maps API key authentication or domain restriction check failed.' },
      })
    );
  };
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    origConsoleError.apply(console, args);
    const msg = args.map((a) => String(a)).join(' ');
    if (msg.includes('OverQuotaMapError') || msg.includes('ApiProjectMapError')) {
      window.dispatchEvent(
        new CustomEvent('shramik-gmaps-error', {
          detail: { reason: 'Google Maps service unavailable. Using interactive GIS map.' },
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

