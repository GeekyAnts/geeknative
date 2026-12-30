import { configureLiveLogicSdk, startRealtime } from '#/core/LogicSdk'
import { browserNotifications } from '#/features/notifications/BrowserNotifications'
import { LocalNotificationsRepository } from '#/features/notifications/LocalNotificationsRepository'
import { notificationPresentation } from '#/features/notifications/NotificationPresentation'
import type { NotificationsRepository } from '#/features/notifications/NotificationsRepository'
import { LocalStorageSettingsRepository } from '#/features/settings/LocalStorageSettingsRepository'
import type { SettingsRepository } from '#/features/settings/settingsViewModel'

/**
 * The app's dependencies, created once per router and shared through router context.
 * Swap an implementation here (for example, a backend-backed repository) without touching screens.
 * Notifications start local. To use a server, pass the same local repository as the device
 * preference and a RemoteNotificationsRepository around your gateway.
 */
export interface AppContainer {
  settingsRepository: SettingsRepository
  notificationsRepository: NotificationsRepository
}

export function createAppContainer(): AppContainer {
  configureLiveLogicSdk()
  startRealtime()
  // During server rendering there's no localStorage, so the repository falls back to defaults.
  const storage = typeof window === 'undefined' ? undefined : window.localStorage
  const notifications = new LocalNotificationsRepository(storage)
  if (storage) {
    notifications.scheduler = browserNotifications
    notifications.presenter = (notification) => notificationPresentation.present(notification)
    notifications.shouldSuppress = (notification) => notificationPresentation.shouldSuppress(notification)
    void notificationPresentation.deliverDue(notifications)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void notificationPresentation.deliverDue(notifications)
    })
  }
  return {
    settingsRepository: new LocalStorageSettingsRepository(storage),
    notificationsRepository: notifications,
  }
}
