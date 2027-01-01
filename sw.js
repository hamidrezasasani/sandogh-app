const CACHE_NAME = 'sandogh-v1';
const APP_SHELL = [
  './',
  './index.html',
  './app.js',
  './styles.css',
  './manifest.json',
  'https://cdn.tailwindcss.com',
  'https://cdn.jsdelivr.net/gh/rastikerdar/vazirmatn@v33.003/Vazirmatn-font-face.css'
];

// نصب: کش کردن App Shell
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

// فعال‌سازی: پاک کردن کش‌های قدیمی
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// استراتژی fetch:
// - برای API (GAS): Network-First با fallback به کش
// - برای فایل‌های استاتیک: Cache-First
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  
  // اگر درخواست به GAS است
  if (url.hostname.includes('script.google.com') || url.hostname.includes('googleusercontent.com')) {
    event.respondWith(
      fetch(event.request).catch(() => {
        return new Response(JSON.stringify({ success: false, message: 'آفلاین - در صف همگام‌سازی' }), {
          headers: { 'Content-Type': 'application/json' }
        });
      })
    );
    return;
  }
  
  // فایل‌های استاتیک: Cache-First
  event.respondWith(
    caches.match(event.request).then(cached => {
      if (cached) return cached;
      return fetch(event.request).then(response => {
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
        }
        return response;
      }).catch(() => caches.match('./index.html'));
    })
  );
});

// Background Sync (پشتیبانی در Chrome)
self.addEventListener('sync', event => {
  if (event.tag === 'sandogh-sync') {
    event.waitUntil(notifyClientsToSync());
  }
});

function notifyClientsToSync() {
  return self.clients.matchAll().then(clients => {
    clients.forEach(client => client.postMessage({ type: 'SYNC_NOW' }));
  });
}