import { queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useRouteContext } from '@tanstack/react-router'
import { useSyncExternalStore } from 'react'
import { AppIdentity } from '#/generated/app'
import {
  Appearance,
  appearanceId,
  appearanceOptions,
  selectAppearance as selectAppearanceAction,
  settingsLoad,
  settingsReduce,
  type SettingsEffect,
} from '#/generated/logic/logic'
import { strings } from '#/generated/strings'
import type { NotificationsRepository } from '#/features/notifications/NotificationsRepository'
import type { SettingsRepository } from './SettingsRepository'

export const appearanceQuery = (repository: SettingsRepository) =>
  queryOptions({
    queryKey: ['settings', 'appearance'] as const,
    queryFn: () => repository.getStoredAppearance(),
    staleTime: Infinity,
  })

/** Contract copy for an appearance id. The choice itself comes from Rust. */
export function appearanceLabel(appearance: Appearance) {
  switch (appearance) {
    case Appearance.System:
      return strings.settingsAppearanceSystem
    case Appearance.Light:
      return strings.settingsAppearanceLight
    case Appearance.Dark:
      return strings.settingsAppearanceDark
    default:
      return strings.settingsAppearanceSystem
  }
}

/** Performs Settings effects. The next state is whatever `settingsReduce` returned. */
async function performEffects(queryClient: QueryClient, repository: SettingsRepository, effects: SettingsEffect[]) {
  for (const effect of effects) {
    if (effect.tag !== 'PersistAppearance' || effect.id == null) {
      throw new Error(`Unhandled settings effect: ${effect.tag}`)
    }
    queryClient.setQueryData(appearanceQuery(repository).queryKey, effect.id)
    await repository.setStoredAppearance(effect.id)
  }
}

/** Applies the appearance everywhere at once (through the shared query), then saves it. */
export async function selectAppearance(queryClient: QueryClient, repository: SettingsRepository, appearance: Appearance) {
  const stored = queryClient.getQueryData(appearanceQuery(repository).queryKey) ?? null
  const step = settingsReduce(settingsLoad(stored), selectAppearanceAction(appearance))
  await performEffects(queryClient, repository, step.effects)
}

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

export const versionText = () =>
  strings.settingsAboutVersion({ version: AppIdentity.version, build: AppIdentity.build })

/** The stored appearance id. Used by the Settings screen and by AppearanceEffect. */
export function useStoredAppearance() {
  const { container } = useRouteContext({ from: '__root__' })
  return useQuery(appearanceQuery(container.settingsRepository))
}

const subscribeToNothing = () => () => {}

/** False while the page is rendering on the server and hydrating, true afterwards. */
export function useHydrated() {
  return useSyncExternalStore(subscribeToNothing, () => true, () => false)
}

/** State and actions for the Settings screen. */
export function useSettingsViewModel() {
  const { container } = useRouteContext({ from: '__root__' })
  const queryClient = useQueryClient()
  const { data } = useStoredAppearance()
  const notifications = useQuery(notificationsQuery(container.notificationsRepository))
  // The server has no localStorage, so it renders settingsLoad(null) and notifications off. Hydrating
  // with the stored value instead would leave the server's controls in the page, so wait until hydration is done.
  const hydrated = useHydrated()
  const stored = hydrated ? (data ?? null) : null
  const appearance = settingsLoad(stored).appearance
  const notificationsEnabled = hydrated ? (notifications.data ?? false) : false

  return {
    appearance,
    appearanceOptions: appearanceOptions().map((choice) => ({
      appearance: choice,
      id: appearanceId(choice),
      label: appearanceLabel(choice),
    })),
    selectAppearance: (next: Appearance) => selectAppearance(queryClient, container.settingsRepository, next),
    notificationsEnabled,
    selectNotifications: (enabled: boolean) =>
      selectNotifications(queryClient, container.notificationsRepository, enabled),
    versionText: versionText(),
  }
}
