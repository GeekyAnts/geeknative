import { notificationFromPush, type AppNotification } from './Notification'
import type { NotificationsRepository } from './NotificationsRepository'

const DB_NAME = 'geeknative-notifications'
const STORE = 'pending'

function openPending(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** Moves rows the service worker stored into the inbox, then clears them. */
export async function drainPendingPushes(repository: NotificationsRepository): Promise<void> {
  if (typeof indexedDB === 'undefined') return
  const db = await openPending()
  const rows = await new Promise<AppNotification[]>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    const store = tx.objectStore(STORE)
    const read = store.getAll()
    read.onsuccess = () => {
      store.clear()
      const stored = Array.isArray(read.result) ? read.result : []
      resolve(stored.flatMap((row) => {
        const data = row as Record<string, unknown>
        const strings: Record<string, string | undefined> = {}
        for (const key of ['id', 'kind', 'title', 'body', 'createdAt', 'route']) {
          const value = data[key]
          if (typeof value === 'string') strings[key] = value
        }
        const params = data.routeParams
        if (params && typeof params === 'object') strings.routeParams = JSON.stringify(params)
        const notification = notificationFromPush(strings)
        return notification ? [notification] : []
      }))
    }
    read.onerror = () => reject(read.error)
  })
  for (const row of rows) await repository.upsert(row)
}
