import { getMessaging, onMessage } from 'firebase/messaging'
import { notificationFromPush } from './Notification'
import type { NotificationsRepository } from './NotificationsRepository'
import { firebaseApp, firebaseWebConfig } from './firebaseWeb'
import { syncInstall } from './installs'
import { drainPendingPushes } from './pendingPushes'

const PROMPTED_KEY = 'installs.prompted'

/**
 * Asks once, on the first launch, when the browser has not been asked yet.
 * A token is written only after Allow. Later changes go through Settings.
 */
export async function registerWebPush(repository: NotificationsRepository): Promise<void> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return
  if (!firebaseWebConfig() || !firebaseApp()) return

  const prompted = localStorage.getItem(PROMPTED_KEY) === 'yes'
  if (Notification.permission === 'default' && !prompted) {
    localStorage.setItem(PROMPTED_KEY, 'yes')
    const permission = await Notification.requestPermission()
    if (permission === 'granted') await repository.setEnabled(true)
  }
  if (Notification.permission !== 'granted') return

  await drainPendingPushes(repository)
  await syncInstall(await repository.isEnabled())
  listenForMessages(repository)
}

let listening = false

function listenForMessages(repository: NotificationsRepository) {
  if (listening) return
  const app = firebaseApp()
  if (!app) return
  listening = true
  onMessage(getMessaging(app), (payload) => {
    const data = payload.data ?? {}
    const notification = notificationFromPush({
      id: data.id,
      kind: data.kind,
      title: data.title || payload.notification?.title,
      body: data.body || payload.notification?.body,
      route: data.route,
      routeParams: data.routeParams,
      createdAt: data.createdAt,
    })
    if (!notification) return
    void repository.upsert(notification)
  })
}
