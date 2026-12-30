/* global firebase, indexedDB */
importScripts('https://www.gstatic.com/firebasejs/13.4.0/firebase-app-compat.js')
importScripts('https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging-compat.js')

const params = new URLSearchParams(location.search)
firebase.initializeApp({
  apiKey: params.get('apiKey'),
  authDomain: params.get('authDomain'),
  projectId: params.get('projectId'),
  storageBucket: params.get('storageBucket'),
  messagingSenderId: params.get('messagingSenderId'),
  appId: params.get('appId'),
})

const DB_NAME = 'geeknative-notifications'
const STORE = 'pending'

function openPending() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function remember(row) {
  return openPending().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(row)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  }))
}

const messaging = firebase.messaging()
messaging.onBackgroundMessage((payload) => {
  const data = payload.data || {}
  const title = data.title || ''
  const body = data.body || ''
  if (!title || !data.id) return
  const row = {
    id: data.id,
    kind: data.kind || 'push',
    title,
    body,
    createdAt: data.createdAt || new Date().toISOString(),
    readAt: null,
    route: data.route || null,
    routeParams: {},
    deliverAt: data.createdAt || new Date().toISOString(),
    deliveredAt: new Date().toISOString(),
  }
  if (data.routeParams) {
    try {
      const parsed = JSON.parse(data.routeParams)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) row.routeParams = parsed
    } catch {
      return
    }
  }
  return remember(row).then(() =>
    self.registration.showNotification(title, {
      body,
      data: { route: row.route || '', routeParams: row.routeParams },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const route = event.notification.data?.route || ''
  const routeParams = event.notification.data?.routeParams || {}
  const path = route === 'settings' ? '/settings' : '/'
  const search = new URLSearchParams(routeParams).toString()
  const url = search ? `${path}?${search}` : path
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.postMessage({ type: 'geeknative-notification-open', route, routeParams })
          return client.focus()
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url)
    }),
  )
})
