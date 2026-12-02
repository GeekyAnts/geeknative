import { AppCard } from '#/core/designsystem/AppCard'
import { Page } from '#/core/designsystem/Page'
import { syncInstall } from '#/features/notifications/installs'
import { strings } from '#/generated/strings'
import { useSettingsViewModel } from './useSettingsViewModel'

export function SettingsScreen() {
  const viewModel = useSettingsViewModel()

  return (
    <Page>
      <h1 className="text-display">{strings.settingsTitle}</h1>

      <AppCard>
        <fieldset data-testid="settings.appearance">
          <legend className="text-label text-on-surface-variant">{strings.settingsAppearanceTitle}</legend>
          <div className="mt-md flex flex-col gap-xs">
            {viewModel.appearanceOptions.map((option) => (
              <label
                key={option.id}
                className="flex min-h-touch-target cursor-pointer items-center gap-md rounded-md px-md hover:bg-surface-variant"
              >
                <input
                  type="radio"
                  name="appearance"
                  value={option.id}
                  checked={viewModel.appearance === option.appearance}
                  onChange={() => void viewModel.selectAppearance(option.appearance)}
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
            checked={viewModel.notificationsEnabled}
            onChange={(event) => {
              const enabled = event.target.checked
              if (!enabled || typeof Notification === 'undefined') {
                void viewModel.selectNotifications(enabled).then(() => syncInstall(enabled))
                return
              }
              if (Notification.permission === 'denied') return
              const apply = (permission: NotificationPermission) => {
                const allowed = permission === 'granted'
                void viewModel.selectNotifications(allowed).then(() => syncInstall(allowed))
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
          {viewModel.versionText}
        </p>
      </AppCard>
    </Page>
  )
}
