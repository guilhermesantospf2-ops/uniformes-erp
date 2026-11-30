const CACHE_NAME = 'texfy-erp-desktop-v10.2.0';

const CORE_ASSETS = [
  '/',
  '/index.html',
  '/demo.html',
  '/cliente',
  '/cliente.html',
  '/time',
  '/time.html',
  '/coleta',
  '/coleta.html',
  '/style.css?v=10.2.0',
  '/app.js?v=10.2.0',
  '/cloud-sync.js?v=10.2.0',
  '/nesting-engine.js?v=10.0.0',
  '/market-benchmark.js?v=10.0.0',
  '/mock-data.js?v=10.2.0',
  '/pwa-install.js?v=10.2.0',
  '/pix-engine.js?v=10.0.0',
  '/pix-qrcode.min.js',
  '/infinitepay-engine.js?v=10.0.0',
  '/jszip.min.js',
  '/tecnospeed-engine.js?v=10.2.0',
  '/manifest.json',
  '/favicon.ico',
  '/assets/favicon.png',
  '/assets/icon-192.png',
  '/assets/icon-512.png',
  '/assets/texfy-icon.png',
  '/assets/texfy-logo.png'
];

function isArquivoCritico(request, url) {
  const dest = request.destination || '';
  const path = (url.pathname || '').toLowerCase();
  if (request.mode === 'navigate' || dest === 'document' || dest === 'script' || dest === 'style') {
    return true;
  }
  return path === '/' || path.endsWith('.html') || path.endsWith('.js') || path.endsWith('.css');
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(CORE_ASSETS).catch((err) => {
        console.warn('[PWA ServiceWorker] Cache inicial parcial:', err);
      });
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            console.log('[PWA ServiceWorker] Deletando cache antigo:', key);
            return caches.delete(key);
          }
          return null;
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Estratégia Network-First estrita: nunca serve JS/CSS/HTML antigo quando há internet
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Não intercepta chamadas externas, APIs backend nem métodos diferentes de GET
  if (url.origin !== self.location.origin || event.request.method !== 'GET' || url.pathname.startsWith('/api/')) {
    return;
  }

  // Arquivos críticos (HTML, app.js, cloud-sync.js, tecnospeed-engine.js, pwa-install.js, CSS):
  // Sempre força rede com cache: 'no-store' e só recorre ao cache se estiver offline.
  if (isArquivoCritico(event.request, url)) {
    event.respondWith(
      fetch(event.request.url, { cache: 'no-store', credentials: 'same-origin' })
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, clone).catch(() => {});
            });
          }
          return networkResponse;
        })
        .catch(() => {
          return caches.match(event.request).then((cachedResponse) => {
            if (cachedResponse) return cachedResponse;
            if (event.request.mode === 'navigate' || event.request.destination === 'document') {
              return caches.match('/index.html') || new Response('Modo Offline', { status: 503 });
            }
            return new Response('Recurso Indisponível Offline', { status: 503 });
          });
        })
    );
    return;
  }

  // Demais arquivos estáticos (imagens, ícones, manifest): Network-First com fallback offline
  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.ok && networkResponse.status === 200) {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, clone).catch(() => {});
          });
        }
        return networkResponse;
      })
      .catch(() => {
        return caches.match(event.request).then((cachedResponse) => {
          if (cachedResponse) {
            return cachedResponse;
          }
          return new Response('Recurso Indisponível Offline', { status: 503 });
        });
      })
  );
});
