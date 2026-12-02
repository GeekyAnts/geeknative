import type { SettingsRepository } from './SettingsRepository'

/** Keeps settings in memory only. For tests and previews: nothing survives a restart. */
export class InMemorySettingsRepository implements SettingsRepository {
  private storedAppearance: string | null

  constructor(storedAppearance: string | null = null) {
    this.storedAppearance = storedAppearance
  }

  async getStoredAppearance(): Promise<string | null> {
    return this.storedAppearance
  }

  async setStoredAppearance(id: string): Promise<void> {
    this.storedAppearance = id
  }
}
