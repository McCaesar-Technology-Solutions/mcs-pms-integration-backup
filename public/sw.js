/**
 * Minimal service worker — enables browser “Install app” (PWA).
 * Network-only: no offline data cache (staff app requires internet).
 *
 * Document navigations and Next.js RSC/prefetch requests are left to the
 * browser so the App Router can stream loading shells. A fetch listener is
 * still registered so the app stays installable.
 */
const SW_VERSION = 'mojo-pms-v2'

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

function shouldBypass(request) {
  if (request.mode === 'navigate') return true
  const headers = request.headers
  if (headers.has('RSC') || headers.has('Next-Router-Prefetch')) return true
  if (headers.has('Next-Router-Segment-Prefetch')) return true
  return false
}

self.addEventListener('fetch', (event) => {
  if (shouldBypass(event.request)) return
  event.respondWith(fetch(event.request))
})

void SW_VERSION
