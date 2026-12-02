/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-970124e6'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "registerSW.js",
    "revision": "1872c500de691dce40960bb85481de07"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "e1a7496002e0e1e65fb57ea2f30237e1"
  }, {
    "url": "pwa-512x512.png",
    "revision": "ef4c3ef4c0e465ca2e41ce1893e46579"
  }, {
    "url": "pwa-192x192.png",
    "revision": "86a94e416ba945029f8f61edec192a77"
  }, {
    "url": "maplibre-gl-worker.js",
    "revision": "3728aa2135480acdc1450303e08bef93"
  }, {
    "url": "index.html",
    "revision": "660441127233aeae35e9051e7681943c"
  }, {
    "url": "icon.svg",
    "revision": "85646134a9de7258e716047d3bdc1f94"
  }, {
    "url": "favicon.ico",
    "revision": "854c11bf559ad4b5f03a77fd530b7dc6"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "25f4a0a67fb34eca797ad20daa2834fb"
  }, {
    "url": "presentation-assets/diagram-3-sequence.png",
    "revision": "374f92b146a1bfd6dce3fb63df7a5608"
  }, {
    "url": "presentation-assets/diagram-2-data-flow.png",
    "revision": "c9d44806fa78a39dc3de9760c06b5ef2"
  }, {
    "url": "presentation-assets/diagram-1-architecture.png",
    "revision": "ffedefc62057bac5d50c32de93916368"
  }, {
    "url": "presentation-assets/06-compliance-console.png",
    "revision": "445281ec5daa33f6be6e97754b1eaf12"
  }, {
    "url": "presentation-assets/05-worksite-map.png",
    "revision": "7c8cfa91a3fbed9393bca2434f33a13d"
  }, {
    "url": "presentation-assets/04-digital-receipt-qr.png",
    "revision": "348b1dd56290dba84a016e2d2bcb32ce"
  }, {
    "url": "presentation-assets/03-attendance-register.png",
    "revision": "81573f3fecce52690f8c2c7175f37272"
  }, {
    "url": "presentation-assets/02-worker-passbook.png",
    "revision": "43cd4c6ba37124b67438e7502f34af03"
  }, {
    "url": "presentation-assets/01-attendance-dashboard.png",
    "revision": "c7e8d61841a0c39b2e783908f800e718"
  }, {
    "url": "assets/vendor-D29fYMGx.js",
    "revision": null
  }, {
    "url": "assets/maplibre-Bp4PXCIr.js",
    "revision": null
  }, {
    "url": "assets/leaflet-BdvXphaM.js",
    "revision": null
  }, {
    "url": "assets/index-VBxx3dho.css",
    "revision": null
  }, {
    "url": "assets/index-BIRxIXv8.js",
    "revision": null
  }, {
    "url": "assets/aistudio/image_b3ee8191.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_65d9a9be.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_243d9e86.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "25f4a0a67fb34eca797ad20daa2834fb"
  }, {
    "url": "favicon.ico",
    "revision": "854c11bf559ad4b5f03a77fd530b7dc6"
  }, {
    "url": "icon.svg",
    "revision": "85646134a9de7258e716047d3bdc1f94"
  }, {
    "url": "pwa-192x192.png",
    "revision": "86a94e416ba945029f8f61edec192a77"
  }, {
    "url": "pwa-512x512.png",
    "revision": "ef4c3ef4c0e465ca2e41ce1893e46579"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "e1a7496002e0e1e65fb57ea2f30237e1"
  }, {
    "url": "manifest.webmanifest",
    "revision": "cb36d7eea2582631aaddb06c64e33d43"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html")));
  workbox.registerRoute(({
    url
  }) => url.pathname.startsWith("/api/"), new workbox.NetworkFirst({
    "cacheName": "api-cache",
    "networkTimeoutSeconds": 5,
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 100,
      maxAgeSeconds: 86400
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
