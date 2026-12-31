// Runs when Whatooz is closed: shows the notifications, opens the right page, and says so when the network is gone.
const OFFLINE = '/offline.html'
const CACHE = 'whatooz-1'

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add(new Request(OFFLINE, { cache: 'reload' }))).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((all) => Promise.all(all.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

// Pages always come from the network: nothing old is ever shown
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE)))
})

const windows = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true })
// Safari takes the permission back from apps that receive without showing
const mustShow = !/Chrome|Chromium|Firefox|Edg/.test(self.navigator.userAgent)

// A page that is closing or still loading does not answer: the notification is then shown as usual
const told = (page, notice) =>
  new Promise((done) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => done(true)
    setTimeout(() => done(false), 1000)
    page.postMessage({ type: 'notice', notice }, [port2])
  })

self.addEventListener('push', (event) => {
  let notice
  try {
    notice = event.data.json()
  } catch {
    return
  }
  event.waitUntil(
    (async () => {
      const open = (await windows()).find((w) => w.focused && new URL(w.url).pathname.startsWith('/dashboard'))
      if (open && (await told(open, notice)) && !mustShow) return
      await self.registration.showNotification(notice.title, {
        body: notice.body,
        tag: notice.tag,
        renotify: true,
        lang: 'fr',
        icon: '/icons/icon-192.png',
        badge: '/icons/badge.png',
        data: { url: notice.url },
      })
    })()
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url || '/dashboard', self.location.origin)
  if (url.origin !== self.location.origin) return
  event.waitUntil(
    (async () => {
      const app = (await windows()).find((w) => new URL(w.url).pathname.startsWith('/dashboard'))
      if (!app) return self.clients.openWindow(url.href)
      await app.focus().catch(() => undefined)
      app.postMessage({ type: 'open', url: url.pathname + url.search })
    })()
  )
})

// The browser renewed its address: the server has to know the new one
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const options = event.oldSubscription?.options
      const fresh = event.newSubscription || (options && (await self.registration.pushManager.subscribe(options)))
      if (!fresh) return
      await fetch('/api/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fresh.toJSON()) })
    })()
  )
})
