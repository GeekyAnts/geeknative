/** Path the starter opens for a notification route. Chat adds its own routes here. */
export function notificationPath(route: string | null): '/' | '/settings' {
  return route === 'settings' ? '/settings' : '/'
}

/** Opens the screen a notification row names. Chat adds its own routes here. */
export function openNotificationRoute(route: string | null, _routeParams: Record<string, string> = {}): void {
  if (typeof window === 'undefined') return
  window.location.assign(notificationPath(route))
}
