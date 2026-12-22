import { AppCard } from '#/core/designsystem/AppCard'
import { Page } from '#/core/designsystem/Page'
import { syncInstall } from '#/features/notifications/installs'
import { useNotificationPreference } from '#/features/settings/notificationPreference'
import { AppIdentity } from '#/generated/app'
import { Appearance, appearanceId, appearanceOptions } from '#/generated/logic/logic'
import { strings } from '#/generated/strings'
import { SettingsViewModelProvider, useSettingsActions, useSettingsState } from '#/features/settings/settingsViewModel'

/** Contract copy for an appearance id. The choice itself comes from Rust. */
function appearanceLabel(appearance: Appearance) {
  switch (appearance) {
    case Appearance.System:
      return strings.settingsAppearanceSystem
    case Appearance.Light:
      return strings.settingsAppearanceLight
    case Appearance.Dark:
      return strings.settingsAppearanceDark
    default:
      return strings.settingsAppearanceSystem
  }
}

export function SettingsScreen() {
  return (
    <SettingsViewModelProvider>
      <SettingsPage />
    </SettingsViewModelProvider>
  )
}

function SettingsPage() {
  const appearance = useSettingsState((state) => state.appearance)
  const { selectAppearance } = useSettingsActions()
  const notifications = useNotificationPreference()
  const options = appearanceOptions().map((choice) => ({
    appearance: choice,
    id: appearanceId(choice),
    label: appearanceLabel(choice),
  }))

  return (
    <Page>
      <h1 className="text-display">{strings.settingsTitle}</h1>

      <AppCard>
        <fieldset data-testid="settings.appearance">
          <legend className="text-label text-on-surface-variant">{strings.settingsAppearanceTitle}</legend>
          <div className="mt-md flex flex-col gap-xs">
            {options.map((option) => (
              <label
                key={option.id}
                className="flex min-h-touch-target cursor-pointer items-center gap-md rounded-md px-md hover:bg-surface-variant"
              >
                <input
                  type="radio"
                  name="appearance"
                  value={option.id}
                  checked={appearance === option.appearance}
                  onChange={() => void selectAppearance(option.appearance)}
                  className="size-4 accent-primary"
                />
                <span className="text-body">{option.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </AppCard>

      <AppCard>
        <div className="flex min-h-touch-target items-center justify-between gap-md">
          <div>
            <h2 className="text-label text-on-surface-variant">{strings.settingsNotificationsTitle}</h2>
            <p className="mt-xs text-body">{strings.settingsNotificationsBody}</p>
          </div>
          <input
            type="checkbox"
            role="switch"
            data-testid="settings.notifications"
            aria-label={strings.settingsNotificationsTitle}
            checked={notifications.enabled}
            onChange={(event) => {
              const enabled = event.target.checked
              if (!enabled || typeof Notification === 'undefined') {
                void notifications.select(enabled).then(() => syncInstall(enabled))
                return
              }
              if (Notification.permission === 'denied') return
              const apply = (permission: NotificationPermission) => {
                const allowed = permission === 'granted'
                void notifications.select(allowed).then(() => syncInstall(allowed))
              }
              if (Notification.permission === 'granted') apply('granted')
              else void Notification.requestPermission().then(apply)
            }}
            className="size-4 accent-primary"
          />
        </div>
      </AppCard>

      <AppCard>
        <h2 className="text-label text-on-surface-variant">{strings.settingsAboutTitle}</h2>
        <p data-testid="settings.version" className="mt-sm text-body">
          {strings.settingsAboutVersion({ version: AppIdentity.version, build: AppIdentity.build })}
        </p>
      </AppCard>
    </Page>
  )
}
