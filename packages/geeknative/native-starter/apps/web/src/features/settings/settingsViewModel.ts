import { queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useRouteContext } from '@tanstack/react-router'
import { useHydrated } from '#/generated/hydrated'

/** The appearance choice. Stored ids are `system`, `light`, and `dark`. */
export const Appearance = {
  System: 'system',
  Light: 'light',
  Dark: 'dark',
} as const

export type Appearance = (typeof Appearance)[keyof typeof Appearance]

/** A missing or unknown stored id is System. */
export function appearanceFromId(stored: string | null | undefined): Appearance {
  if (stored === Appearance.Light || stored === Appearance.Dark || stored === Appearance.System) return stored
  return Appearance.System
}

export function appearanceId(appearance: Appearance): string {
  return appearance
}

export function appearanceOptions(): Appearance[] {
  return [Appearance.System, Appearance.Light, Appearance.Dark]
}

export function appearanceIsDark(appearance: Appearance, systemIsDark: boolean): boolean {
  if (appearance === Appearance.Dark) return true
  if (appearance === Appearance.Light) return false
  return systemIsDark
}

/** Stores the raw appearance id. Implementations stay in the app. */
export interface SettingsRepository {
  getStored(): Promise<string | null>
  persistAppearance(id: string): Promise<void>
}

export const settingsStoredQuery = (repository: SettingsRepository) =>
  queryOptions({
    queryKey: ['settings', 'stored'] as const,
    queryFn: () => repository.getStored(),
    staleTime: Infinity,
  })

/** Runs one choice outside the screen, for tests and for a hook that has no store yet. */
export async function performSettingsAction(queryClient: QueryClient, repository: SettingsRepository, appearance: Appearance) {
  await repository.persistAppearance(appearanceId(appearance))
  queryClient.setQueryData(settingsStoredQuery(repository).queryKey, await repository.getStored())
}

/** State and actions for the Settings screen. */
export function useSettingsViewModel() {
  const { container } = useRouteContext({ from: '__root__' })
  const repository = container.settingsRepository
  const queryClient = useQueryClient()
  const storedQuery = useQuery(settingsStoredQuery(repository))
  const hydrated = useHydrated()
  // The server has no storage. The stored id is read only after hydration.
  const ready = hydrated && storedQuery.isSuccess
  const appearance = ready ? appearanceFromId(storedQuery.data) : Appearance.System

  return {
    appearance,
    selectAppearance: (next: Appearance) => performSettingsAction(queryClient, repository, next),
  }
}
