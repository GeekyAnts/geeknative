import type { SettingsRepository } from '#/features/settings/settingsViewModel'

/** Storage key for the appearance id, shared with the iOS and Android apps. */
export const APPEARANCE_STORAGE_KEY = 'settings.appearance'

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>

/** Keeps settings in the browser's localStorage. Without storage (during server rendering) it returns null. */
export class LocalStorageSettingsRepository implements SettingsRepository {
  private readonly storage: KeyValueStorage | undefined

  constructor(storage: KeyValueStorage | undefined) {
    this.storage = storage
  }

  async getStored(): Promise<string | null> {
    return this.storage?.getItem(APPEARANCE_STORAGE_KEY) ?? null
  }

  async persistAppearance(id: string): Promise<void> {
    this.storage?.setItem(APPEARANCE_STORAGE_KEY, id)
  }
}
