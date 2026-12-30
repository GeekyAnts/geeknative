import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { AppIcons } from '#/generated/icons'
import { strings } from '#/generated/strings'
import { notificationPresentation } from './NotificationPresentation'
import { notificationPath } from './openNotificationRoute'

/** In-app banner for a due row while the tab is visible. */
export function NotificationBanner() {
  const navigate = useNavigate()
  const [, setTick] = useState(0)
  useEffect(() => notificationPresentation.subscribe(() => setTick((value) => value + 1)), [])
  const notification = notificationPresentation.banner
  useEffect(() => {
    if (!notification) return
    const timer = window.setTimeout(() => notificationPresentation.dismissBanner(), 4000)
    return () => window.clearTimeout(timer)
  }, [notification])
  if (!notification) return null
  return (
    <div className="flex justify-center px-lg pt-lg motion-safe:transition motion-safe:duration-fast">
      <div
        data-testid="notifications.banner"
        aria-label={strings.notificationsBannerLabel}
        className="flex w-full max-w-2xl items-start gap-md rounded-lg bg-surface p-lg text-on-surface shadow-low"
      >
        <button
          type="button"
          className="flex min-h-touch-target min-w-0 flex-1 items-start gap-md text-left"
          onClick={() => {
            void navigate({ to: notificationPath(notification.route) })
            notificationPresentation.dismissBanner()
          }}
        >
          <AppIcons.bell className="size-icon-md shrink-0" />
          <span className="flex min-w-0 flex-col gap-xs">
            <span className="text-title">{notification.title}</span>
            <span className="text-body text-on-surface-variant">{notification.body}</span>
          </span>
        </button>
        <button
          type="button"
          data-testid="notifications.bannerDismiss"
          className="inline-flex min-h-touch-target shrink-0 items-center px-md text-label text-primary"
          onClick={() => notificationPresentation.dismissBanner()}
        >
          {strings.notificationsBannerDismiss}
        </button>
      </div>
    </div>
  )
}
