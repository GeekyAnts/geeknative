import type { SettingsRepository } from '#/features/settings/settingsViewModel'

/** Keeps settings in memory only. For tests and previews: nothing survives a restart. */
export class InMemorySettingsRepository implements SettingsRepository {
  private stored: string | null

  constructor(stored: string | null = null) {
    this.stored = stored
  }

  async getStored(): Promise<string | null> {
    return this.stored
  }

  async persistAppearance(id: string): Promise<void> {
    this.stored = id
  }
}
