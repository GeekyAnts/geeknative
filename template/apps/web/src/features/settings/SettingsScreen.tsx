import { AppCard } from '#/core/designsystem/AppCard'
import { Page } from '#/core/designsystem/Page'
import { AppIdentity } from '#/generated/app'
import { Appearance, appearanceId, appearanceOptions } from '#/generated/logic/logic'
import { strings } from '#/generated/strings'
import { useSettingsViewModel } from '#/features/settings/settingsViewModel'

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
  const viewModel = useSettingsViewModel()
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
        <h2 className="text-label text-on-surface-variant">{strings.settingsAboutTitle}</h2>
        <p data-testid="settings.version" className="mt-sm text-body">
          {strings.settingsAboutVersion({ version: AppIdentity.version, build: AppIdentity.build })}
        </p>
      </AppCard>
    </Page>
  )
}
