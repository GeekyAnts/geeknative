// Contract mistakes must fail with a message an agent can act on.
import assert from 'node:assert/strict'
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { generate } from '../src/codegen/index.js'
import { CliError } from '../src/lib/log.js'
import { editJson, tempProject } from './helpers.js'

/** @typedef {(contracts: string) => void} Mutation */

/** @type {[string, Mutation, RegExp][]} */
const cases = [
  [
    'a malformed hex color',
    (c) => editJson(path.join(c, 'tokens.json'), (t) => (t.color.primary.light = '#4F46E')),
    /color\.primary\.light must be a hex color/,
  ],
  [
    'a missing required color',
    (c) => editJson(path.join(c, 'tokens.json'), (t) => delete t.color.outline),
    /missing required colors: outline/,
  ],
  [
    'a color named with a reserved word',
    (c) => editJson(path.join(c, 'tokens.json'), (t) => (t.color.default = { light: '#000000' })),
    /reserved word/,
  ],
  [
    'an unknown Dynamic Type style',
    (c) => editJson(path.join(c, 'tokens.json'), (t) => (t.typography.title.ios = 'huge')),
    /"ios" must be a Dynamic Type style/,
  ],
  [
    'an unknown Material type style',
    (c) => editJson(path.join(c, 'tokens.json'), (t) => (t.typography.title.android = 'titleHuge')),
    /"android", when given, must be a Material 3 type style/,
  ],
  [
    'a font file that is missing',
    (c) => editJson(path.join(c, 'tokens.json'), (t) => (t.font.files['400'] = 'Inter-Thin.ttf')),
    /contracts\/fonts\/Inter-Thin\.ttf is missing \(font\.files\["400"\]\)/,
  ],
  [
    'a font file listed under the wrong weight',
    (c) => editJson(path.join(c, 'tokens.json'), (t) => (t.font.files['500'] = 'Inter-Regular.ttf')),
    /Inter-Regular\.ttf has weight 400, but font\.files lists it under "500"/,
  ],
  [
    'a font family that does not match its files',
    (c) => editJson(path.join(c, 'tokens.json'), (t) => (t.font.family = 'Roboto')),
    /Inter-Regular\.ttf is "Inter", but font\.family is "Roboto"/,
  ],
  [
    'a type weight with no font file',
    (c) => editJson(path.join(c, 'tokens.json'), (t) => delete t.font.files['600']),
    /no file for weight 600, which typography uses/,
  ],
  [
    'font files with the system family',
    (c) => editJson(path.join(c, 'tokens.json'), (t) => (t.font = { family: 'system', files: { 400: 'Inter-Regular.ttf' } })),
    /font\.files only applies to a shared family/,
  ],
  [
    'a type size that disagrees with its Dynamic Type style under the system font',
    (c) => editJson(path.join(c, 'tokens.json'), (t) => (t.font = { family: 'system' })),
    /typography\.body has size 16, but its iOS style "body" is 17pt/,
  ],
  [
    'a badly formed string key',
    (c) => editJson(path.join(c, 'strings', 'en.json'), (s) => (s['Home.Title'] = 'x')),
    /keys are dot-separated camelCase words/,
  ],
  [
    'an app.name string',
    (c) => editJson(path.join(c, 'strings', 'en.json'), (s) => (s['app.name'] = 'x')),
    /comes from contracts\/app\.json/,
  ],
  [
    'two keys that collide in code',
    (c) => editJson(path.join(c, 'strings', 'en.json'), (s) => Object.assign(s, { 'a.bC': 'x', 'aB.c': 'y' })),
    /collides with/,
  ],
  [
    'a translation with different placeholders',
    (c) => writeFileSync(path.join(c, 'strings', 'fr.json'), JSON.stringify({ 'settings.about.version': 'Version {v}' })),
    /must use the same placeholders and plural shape/,
  ],
  [
    'a translation with a key the default locale lacks',
    (c) => writeFileSync(path.join(c, 'strings', 'fr.json'), JSON.stringify({ 'only.inFrench': 'x' })),
    /keys missing from en\.json: only\.inFrench/,
  ],
  [
    'a plural without an "other" form',
    (c) => editJson(path.join(c, 'strings', 'en.json'), (s) => (s['notes.count'] = { one: '{count} note' })),
    /plural strings need an "other" form/,
  ],
  [
    'a plural with a placeholder other than count',
    (c) => editJson(path.join(c, 'strings', 'en.json'), (s) => (s['notes.count'] = { other: '{n} notes' })),
    /can only use the \{count\} placeholder/,
  ],
  [
    'a missing default-locale strings file',
    (c) => renameSync(path.join(c, 'strings', 'en.json'), path.join(c, 'strings', 'de.json')),
    /strings\/en\.json is missing/,
  ],
  [
    'an icon that is not in the Lucide catalog',
    (c) => editJson(path.join(c, 'icons.json'), (i) => (i.star = 'sparkly-star')),
    /"sparkly-star" is not a Lucide icon/,
  ],
  [
    'an icon family geeknative does not ship',
    (c) => editJson(path.join(c, 'icons.json'), (i) => (i.$family = 'material')),
    /"\$family" must be "lucide"/,
  ],
  [
    'an icon with both a catalog name and an SVG file',
    (c) => editJson(path.join(c, 'icons.json'), (i) => (i.star = { icon: 'star', svg: 'star.svg' })),
    /"star" must be a lucide icon name/,
  ],
  [
    'an icon whose SVG file is missing',
    (c) => editJson(path.join(c, 'icons.json'), (i) => (i.logo = { svg: 'logo.svg' })),
    /contracts\/icons\/logo\.svg is missing/,
  ],
  [
    'an icon SVG with features icons can\'t use',
    (c) => {
      mkdirSync(path.join(c, 'icons'))
      writeFileSync(path.join(c, 'icons', 'logo.svg'), '<svg viewBox="0 0 24 24"><defs/><path d="M0 0h1"/></svg>')
      editJson(path.join(c, 'icons.json'), (i) => (i.logo = { svg: 'logo.svg' }))
    },
    /contracts\/icons\/logo\.svg uses <defs>/,
  ],
  [
    'an app ID that is not reverse-DNS',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.id = 'myapp')),
    /reverse-DNS identifier/,
  ],
  [
    'a malformed version',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.version = 'v1')),
    /"version" must look like "1\.0\.0"/,
  ],
  [
    'a build number below 1',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.build = 0)),
    /"build" must be a whole number/,
  ],
  [
    'an invalid consistency level',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.consistency = 'flexible')),
    /"consistency", when given, must be "strict" or "adapted"/,
  ],
  [
    'an unknown app.json key',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.slug = 'notes')),
    /has an unknown key "slug"/,
  ],
  [
    'a URL scheme with a space',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.scheme = 'my app')),
    /"scheme" must be a URL scheme/,
  ],
  [
    'an unknown orientation',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.orientation = 'sensor')),
    /"orientation" must be "default" or "portrait" or "landscape"/,
  ],
  [
    'an iOS bundle ID that is not reverse-DNS',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.ios = { bundleIdentifier: 'notes' })),
    /"ios"\."bundleIdentifier" must be a reverse-DNS identifier/,
  ],
  [
    'an iOS build number below 1',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.ios = { buildNumber: 0 })),
    /"ios"\."buildNumber" must be a whole number/,
  ],
  [
    'an Android minSdkVersion below 24',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.android = { minSdkVersion: 23 })),
    /"android"\."minSdkVersion" must be a whole number of 24 or more/,
  ],
  [
    'an Android targetSdkVersion below minSdkVersion',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.android = { minSdkVersion: 28, targetSdkVersion: 26 })),
    /"targetSdkVersion" must be 28 or more/,
  ],
  [
    'a permission listed as both granted and blocked',
    (c) =>
      editJson(path.join(c, 'app.json'), (a) => {
        a.android = {
          permissions: ['android.permission.CAMERA'],
          blockedPermissions: ['android.permission.CAMERA'],
        }
      }),
    /lists "android\.permission\.CAMERA" in both/,
  ],
  [
    'an icon path that leaves assets/',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.icon = { image: '../icon.png' })),
    /"icon"\."image" must be a PNG path under assets\//,
  ],
  [
    'an icon that is not a PNG',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.icon = { image: 'icon.jpg' })),
    /"icon"\."image" must be a PNG path under assets\//,
  ],
  [
    'an adaptive icon with only a foreground',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.icon = { android: { foregroundImage: 'android/foreground.png' } })),
    /needs both "foregroundImage" and "backgroundImage"/,
  ],
  [
    'a web language that is not a locale',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.web = { lang: 'english' })),
    /"web"\."lang" must be a language code/,
  ],
  [
    'a scheme and a hand-written URL type',
    (c) =>
      editJson(path.join(c, 'app.json'), (a) => {
        a.scheme = 'acme'
        a.ios = { infoPlist: { CFBundleURLTypes: [] } }
      }),
    /"scheme" sets CFBundleURLTypes/,
  ],
  [
    'a splash image that is missing',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.splash = { image: 'splash.png' })),
    /assets\/splash\.png is missing \(splash\.image\)/,
  ],
  [
    'a Google services file with the wrong name',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.ios = { googleServicesFile: 'GoogleService-Info.json' })),
    /must be a relative path to GoogleService-Info\.plist/,
  ],
  [
    'a non-array sdks field',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.sdks = 'location')),
    /"sdks", when given, must be an array of package ids installed with/,
  ],
  [
    'an unknown SDK identifier',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.sdks = ['bluetooth'])),
    /"sdks" lists "bluetooth", which is not installed/,
  ],
  [
    'an unknown platform',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.platforms = ['ios', 'desktop'])),
    /"platforms" has "desktop"/,
  ],
  [
    'an empty platform list',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.platforms = [])),
    /"platforms" must include at least one/,
  ],
  [
    'an unknown logic mode',
    (c) => editJson(path.join(c, 'app.json'), (a) => (a.logic = 'wasm')),
    /"logic", when given, must be "native" or "shared"/,
  ],
  // contracts/config.json
  [
    'a missing config.json',
    (c) => rmSync(path.join(c, 'config.json')),
    /contracts\/config\.json is missing\. Create it with/,
  ],
  [
    'an unknown top-level config key',
    (c) => editJson(path.join(c, 'config.json'), (cfg) => (cfg.value = {})),
    /unknown key "value"/,
  ],
  [
    'environments without production',
    (c) => editJson(path.join(c, 'config.json'), (cfg) => (cfg.environments = ['development', 'staging'])),
    /must include "development" and "production"/,
  ],
  [
    'a duplicate environment',
    (c) => editJson(path.join(c, 'config.json'), (cfg) => cfg.environments.push('staging')),
    /lists "staging" twice/,
  ],
  [
    'an environment that is not an identifier',
    (c) => editJson(path.join(c, 'config.json'), (cfg) => cfg.environments.push('Dev-1')),
    /environment "Dev-1": names must be camelCase/,
  ],
  [
    'a config value with an unknown type',
    (c) => editJson(path.join(c, 'config.json'), (cfg) => (cfg.values.timeout = { type: 'float' })),
    /values\.timeout "type" must be "string", "url", "boolean" or "int"/,
  ],
  [
    'a config value missing an environment',
    (c) =>
      editJson(path.join(c, 'config.json'), (cfg) => {
        cfg.values.pageSize = { type: 'int', development: 10, production: 20 }
      }),
    /values\.pageSize is missing a value for "staging"/,
  ],
  [
    'a config value for an undeclared environment',
    (c) =>
      editJson(path.join(c, 'config.json'), (cfg) => {
        cfg.values.pageSize = { type: 'int', development: 1, staging: 2, production: 3, qa: 4 }
      }),
    /values\.pageSize has "qa", which isn't in "environments"/,
  ],
  [
    'a config url that is not absolute',
    (c) =>
      editJson(path.join(c, 'config.json'), (cfg) => {
        cfg.values.apiBaseUrl = { type: 'url', development: 'localhost:8080', staging: 'https://s.example.com', production: 'https://a.example.com' }
      }),
    /values\.apiBaseUrl\.development must be an absolute URL/,
  ],
  [
    'a config boolean that is not a boolean',
    (c) =>
      editJson(path.join(c, 'config.json'), (cfg) => {
        cfg.values.beta = { type: 'boolean', development: 'yes', staging: true, production: false }
      }),
    /values\.beta\.development must be true or false/,
  ],
  [
    'a config int that is not whole',
    (c) =>
      editJson(path.join(c, 'config.json'), (cfg) => {
        cfg.values.pageSize = { type: 'int', development: 1.5, staging: 2, production: 3 }
      }),
    /values\.pageSize\.development must be a whole number/,
  ],
  [
    'a secret that carries a value',
    (c) => editJson(path.join(c, 'config.json'), (cfg) => (cfg.secrets.mapsApiKey = { type: 'string', value: 'abc' })),
    /secrets\.mapsApiKey has "value"\. Secrets are names only: put the value in \.env as MAPS_API_KEY/,
  ],
  [
    'a secret that is not a string',
    (c) => editJson(path.join(c, 'config.json'), (cfg) => (cfg.secrets.retries = { type: 'int' })),
    /secrets\.retries "type" must be "string"/,
  ],
  [
    'two secrets that map to one .env key',
    (c) =>
      editJson(path.join(c, 'config.json'), (cfg) => {
        cfg.secrets.apiKey = { type: 'string' }
        cfg.secrets.apiKEY = { type: 'string' }
      }),
    /"apiKey" and "apiKEY" both map to the \.env key API_KEY/,
  ],
  [
    'invalid JSON',
    (c) => writeFileSync(path.join(c, 'app.json'), '{'),
    /contracts\/app\.json is not valid JSON/,
  ],
  [
    'a missing contract file',
    (c) => rmSync(path.join(c, 'icons.json')),
    /contracts\/icons\.json is missing/,
  ],
]

test('accepts platform overrides and optional app.json fields', () => {
  const dir = tempProject()
  editJson(path.join(dir, 'contracts', 'app.json'), (app) => {
    Object.assign(app, {
      description: 'Notes for a team',
      scheme: ['acme', 'notes'],
      orientation: 'portrait',
      userInterfaceStyle: 'dark',
      splash: { resizeMode: 'cover' },
      ios: {
        bundleIdentifier: 'com.acme.ios',
        buildNumber: 9,
        deploymentTarget: '18.0',
        infoPlist: { CFBundleDevelopmentRegion: 'en' },
        entitlements: { 'aps-environment': 'development' },
        googleServicesFile: 'ios/GoogleService-Info.plist',
      },
      android: {
        package: 'com.acme.android',
        versionCode: 11,
        minSdkVersion: 26,
        targetSdkVersion: 35,
        permissions: ['android.permission.CAMERA'],
        blockedPermissions: ['android.permission.RECORD_AUDIO'],
        allowBackup: false,
        softwareKeyboardLayoutMode: 'pan',
        intentFilters: [{ action: 'android.intent.action.VIEW', data: [{ scheme: 'acme', host: 'open' }], autoVerify: true }],
        googleServicesFile: 'android/google-services.json',
      },
      web: {
        name: 'Acme Notes',
        lang: 'fr',
        shortName: 'Acme',
        description: 'Shared notes',
        display: 'standalone',
        startUrl: '/',
        scope: '/',
        dir: 'ltr',
      },
    })
  })
  assert.doesNotThrow(() => generate(dir))
})

for (const [name, mutate, message] of cases) {
  test(`rejects ${name}`, () => {
    const dir = tempProject()
    mutate(path.join(dir, 'contracts'))
    assert.throws(
      () => generate(dir),
      (error) => error instanceof CliError && message.test(error.message),
    )
  })
}
