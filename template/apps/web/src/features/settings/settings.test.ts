import { QueryClient } from '@tanstack/react-query'
import { describe, expect, test } from 'vitest'
import { AppIdentity } from '#/generated/app'
import { Appearance, appearanceId, appearanceIsDark, selectAppearance, settingsLoad } from '#/generated/logic/logic'
import { strings } from '#/generated/strings'
import { performSettingsAction, settingsStoredQuery } from '#/features/settings/settingsViewModel'
import { selectNotifications } from '#/features/settings/notificationPreference'
import { InMemoryNotificationsRepository } from '#/features/notifications/InMemoryNotificationsRepository'
import { LocalNotificationsRepository } from '#/features/notifications/LocalNotificationsRepository'
import { LocalStorageSettingsRepository } from './LocalStorageSettingsRepository'

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  }
}

describe('Settings', () => {
  test('AC-settings-1: appearance defaults to System', async () => {
    const repository = new LocalStorageSettingsRepository(memoryStorage())
    expect(await repository.getStored()).toBeNull()
    const loaded = settingsLoad(null)
    expect(loaded.appearance).toBe(Appearance.System)
    expect(settingsLoad('sepia').appearance).toBe(loaded.appearance)
  })

  test('AC-settings-2: choosing an appearance applies it to the whole app immediately', async () => {
    const queryClient = new QueryClient()
    const repository = new LocalStorageSettingsRepository(memoryStorage())
    const step = settingsLoad(null)
    await performSettingsAction(queryClient, repository, selectAppearance(Appearance.Dark))
    // The shared query follows the repository, so every screen updates from the same stored id.
    expect(queryClient.getQueryData(settingsStoredQuery(repository).queryKey)).toBe(appearanceId(Appearance.Dark))
    expect(await repository.getStored()).toBe(appearanceId(Appearance.Dark))
    expect(settingsLoad(await repository.getStored()).appearance).toBe(Appearance.Dark)
    expect(step.appearance).toBe(Appearance.System)
    expect(appearanceIsDark(Appearance.Dark, false)).toBe(true)
    expect(appearanceIsDark(Appearance.System, true)).toBe(true)
    expect(appearanceIsDark(Appearance.Light, true)).toBe(false)
  })

  test('AC-settings-3: the chosen appearance survives a restart', async () => {
    const storage = memoryStorage()
    await new LocalStorageSettingsRepository(storage).persistAppearance(appearanceId(Appearance.Light))
    const restored = await new LocalStorageSettingsRepository(storage).getStored()
    expect(restored).toBe('light')
    expect(settingsLoad(restored).appearance).toBe(Appearance.Light)
  })

  test('AC-settings-5: notifications default to off', async () => {
    const repository = new InMemoryNotificationsRepository()
    expect(await repository.isEnabled()).toBe(false)
  })

  test('AC-settings-6: turning notifications on is still on after a restart', async () => {
    const storage = memoryStorage()
    const queryClient = new QueryClient()
    const repository = new LocalNotificationsRepository(storage)
    await selectNotifications(queryClient, repository, true)
    expect(queryClient.getQueryData(['settings', 'notifications'])).toBe(true)
    expect(await new LocalNotificationsRepository(storage).isEnabled()).toBe(true)
  })

  test('AC-settings-4: shows the app version and build number', () => {
    const text = strings.settingsAboutVersion({ version: AppIdentity.version, build: AppIdentity.build })
    expect(text).toContain(AppIdentity.version)
    expect(text).toContain(String(AppIdentity.build))
  })
})
