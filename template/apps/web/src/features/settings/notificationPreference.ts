import { queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useRouteContext } from '@tanstack/react-router'
import type { NotificationsRepository } from '#/features/notifications/NotificationsRepository'
import { useHydrated } from '#/generated/viewmodels/hydrated'

export const notificationsQuery = (repository: NotificationsRepository) =>
  queryOptions({
    queryKey: ['settings', 'notifications'] as const,
    queryFn: () => repository.isEnabled(),
    staleTime: Infinity,
  })

/** Applies the preference everywhere at once (through the shared query), then saves it. */
export async function selectNotifications(
  queryClient: QueryClient,
  repository: NotificationsRepository,
  enabled: boolean,
) {
  queryClient.setQueryData(notificationsQuery(repository).queryKey, enabled)
  await repository.setEnabled(enabled)
}

/** The device preference, kept off until hydration so the server and the page agree. */
export function useNotificationPreference() {
  const { container } = useRouteContext({ from: '__root__' })
  const queryClient = useQueryClient()
  const notifications = useQuery(notificationsQuery(container.notificationsRepository))
  const hydrated = useHydrated()
  const enabled = hydrated ? (notifications.data ?? false) : false
  return {
    enabled,
    select: (next: boolean) => selectNotifications(queryClient, container.notificationsRepository, next),
  }
}
