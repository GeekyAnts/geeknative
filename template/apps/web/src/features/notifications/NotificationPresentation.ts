import type { AppNotification } from './Notification'
import type { NotificationsRepository } from './NotificationsRepository'
import { openNotificationRoute } from './openNotificationRoute'

type Listener = () => void

/** Chooses the in-app banner or the OS notification, and holds the suppress hook. */
class NotificationPresentation {
  banner: AppNotification | null = null
  shouldSuppress: (notification: AppNotification) => boolean = () => false
  /** Tests set this. Live code leaves it undefined and reads visibility. */
  isForegroundOverride: boolean | undefined
  /** Tests record OS posts. Live code leaves it undefined and uses the Notification API. */
  postOs: ((notification: AppNotification) => void) | undefined
  private listeners = new Set<Listener>()

  get isForeground(): boolean {
    if (this.isForegroundOverride !== undefined) return this.isForegroundOverride
    return typeof document !== 'undefined' && document.visibilityState === 'visible'
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  present(notification: AppNotification): void {
    if (this.shouldSuppress(notification)) return
    if (this.isForeground) {
      this.banner = notification
      this.emit()
      return
    }
    if (this.postOs) this.postOs(notification)
    else showOs(notification)
  }

  dismissBanner(): void {
    this.banner = null
    this.emit()
  }

  async deliverDue(repository: NotificationsRepository): Promise<void> {
    await repository.deliverDue(nowIso(), (notification) => this.present(notification))
  }

  private emit(): void {
    for (const listener of this.listeners) listener()
  }
}

export const notificationPresentation = new NotificationPresentation()

export function nowIso(): string {
  return new Date().toISOString()
}

export function isFuture(deliverAt: string, now = nowIso()): boolean {
  return deliverAt > now
}

export function notificationIsDeliverable(notification: AppNotification, enabled: boolean): boolean {
  return enabled && notification.deliverAt !== null && notification.deliveredAt === null
}

function showOs(notification: AppNotification): void {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return
  if (Notification.permission !== 'granted') return
  const posted = new Notification(notification.title, { body: notification.body, tag: notification.id })
  posted.onclick = () => {
    window.focus()
    openNotificationRoute(notification.route, notification.routeParams)
    posted.close()
  }
}
