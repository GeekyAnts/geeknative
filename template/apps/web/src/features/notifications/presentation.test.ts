import { afterEach, describe, expect, test } from 'vitest'
import type { AppNotification } from './Notification'
import { notificationPresentation } from './NotificationPresentation'
import { setUserId } from './installs'

function note(): AppNotification {
  return {
    id: 'due',
    kind: 'reminder',
    title: 'due',
    body: 'body',
    createdAt: '2026-01-01T00:00:00Z',
    readAt: null,
    route: 'settings',
    routeParams: { tab: 'saved' },
    deliverAt: '2026-01-01T00:00:00Z',
    deliveredAt: null,
  }
}

afterEach(() => {
  notificationPresentation.dismissBanner()
  notificationPresentation.isForegroundOverride = undefined
  notificationPresentation.postOs = undefined
  notificationPresentation.shouldSuppress = () => false
})

describe('Notification presentation', () => {
  test('AC-notifications-2: a due row in the foreground shows the banner, not the OS', () => {
    const os: string[] = []
    notificationPresentation.isForegroundOverride = true
    notificationPresentation.postOs = (notification) => os.push(notification.id)
    notificationPresentation.present(note())
    expect(notificationPresentation.banner?.id).toBe('due')
    expect(os).toEqual([])
  })

  test('AC-notifications-3: a due row in the background posts an OS notification', () => {
    const os: string[] = []
    notificationPresentation.isForegroundOverride = false
    notificationPresentation.postOs = (notification) => os.push(notification.id)
    notificationPresentation.present(note())
    expect(notificationPresentation.banner).toBeNull()
    expect(os).toEqual(['due'])
  })
})

describe('Install user id', () => {
  test('AC-notifications-7: setUserId is stored for the next install sync', () => {
    const store = new Map<string, string>()
    const localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    }
    Object.defineProperty(globalThis, 'localStorage', { value: localStorage, configurable: true })
    setUserId('user_123')
    expect(localStorage.getItem('installs.userId')).toBe('user_123')
  })
})
