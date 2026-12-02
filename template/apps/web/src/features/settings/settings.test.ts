import { QueryClient } from '@tanstack/react-query'
import { describe, expect, test } from 'vitest'
import { AppIdentity } from '#/generated/app'
import { Appearance, appearanceId, appearanceIsDark, settingsLoad } from '#/generated/logic/logic'
import { InMemoryNotificationsRepository } from '#/features/notifications/InMemoryNotificationsRepository'
import { LocalNotificationsRepository } from '#/features/notifications/LocalNotificationsRepository'
import { LocalStorageSettingsRepository } from './LocalStorageSettingsRepository'
import { appearanceQuery, selectAppearance, selectNotifications, versionText } from './useSettingsViewModel'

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
    expect(await repository.getStoredAppearance()).toBeNull()
    const loaded = settingsLoad(null)
    expect(loaded.appearance).toBe(Appearance.System)
    expect(settingsLoad('sepia').appearance).toBe(loaded.appearance)
  })

  test('AC-settings-2: choosing an appearance applies it to the whole app immediately', async () => {
    const queryClient = new QueryClient()
    const repository = new LocalStorageSettingsRepository(memoryStorage())
    const step = settingsLoad(null)
    const saving = selectAppearance(queryClient, repository, Appearance.Dark)
    // The shared query changes before saving finishes, so every screen updates at once.
    expect(queryClient.getQueryData(appearanceQuery(repository).queryKey)).toBe(appearanceId(Appearance.Dark))
    await saving
    expect(await repository.getStoredAppearance()).toBe(appearanceId(Appearance.Dark))
    expect(settingsLoad(await repository.getStoredAppearance()).appearance).toBe(Appearance.Dark)
    expect(step.appearance).toBe(Appearance.System)
    expect(appearanceIsDark(Appearance.Dark, false)).toBe(true)
    expect(appearanceIsDark(Appearance.System, true)).toBe(true)
    expect(appearanceIsDark(Appearance.Light, true)).toBe(false)
  })

  test('AC-settings-3: the chosen appearance survives a restart', async () => {
    const storage = memoryStorage()
    await new LocalStorageSettingsRepository(storage).setStoredAppearance(appearanceId(Appearance.Light))
    const restored = await new LocalStorageSettingsRepository(storage).getStoredAppearance()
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
    expect(versionText()).toContain(AppIdentity.version)
    expect(versionText()).toContain(String(AppIdentity.build))
  })
})
