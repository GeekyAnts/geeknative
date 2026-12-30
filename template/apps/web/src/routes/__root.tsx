import { useEffect, type ReactNode } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import { HeadContent, Outlet, ScriptOnce, Scripts, createRootRouteWithContext, useNavigate, useRouteContext } from '@tanstack/react-router'
import type { AppContainer } from '#/core/AppContainer'
import { AppearanceEffect, appearanceScript } from '#/core/AppearanceEffect'
import { DevErrorOverlay } from '#/core/DevErrorOverlay'
import { SiteHeader } from '#/core/navigation/SiteHeader'
import { NotificationBanner } from '#/features/notifications/NotificationBanner'
import { notificationPath } from '#/features/notifications/openNotificationRoute'
import { registerWebPush } from '#/features/notifications/registerWebPush'
import { AppIdentity } from '#/generated/app'
import appCss from '../styles.css?url'

export interface RouterContext {
  queryClient: QueryClient
  container: AppContainer
}

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: AppIdentity.name },
      ...(AppIdentity.description ? [{ name: 'description', content: AppIdentity.description }] : []),
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'icon', href: '/favicon.ico' },
      ...(AppIdentity.web.manifest ? [{ rel: 'manifest', href: '/manifest.webmanifest' }] : []),
    ],
  }),
  shellComponent: RootDocument,
  component: AppShell,
})

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang={AppIdentity.lang} suppressHydrationWarning>
      <head>
        {/* Applies the stored appearance before the first paint, so there's no flash of the wrong theme. */}
        <ScriptOnce children={appearanceScript} />
        <HeadContent />
      </head>
      <body className="bg-background text-on-background antialiased">
        {children}
        <Scripts />
      </body>
    </html>
  )
}

function AppShell() {
  const { container } = useRouteContext({ from: '__root__' })
  const navigate = useNavigate()
  useEffect(() => {
    void registerWebPush(container.notificationsRepository).catch((error: unknown) => console.error('FCM', error))
  }, [container])
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker) return
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; route?: string | null; routeParams?: Record<string, string> } | undefined
      if (data?.type !== 'geeknative-notification-open') return
      void navigate({ to: notificationPath(data.route ?? null) })
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [navigate])

  return (
    <>
      <DevErrorOverlay />
      <AppearanceEffect />
      <SiteHeader />
      <NotificationBanner />
      <main className="px-lg py-xl md:px-xl">
        <Outlet />
      </main>
    </>
  )
}
