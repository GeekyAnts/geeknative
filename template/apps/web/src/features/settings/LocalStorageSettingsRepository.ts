import { APPEARANCE_STORAGE_KEY } from './SettingsRepository'
import type { SettingsRepository } from './SettingsRepository'

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>

/** Keeps settings in the browser's localStorage. Without storage (during server rendering) it returns null. */
export class LocalStorageSettingsRepository implements SettingsRepository {
  private readonly storage: KeyValueStorage | undefined

  constructor(storage: KeyValueStorage | undefined) {
    this.storage = storage
  }

  async getStoredAppearance(): Promise<string | null> {
    return this.storage?.getItem(APPEARANCE_STORAGE_KEY) ?? null
  }

  async setStoredAppearance(id: string): Promise<void> {
    this.storage?.setItem(APPEARANCE_STORAGE_KEY, id)
  }
}
