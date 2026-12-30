import type { NotificationScheduler } from './LocalNotificationsRepository'
import { notificationPresentation } from './NotificationPresentation'

const timers = new Map<string, ReturnType<typeof setTimeout>>()

/**
 * Schedules a future browser notification. Immediate rows go through the presenter,
 * which shows the in-app banner while the tab is visible.
 */
export const browserNotifications: NotificationScheduler = {
  schedule(notification) {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') return
    if (!notification.deliverAt || notification.deliveredAt) return
    cancel(notification.id)
    const fire = () => notificationPresentation.present(notification)
    const delay = Date.parse(notification.deliverAt) - Date.now()
    if (Number.isNaN(delay) || delay <= 500) fire()
    else timers.set(notification.id, setTimeout(fire, delay))
  },
  cancel,
  cancelAll() {
    for (const id of [...timers.keys()]) cancel(id)
  },
}

function cancel(id: string) {
  const timer = timers.get(id)
  if (timer) clearTimeout(timer)
  timers.delete(id)
}
