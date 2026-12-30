// @vitest-environment happy-dom
import { describe, expect, test } from 'vitest'
import { click, renderApp } from '#/testing/renderApp'
import type { AppNotification } from './Notification'
import { notificationPresentation } from './NotificationPresentation'

const row: AppNotification = {
  id: 'due',
  kind: 'reminder',
  title: 'Banner title',
  body: 'Banner body',
  createdAt: '2026-01-01T00:00:00Z',
  readAt: null,
  route: 'home',
  routeParams: {},
  deliverAt: '2026-01-01T00:00:00Z',
  deliveredAt: null,
}

describe('Notification banner', () => {
  test('AC-notifications-8: the banner shows the row title and body, and dismiss hides it', async () => {
    const app = await renderApp('/')
    notificationPresentation.isForegroundOverride = true
    notificationPresentation.present(row)
    await click(null)
    const banner = document.querySelector('[data-testid="notifications.banner"]')
    expect(banner?.textContent).toContain('Banner title')
    expect(banner?.textContent).toContain('Banner body')
    await click(document.querySelector('[data-testid="notifications.bannerDismiss"]'))
    expect(document.querySelector('[data-testid="notifications.banner"]')).toBeNull()
    app.unmount()
    notificationPresentation.dismissBanner()
  })
})
