import { useEffect, type ReactNode } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import { HeadContent, Outlet, ScriptOnce, Scripts, createRootRouteWithContext, useRouteContext } from '@tanstack/react-router'
import type { AppContainer } from '#/core/AppContainer'
import { AppearanceEffect, appearanceScript } from '#/core/AppearanceEffect'
import { DevErrorOverlay } from '#/core/DevErrorOverlay'
import { SiteHeader } from '#/core/navigation/SiteHeader'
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
  useEffect(() => {
    void registerWebPush(container.notificationsRepository).catch((error: unknown) => console.error('FCM', error))
  }, [container])

  return (
    <>
      <DevErrorOverlay />
      <AppearanceEffect />
      <SiteHeader />
      <main className="px-lg py-xl md:px-xl">
        <Outlet />
      </main>
    </>
  )
}
