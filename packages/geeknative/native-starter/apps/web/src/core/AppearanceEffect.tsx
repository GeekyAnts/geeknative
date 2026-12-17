import { useQuery } from '@tanstack/react-query'
import { useRouteContext } from '@tanstack/react-router'
import { useEffect } from 'react'
import { useHydrated } from '#/generated/hydrated'
import { appearanceFromId, appearanceIsDark, settingsStoredQuery } from '#/features/settings/settingsViewModel'
import { APPEARANCE_STORAGE_KEY } from '#/features/settings/LocalStorageSettingsRepository'

/**
 * Runs in <head> before the first paint. Dark is dark, light is light, and anything else follows the system.
 */
export const appearanceScript = `(() => {
  try {
    const stored = localStorage.getItem(${JSON.stringify(APPEARANCE_STORAGE_KEY)})
    const dark = stored === 'dark' || (stored !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
    document.documentElement.classList.toggle('dark', dark)
  } catch {}
})()`

/** Keeps the "dark" class on <html> in step with the chosen appearance and the system setting. */
export function AppearanceEffect() {
  const { container } = useRouteContext({ from: '__root__' })
  const { data, isSuccess } = useQuery(settingsStoredQuery(container.settingsRepository))
  const hydrated = useHydrated()
  const appearance = appearanceFromId(hydrated && isSuccess ? data : null)

  useEffect(() => {
    // Leave the head script's class in place until the stored id is actually loaded.
    if (!hydrated || !isSuccess) return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => document.documentElement.classList.toggle('dark', appearanceIsDark(appearance, media.matches))
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [appearance, hydrated, isSuccess])

  return null
}
