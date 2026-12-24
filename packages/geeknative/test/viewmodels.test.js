import assert from 'node:assert/strict'
import { test } from 'node:test'
import { storesFromAbi, viewModelOutputs } from '../src/codegen/viewmodels.js'
import { outputOf } from './helpers.js'

const string = { kind: 'string' }
const appearance = { kind: 'enum', name: 'Appearance' }
const optionalString = { kind: 'option', inner: string }

const settingsAbi = {
  functions: [
    { name: 'settings_load', args: [{ name: 'stored', ty: optionalString }], ret: { kind: 'record', name: 'SettingsState' } },
    { name: 'select_appearance', args: [{ name: 'appearance', ty: appearance }], ret: { kind: 'enum', name: 'SettingsAction' } },
  ],
  structs: [
    { name: 'SettingsState', fields: [{ name: 'appearance', ty: appearance }] },
    {
      name: 'SettingsStep',
      fields: [
        { name: 'state', ty: { kind: 'record', name: 'SettingsState' } },
        { name: 'effects', ty: { kind: 'vec', inner: { kind: 'enum', name: 'SettingsEffect' } } },
      ],
    },
  ],
  enums: [
    { name: 'Appearance', variants: [{ name: 'System', fields: [] }, { name: 'Light', fields: [] }, { name: 'Dark', fields: [] }], error: false },
    { name: 'SettingsAction', variants: [{ name: 'SelectAppearance', fields: [{ name: 'appearance', ty: appearance }] }], error: false },
    { name: 'SettingsEffect', variants: [{ name: 'PersistAppearance', fields: [{ name: 'id', ty: string }] }], error: false },
  ],
  objects: [
    {
      name: 'SettingsStore',
      methods: [
        { name: 'new', kind: 'constructor', args: [{ name: 'stored', ty: optionalString }], ret: null },
        { name: 'state', kind: 'ref', args: [], ret: { kind: 'record', name: 'SettingsState' } },
        {
          name: 'dispatch',
          kind: 'mut',
          args: [{ name: 'action', ty: { kind: 'enum', name: 'SettingsAction' } }],
          ret: { kind: 'record', name: 'SettingsStep' },
        },
      ],
    },
  ],
}

test('a store becomes a view model and repository interface on each platform', () => {
  const outputs = viewModelOutputs(settingsAbi)
  const swift = outputOf(outputs, 'SettingsViewModel.swift')
  assert.match(swift, /protocol SettingsRepository: AnyObject/)
  assert.match(swift, /var stored: String\? \{ get \}/)
  assert.match(swift, /func persistAppearance\(id: String\)/)
  assert.match(swift, /SettingsStore\(stored: repository\.stored\)/)
  assert.match(swift, /App\.selectAppearance\(appearance: appearance\)/)
  assert.match(swift, /private\(set\) var appearance: Appearance/)
  assert.match(swift, /if appearance != next\.appearance \{ appearance = next\.appearance \}/)
  assert.match(swift, /let step = store\.dispatch\(action: App\.selectAppearance\(appearance: appearance\)\)/)
  assert.match(swift, /apply\(step\.state\)/)
  assert.match(swift, /let effects = step\.effects/)
  assert.doesNotMatch(swift, /apply\(store\.state\(\)\)/)
  assert.doesNotMatch(swift, /var appearance: Appearance \{ snapshot\.appearance \}/)
  assert.match(swift, /repository\.persistAppearance\(id: id\)/)

  assert.ok(outputs.some((output) => output.path === 'apps/ios/App/Features/Settings/SettingsViewModel.swift'))
  assert.ok(outputs.some((output) => output.path === 'apps/web/src/features/settings/settingsViewModel.ts'))

  const kotlin = outputOf(outputs, 'SettingsViewModel.kt')
  assert.match(kotlin, /package app\.features\.settings/)
  assert.ok(outputs.some((output) => output.path.endsWith('features/settings/SettingsViewModel.kt')))
  assert.match(kotlin, /val stored: Flow<String\?>/)
  assert.match(kotlin, /suspend fun persistAppearance\(id: String\)/)
  assert.match(kotlin, /repository\.stored\.first\(\)/)
  assert.match(kotlin, /app\.generated\.selectAppearance\(appearance\)/)
  assert.match(kotlin, /is SettingsEffect\.PersistAppearance -> repository\.persistAppearance\(effect\.id\)/)
  assert.doesNotMatch(kotlin, /SettingsEffect\.PERSIST_APPEARANCE/)
  assert.match(kotlin, /val uiState: StateFlow<SettingsUiState>/)
  assert.match(kotlin, /val appearance: StateFlow<Appearance>/)
  assert.match(kotlin, /if \(appearanceState\.value != next\.appearance\) appearanceState\.value = next\.appearance/)
  assert.match(kotlin, /val step = current\.dispatch\(app\.generated\.selectAppearance\(appearance\)\)/)
  assert.match(kotlin, /publish\(step\.state\)/)
  assert.match(kotlin, /val effects = step\.effects/)
  assert.doesNotMatch(kotlin, /publish\(current\.state\(\)\)/)

  const web = outputOf(outputs, 'settingsViewModel.ts')
  assert.match(web, /export function SettingsViewModelProvider/)
  assert.match(web, /createElement\(SettingsViewModelContext\.Provider/)
  assert.doesNotMatch(web, /<SettingsViewModelContext\.Provider/)
  assert.match(web, /export function useSettingsState/)
  assert.match(web, /export function useSettingsActions/)
  assert.doesNotMatch(web, /useSettingsViewModel/)
  assert.match(web, /getStored\(\): Promise<string \| null>/)
  assert.match(web, /persistAppearance\(id: string\): Promise<void>/)
  assert.match(web, /container\.settingsRepository/)
  assert.match(web, /case 'PersistAppearance'/)
  assert.match(web, /export const settingsStoredQuery/)
  assert.match(web, /const step = store\.dispatch\(action\)/)
  assert.match(web, /snapshot = step\.state/)
  assert.match(web, /step\.free\(\)/)
  assert.doesNotMatch(web, /const effects = store\.dispatch\(action\)\n      snapshot = store\.state\(\)/)
  assert.ok(outputs.some((output) => output.path.endsWith('generated/hydrated.ts')))
  assert.match(web, /#\/generated\/hydrated/)
})

test('a store whose dispatch returns only effects fails gen', () => {
  const broken = structuredClone(settingsAbi)
  broken.objects[0].methods = broken.objects[0].methods.map((method) =>
    method.name === 'dispatch' ? { ...method, ret: { kind: 'vec', inner: { kind: 'enum', name: 'SettingsEffect' } } } : method,
  )
  assert.throws(() => storesFromAbi(broken), /SettingsStore: dispatch takes one action enum and returns SettingsStep/)
})

test('a store that is missing dispatch fails gen', () => {
  const broken = structuredClone(settingsAbi)
  broken.objects[0].methods = broken.objects[0].methods.filter((method) => method.name !== 'dispatch')
  assert.throws(() => storesFromAbi(broken), /SettingsStore: a view model store exports new, state, and dispatch/)
})

test('a data-carrying action without a factory fails gen', () => {
  const broken = structuredClone(settingsAbi)
  broken.functions = broken.functions.filter((fn) => fn.name !== 'select_appearance')
  assert.throws(() => storesFromAbi(broken), /select_appearance/)
})
