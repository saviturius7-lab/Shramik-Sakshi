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
    "revision": "a74c0defcda8a2a8eaca1e7cc81bb28f"
  }, {
    "url": "icon.svg",
    "revision": "85646134a9de7258e716047d3bdc1f94"
  }, {
    "url": "favicon.ico",
    "revision": "25cc5a2b69e4f54f329ed51a5cefbbdc"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "25f4a0a67fb34eca797ad20daa2834fb"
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
    "url": "assets/index-CdNIIirm.js",
    "revision": null
  }, {
    "url": "assets/index-C2QSn5GI.css",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "25f4a0a67fb34eca797ad20daa2834fb"
  }, {
    "url": "favicon.ico",
    "revision": "25cc5a2b69e4f54f329ed51a5cefbbdc"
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
