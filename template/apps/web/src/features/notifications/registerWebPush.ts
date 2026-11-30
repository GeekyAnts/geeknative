import { getMessaging, onMessage } from 'firebase/messaging'
import type { NotificationsRepository } from './NotificationsRepository'
import { firebaseApp, firebaseWebConfig } from './firebaseWeb'
import { syncInstall } from './installs'

/** Asks on the first visit. A token is written only after Allow, and only when Firebase is configured. */
export async function registerWebPush(repository: NotificationsRepository): Promise<void> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return
  if (!firebaseWebConfig() || !firebaseApp()) return

  let permission = Notification.permission
  if (permission === 'default') permission = await Notification.requestPermission()
  if (permission !== 'granted') return

  if ((await repository.isEnabled()) === false && !localStorage.getItem('installs.prompted')) {
    await repository.setEnabled(true)
  }
  localStorage.setItem('installs.prompted', 'yes')
  await syncInstall(await repository.isEnabled())
  listenForMessages()
}

let listening = false

function listenForMessages() {
  if (listening) return
  const app = firebaseApp()
  if (!app) return
  listening = true
  onMessage(getMessaging(app), (payload) => {
    const title = payload.notification?.title ?? 'Notification'
    const body = payload.notification?.body ?? ''
    void navigator.serviceWorker.getRegistration().then((registration) => {
      void registration?.showNotification(title, { body })
    })
  })
}
