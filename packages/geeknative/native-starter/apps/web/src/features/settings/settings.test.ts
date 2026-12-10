import { QueryClient } from '@tanstack/react-query'
import { describe, expect, test } from 'vitest'
import { AppIdentity } from '#/generated/app'
import { strings } from '#/generated/strings'
import { Appearance, appearanceFromId, appearanceId, appearanceIsDark, performSettingsAction, settingsStoredQuery } from '#/features/settings/settingsViewModel'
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
    expect(appearanceFromId(null)).toBe(Appearance.System)
    expect(appearanceFromId('sepia')).toBe(Appearance.System)
  })

  test('AC-settings-2: choosing an appearance applies it to the whole app immediately', async () => {
    const queryClient = new QueryClient()
    const repository = new LocalStorageSettingsRepository(memoryStorage())
    await performSettingsAction(queryClient, repository, Appearance.Dark)
    // The shared query follows the repository, so every screen updates from the same stored id.
    expect(queryClient.getQueryData(settingsStoredQuery(repository).queryKey)).toBe(appearanceId(Appearance.Dark))
    expect(await repository.getStored()).toBe(appearanceId(Appearance.Dark))
    expect(appearanceFromId(await repository.getStored())).toBe(Appearance.Dark)
    expect(appearanceIsDark(Appearance.Dark, false)).toBe(true)
    expect(appearanceIsDark(Appearance.System, true)).toBe(true)
    expect(appearanceIsDark(Appearance.Light, true)).toBe(false)
  })

  test('AC-settings-3: the chosen appearance survives a restart', async () => {
    const storage = memoryStorage()
    await new LocalStorageSettingsRepository(storage).persistAppearance(appearanceId(Appearance.Light))
    const restored = await new LocalStorageSettingsRepository(storage).getStored()
    expect(restored).toBe('light')
    expect(appearanceFromId(restored)).toBe(Appearance.Light)
  })

  test('AC-settings-4: shows the app version and build number', () => {
    const text = strings.settingsAboutVersion({ version: AppIdentity.version, build: AppIdentity.build })
    expect(text).toContain(AppIdentity.version)
    expect(text).toContain(String(AppIdentity.build))
  })
})
