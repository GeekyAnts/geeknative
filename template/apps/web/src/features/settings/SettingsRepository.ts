/** Storage key for the appearance id, shared with the iOS and Android apps. */
export const APPEARANCE_STORAGE_KEY = 'settings.appearance'

/** Stores the raw appearance id. Interpreting it is `settingsLoad`'s job. */
export interface SettingsRepository {
  getStoredAppearance(): Promise<string | null>
  setStoredAppearance(id: string): Promise<void>
}
