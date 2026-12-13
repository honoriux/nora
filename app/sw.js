// Service worker: permite usar la app sin conexión.
// Sirve desde caché y actualiza en segundo plano. Cuando cambia CACHE, este service worker nuevo descarga todos los
// ficheros saltándose la caché HTTP (GitHub Pages la pone de 10 minutos), toma el control y la app se recarga sola (app.js).
// CACHE tiene que coincidir con APP_VERSION de app.js ('panel-1.0.4'); de aquí sale también el versionName de Android.
const CACHE = 'panel-1.0.4';
const FILES = ['./', 'index.html', 'styles.css', 'savey.js', 'app.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

// El 13/12/2026 GitHub Pages sirvió ficheros vacíos con un «200 OK» y Nora se quedó en blanco: un fichero vacío nunca es bueno
const valida = async res => res.ok && (await res.clone().blob()).size > 0;
// Para instalar la versión nueva tienen que llegar bien todos: cada uno se pide hasta 4 veces (con otra dirección, para que no
// responda la caché del servidor). Si alguno no llega, no se instala nada y Nora sigue con la versión que tenía.
async function descargar(f) {
  for (let i = 0; i < 4; i++) {
    const res = await fetch(new Request(`${f}?v=${CACHE}-${i}${i ? '-' + Date.now() : ''}`, { cache: 'reload' })).catch(() => null);
    if (res && await valida(res)) return res;
    await new Promise(r => setTimeout(r, 500 * (i + 1)));
  }
  throw new Error('No se ha podido descargar ' + f);
}
self.addEventListener('install', e => {
  e.waitUntil(Promise.all(FILES.map(descargar)).then(async l => { const c = await caches.open(CACHE); await Promise.all(FILES.map((f, i) => c.put(f, l[i]))); }).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.searchParams.has('fresh')) return; // la app pregunta por la última versión publicada: siempre a la red
  e.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(e.request, { ignoreSearch: true });
    const network = fetch(e.request).then(async res => { if (await valida(res)) { cache.put(e.request, res.clone()); return res; } return cached || res; }).catch(() => cached);
    return cached || network;
  }));
});

// Notificaciones: el aviso diario que manda la Action de panel-data (cifrado; solo lo lee este dispositivo).
// Al tocarla se abre Nora (o se trae al frente si ya estaba abierta).
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Nora', { body: d.body || '', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: d.tag || 'nora-aviso', data: { url: d.url || './' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => l.length ? l[0].focus() : self.clients.openWindow(e.notification.data?.url || './')));
});
