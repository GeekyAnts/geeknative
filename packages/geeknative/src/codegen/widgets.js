// @ts-check
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { readJson, writeIfChanged } from '../lib/fsutil.js'
import { CliError } from '../lib/log.js'
import { banner, kotlinString, OUT, swiftString } from './util.js'

/** @param {string} value */
function escapeXml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export const WIDGETS_CONTRACT = 'contracts/widgets.json'

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/
const APP_GROUP_PATTERN = /^group\.[A-Za-z0-9_]+(?:\.[A-Za-z0-9_-]+)+$/

export const IOS_WIDGET_FAMILIES = /** @type {const} */ ([
  'systemSmall',
  'systemMedium',
  'systemLarge',
  'systemExtraLarge',
  'accessoryCircular',
  'accessoryRectangular',
  'accessoryInline',
])

const ANDROID_RESIZE_MODES = new Set([
  'none',
  'horizontal',
  'vertical',
  'horizontal|vertical',
])

const MANIFEST_WIDGETS_BEGIN = '<!-- geeknative-widgets:begin -->'
const MANIFEST_WIDGETS_END = '<!-- geeknative-widgets:end -->'

/**
 * @typedef {(typeof IOS_WIDGET_FAMILIES)[number]} IosWidgetFamily
 * @typedef {{
 *   supportedFamilies: IosWidgetFamily[],
 *   contentMarginsDisabled: boolean,
 * }} IosWidgetSpec
 * @typedef {{
 *   minWidth: number,
 *   minHeight: number,
 *   targetCellWidth: number,
 *   targetCellHeight: number,
 *   resizeMode: string,
 *   updatePeriodMillis: number,
 * }} AndroidWidgetSpec
 * @typedef {{
 *   name: string,
 *   pascal: string,
 *   structName: string,
 *   snake: string,
 *   displayName: string,
 *   description: string,
 *   ios: IosWidgetSpec | null,
 *   android: AndroidWidgetSpec | null,
 * }} WidgetDefinition
 * @typedef {{
 *   groupIdentifier: string,
 *   enableLiveActivities: boolean,
 *   frequentUpdates: boolean,
 *   widgets: WidgetDefinition[],
 *   iosWidgets: WidgetDefinition[],
 *   androidWidgets: WidgetDefinition[],
 *   needsIosExtension: boolean,
 * }} WidgetsContract
 */

/**
 * Reads optional `contracts/widgets.json`. Returns `null` when absent so projects without
 * Home Screen widgets or Live Activities emit zero extra files.
 * @param {string} root
 * @param {import('./app.js').AppIdentity} app
 * @returns {WidgetsContract | null}
 */
export function readWidgets(root, app) {
  const file = path.join(root, WIDGETS_CONTRACT)
  if (!existsSync(file)) return null
  return validateWidgets(readJson(file, WIDGETS_CONTRACT), app)
}

/**
 * @param {any} raw
 * @param {import('./app.js').AppIdentity} app
 * @returns {WidgetsContract}
 */
export function validateWidgets(raw, app) {
  const where = WIDGETS_CONTRACT
  if (!app.sdks.includes('widgets')) {
    throw new CliError(
      `${where} requires the "widgets" capability package in contracts/app.json "sdks". Run \`geeknative add-package geeknative-widgets\`.`,
    )
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new CliError(`${where} must be a JSON object.`)
  }
  const groupIdentifier = raw.groupIdentifier ?? `group.${app.id}`
  if (typeof groupIdentifier !== 'string' || !APP_GROUP_PATTERN.test(groupIdentifier)) {
    throw new CliError(`${where} "groupIdentifier" must look like "group.${app.id}".`)
  }
  const enableLiveActivities = raw.enableLiveActivities ?? false
  if (typeof enableLiveActivities !== 'boolean') {
    throw new CliError(`${where} "enableLiveActivities" must be a boolean.`)
  }
  const frequentUpdates = raw.frequentUpdates ?? false
  if (typeof frequentUpdates !== 'boolean') {
    throw new CliError(`${where} "frequentUpdates" must be a boolean.`)
  }
  const list = raw.widgets ?? []
  if (!Array.isArray(list)) {
    throw new CliError(`${where} "widgets" must be an array.`)
  }

  /** @type {WidgetDefinition[]} */
  const widgets = []
  const seenNames = new Set()
  const seenStructs = new Set()
  for (const item of list) {
    const def = validateWidgetDefinition(item, where)
    if (seenNames.has(def.name)) {
      throw new CliError(`${where} defines widget "${def.name}" more than once.`)
    }
    if (seenStructs.has(def.structName)) {
      throw new CliError(`${where} widgets produce duplicate native type "${def.structName}".`)
    }
    seenNames.add(def.name)
    seenStructs.add(def.structName)
    widgets.push(def)
  }

  const iosWidgets = widgets.filter((w) => w.ios !== null)
  const androidWidgets = widgets.filter((w) => w.android !== null)
  return {
    groupIdentifier,
    enableLiveActivities,
    frequentUpdates,
    widgets,
    iosWidgets,
    androidWidgets,
    needsIosExtension: iosWidgets.length > 0 || enableLiveActivities,
  }
}

/**
 * @param {any} item
 * @param {string} where
 * @returns {WidgetDefinition}
 */
function validateWidgetDefinition(item, where) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new CliError(`${where} widget entries must be objects.`)
  }
  const name = item.name
  if (typeof name !== 'string' || !IDENTIFIER.test(name)) {
    throw new CliError(`${where} widget "name" must be a valid identifier like "LabWidget" or "weather".`)
  }
  const displayName = requireInlineText(item.displayName, `${where} "${name}".displayName`)
  const description = requireInlineText(item.description, `${where} "${name}".description`)

  const pascal = toPascal(name)
  const structName = pascal.endsWith('Widget') ? pascal : `${pascal}Widget`
  const snake = toSnake(name)

  /** @type {IosWidgetSpec | null} */
  let ios
  if (item.ios === null) {
    ios = null
  } else {
    const rawIos = item.ios ?? {}
    if (typeof rawIos !== 'object' || Array.isArray(rawIos)) {
      throw new CliError(`${where} "${name}".ios must be an object or null.`)
    }
    const families = rawIos.supportedFamilies ?? ['systemSmall', 'systemMedium']
    if (!Array.isArray(families) || families.length === 0) {
      throw new CliError(`${where} "${name}".ios.supportedFamilies must be a non-empty array.`)
    }
    for (const fam of families) {
      if (!IOS_WIDGET_FAMILIES.includes(fam)) {
        throw new CliError(
          `${where} "${name}".ios.supportedFamilies has unknown family "${fam}". Allowed: ${IOS_WIDGET_FAMILIES.join(', ')}.`,
        )
      }
    }
    const contentMarginsDisabled = rawIos.contentMarginsDisabled ?? false
    if (typeof contentMarginsDisabled !== 'boolean') {
      throw new CliError(`${where} "${name}".ios.contentMarginsDisabled must be a boolean.`)
    }
    ios = {
      supportedFamilies: [...new Set(families)],
      contentMarginsDisabled,
    }
  }

  /** @type {AndroidWidgetSpec | null} */
  let android
  if (item.android === null) {
    android = null
  } else {
    const rawAndroid = item.android ?? {}
    if (typeof rawAndroid !== 'object' || Array.isArray(rawAndroid)) {
      throw new CliError(`${where} "${name}".android must be an object or null.`)
    }
    const minWidth = positiveInt(rawAndroid.minWidth ?? 180, `${where} "${name}".android.minWidth`, 40)
    const minHeight = positiveInt(rawAndroid.minHeight ?? 110, `${where} "${name}".android.minHeight`, 40)
    const targetCellWidth = positiveInt(rawAndroid.targetCellWidth ?? 3, `${where} "${name}".android.targetCellWidth`, 1)
    const targetCellHeight = positiveInt(rawAndroid.targetCellHeight ?? 2, `${where} "${name}".android.targetCellHeight`, 1)
    const resizeMode = rawAndroid.resizeMode ?? 'horizontal|vertical'
    if (typeof resizeMode !== 'string' || !ANDROID_RESIZE_MODES.has(resizeMode)) {
      throw new CliError(
        `${where} "${name}".android.resizeMode must be one of: ${[...ANDROID_RESIZE_MODES].join(', ')}.`,
      )
    }
    const updatePeriodMillis = nonNegativeInt(rawAndroid.updatePeriodMillis ?? 0, `${where} "${name}".android.updatePeriodMillis`)
    android = {
      minWidth,
      minHeight,
      targetCellWidth,
      targetCellHeight,
      resizeMode,
      updatePeriodMillis,
    }
  }

  return {
    name,
    pascal,
    structName,
    snake,
    displayName,
    description,
    ios,
    android,
  }
}

/**
 * Deterministic generated files for `contracts/widgets.json`.
 * @param {WidgetsContract | null} contract
 * @returns {{ path: string, content: string }[]}
 */
export function widgetOutputs(contract) {
  if (!contract) return []
  const source = WIDGETS_CONTRACT
  /** @type {{ path: string, content: string }[]} */
  const outputs = [
    {
      path: 'apps/ios/Config/Widgets.xcconfig',
      content: renderIosAppWidgetsXcconfigInclude(contract, source),
    },
    {
      path: 'apps/ios/App/App.entitlements',
      content: renderAppGroupEntitlements(contract.groupIdentifier, source),
    },
    {
      path: `${OUT.iosGenerated}/AppWidgetsContract.swift`,
      content: renderIosWidgetsContractSwift(contract, source),
    },
    {
      path: `${OUT.androidKotlin}/AppWidgetsContract.kt`,
      content: renderAndroidWidgetsContractKotlin(contract, source),
    },
  ]

  if (contract.needsIosExtension) {
    outputs.push(
      {
        path: 'apps/ios/Config/AppWidgets.xcconfig',
        content: renderIosExtensionXcconfig(source),
      },
      {
        path: 'apps/ios/AppWidgets/AppWidgets.entitlements',
        content: renderAppGroupEntitlements(contract.groupIdentifier, source),
      },
      {
        path: 'apps/ios/AppWidgets/Info.plist',
        content: renderIosExtensionInfoPlist(contract.groupIdentifier, source),
      },
      {
        path: 'apps/ios/AppWidgets/Generated/WidgetDescriptors.swift',
        content: renderIosWidgetDescriptorsSwift(contract, source),
      },
    )
  }

  if (contract.androidWidgets.length > 0) {
    outputs.push({
      path: `${OUT.androidRes}/values/generated_widgets.xml`,
      content: renderAndroidWidgetStringsXml(contract.androidWidgets, source),
    })
    for (const widget of contract.androidWidgets) {
      outputs.push({
        path: `${OUT.androidRes}/xml/generated_widget_${widget.snake}.xml`,
        content: renderAndroidWidgetProviderXml(widget, source),
      })
    }
  }

  return outputs
}

/**
 * Synchronizes native project wiring (`App.xcconfig`, `App.xcodeproj`, `GeeknativePackages`,
 * `AndroidManifest.xml`) and seeds starter native widget UI files when missing.
 * @param {string} root
 * @param {WidgetsContract | null} contract
 * @param {import('./app.js').AppIdentity} app
 * @param {import('./packages.js').CapabilityPackage[]} packages
 * @param {{ check?: boolean, renderPackageSwift?: (packages: import('./packages.js').CapabilityPackage[]) => string }} [options]
 * @returns {{ changed: string[] }}
 */
export function syncWidgetProjectTargets(root, contract, app, packages, { check = false, renderPackageSwift } = {}) {
  /** @type {string[]} */
  const changed = []

  if (!contract) {
    // Cleanly remove managed receiver block from AndroidManifest.xml if widgets.json was removed.
    const manifestPath = path.join(root, 'apps', 'android', 'app', 'src', 'main', 'AndroidManifest.xml')
    if (app.platforms.includes('android') && existsSync(manifestPath)) {
      const current = readFileSync(manifestPath, 'utf8')
      const stripped = stripAndroidManifestWidgets(current)
      if (stripped !== current) {
        const relPath = 'apps/android/app/src/main/AndroidManifest.xml'
        if (!check) writeFileSync(manifestPath, stripped)
        changed.push(relPath)
      }
    }
    return { changed }
  }

  if (app.platforms.includes('ios') && existsSync(path.join(root, 'apps', 'ios'))) {
    syncIosProjectForWidgets(root, contract, packages, { check, changed, renderPackageSwift })
  }

  if (app.platforms.includes('android') && existsSync(path.join(root, 'apps', 'android'))) {
    syncAndroidProjectForWidgets(root, contract, { check, changed })
  }

  return { changed }
}

/**
 * @param {WidgetsContract} contract
 * @param {string} source
 */
function renderIosAppWidgetsXcconfigInclude(contract, source) {
  return `// ${banner(source)}
CODE_SIGN_ENTITLEMENTS = App/App.entitlements
INFOPLIST_KEY_GeeknativeWidgetsGroupIdentifier = ${contract.groupIdentifier}
INFOPLIST_KEY_NSSupportsLiveActivities = ${contract.enableLiveActivities ? 'YES' : 'NO'}
INFOPLIST_KEY_NSSupportsLiveActivitiesFrequentUpdates = ${contract.frequentUpdates ? 'YES' : 'NO'}
`
}

/**
 * @param {string} source
 */
function renderIosExtensionXcconfig(source) {
  return `// ${banner(source)}
#include "Identity.xcconfig"

PRODUCT_NAME = AppWidgets
PRODUCT_BUNDLE_IDENTIFIER = $(APP_BUNDLE_ID).widgets
MARKETING_VERSION = $(APP_VERSION)
CURRENT_PROJECT_VERSION = $(APP_BUILD)

INFOPLIST_FILE = AppWidgets/Info.plist
CODE_SIGN_ENTITLEMENTS = AppWidgets/AppWidgets.entitlements
APPLICATION_EXTENSION_API_ONLY = YES
SKIP_INSTALL = YES
LD_RUNPATH_SEARCH_PATHS = $(inherited) @executable_path/Frameworks @executable_path/../../Frameworks
SWIFT_DEFAULT_ACTOR_ISOLATION = nonisolated
SWIFT_EMIT_LOC_STRINGS = YES
DEVELOPMENT_TEAM =
`
}

/**
 * @param {string} groupIdentifier
 * @param {string} source
 */
function renderAppGroupEntitlements(groupIdentifier, source) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- ${banner(source)} -->
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>com.apple.security.application-groups</key>
    <array>
        <string>${escapeXml(groupIdentifier)}</string>
    </array>
</dict>
</plist>
`
}

/**
 * @param {string} groupIdentifier
 * @param {string} source
 */
function renderIosExtensionInfoPlist(groupIdentifier, source) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- ${banner(source)} -->
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleDevelopmentRegion</key>
    <string>$(DEVELOPMENT_LANGUAGE)</string>
    <key>CFBundleDisplayName</key>
    <string>$(APP_DISPLAY_NAME)</string>
    <key>CFBundleExecutable</key>
    <string>$(EXECUTABLE_NAME)</string>
    <key>CFBundleIdentifier</key>
    <string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
    <key>CFBundleInfoDictionaryVersion</key>
    <string>6.0</string>
    <key>CFBundleName</key>
    <string>$(PRODUCT_NAME)</string>
    <key>CFBundlePackageType</key>
    <string>$(PRODUCT_BUNDLE_PACKAGE_TYPE)</string>
    <key>CFBundleShortVersionString</key>
    <string>$(MARKETING_VERSION)</string>
    <key>CFBundleVersion</key>
    <string>$(CURRENT_PROJECT_VERSION)</string>
    <key>GeeknativeWidgetsGroupIdentifier</key>
    <string>${escapeXml(groupIdentifier)}</string>
    <key>NSExtension</key>
    <dict>
        <key>NSExtensionPointIdentifier</key>
        <string>com.apple.widgetkit-extension</string>
    </dict>
</dict>
</plist>
`
}

/**
 * @param {WidgetsContract} contract
 * @param {string} source
 */
function renderIosWidgetsContractSwift(contract, source) {
  const kinds = contract.widgets
    .map((w) => `    static let ${toCamel(w.name)} = ${swiftString(w.name)}`)
    .join('\n')
  const names = contract.widgets.map((w) => swiftString(w.name)).join(', ')
  return `// ${banner(source)}

/// Shared widget and Live Activity contract declared in contracts/widgets.json.
nonisolated enum AppWidgetsContract {
    static let groupIdentifier = ${swiftString(contract.groupIdentifier)}
    static let enableLiveActivities = ${contract.enableLiveActivities}
    static let frequentUpdates = ${contract.frequentUpdates}
    static let names: [String] = [${names}]
${kinds ? `\n    enum Kind {\n${kinds}\n    }\n` : ''}}
`
}

/**
 * @param {WidgetsContract} contract
 * @param {string} source
 */
function renderIosWidgetDescriptorsSwift(contract, source) {
  const entries = contract.iosWidgets
    .map((w) => {
      const families = (w.ios?.supportedFamilies ?? ['systemSmall', 'systemMedium'])
        .map((f) => `.${f}`)
        .join(', ')
      return `    enum ${w.pascal} {
        static let kind = ${swiftString(w.name)}
        static let displayName = ${swiftString(w.displayName)}
        static let widgetDescription = ${swiftString(w.description)}
        static let supportedFamilies: [WidgetFamily] = [${families}]
        static let contentMarginsDisabled = ${w.ios?.contentMarginsDisabled ?? false}
    }`
    })
    .join('\n\n')
  return `// ${banner(source)}
import WidgetKit

/// Descriptors generated from contracts/widgets.json for the AppWidgets WidgetKit extension.
enum WidgetDescriptors {
    static let groupIdentifier = ${swiftString(contract.groupIdentifier)}
${entries ? `\n${entries}\n` : ''}}
`
}

/**
 * @param {WidgetsContract} contract
 * @param {string} source
 */
function renderAndroidWidgetsContractKotlin(contract, source) {
  const kinds = contract.widgets
    .map((w) => `        const val ${w.snake.toUpperCase()} = ${kotlinString(w.name)}`)
    .join('\n')
  const names = contract.widgets.map((w) => kotlinString(w.name)).join(', ')
  return `// ${banner(source)}
package app.generated

/** Shared widget metadata declared in contracts/widgets.json. */
object AppWidgetsContract {
    const val GROUP_IDENTIFIER = ${kotlinString(contract.groupIdentifier)}
    val NAMES: List<String> = ${contract.widgets.length ? `listOf(${names})` : 'emptyList()'}
${kinds ? `\n    object Kind {\n${kinds}\n    }\n` : ''}}
`
}

/**
 * @param {WidgetDefinition[]} androidWidgets
 * @param {string} source
 */
function renderAndroidWidgetStringsXml(androidWidgets, source) {
  const rows = androidWidgets
    .map(
      (w) =>
        `    <string name="generated_widget_${w.snake}_label" translatable="false">${escapeAndroidString(w.displayName)}</string>\n    <string name="generated_widget_${w.snake}_description" translatable="false">${escapeAndroidString(w.description)}</string>`,
    )
    .join('\n')
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- ${banner(source)} -->
<resources>
${rows}
</resources>
`
}

/**
 * @param {WidgetDefinition} widget
 * @param {string} source
 */
function renderAndroidWidgetProviderXml(widget, source) {
  const spec = /** @type {AndroidWidgetSpec} */ (widget.android)
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- ${banner(source)} -->
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:description="@string/generated_widget_${widget.snake}_description"
    android:initialLayout="@layout/geeknative_widget_initial_loading"
    android:minWidth="${spec.minWidth}dp"
    android:minHeight="${spec.minHeight}dp"
    android:resizeMode="${spec.resizeMode}"
    android:targetCellWidth="${spec.targetCellWidth}"
    android:targetCellHeight="${spec.targetCellHeight}"
    android:updatePeriodMillis="${spec.updatePeriodMillis}"
    android:widgetCategory="home_screen" />
`
}

/**
 * @param {string} root
 * @param {WidgetsContract} contract
 * @param {import('./packages.js').CapabilityPackage[]} packages
 * @param {{ check: boolean, changed: string[], renderPackageSwift?: (packages: import('./packages.js').CapabilityPackage[]) => string }} ctx
 */
function syncIosProjectForWidgets(root, contract, packages, { check, changed, renderPackageSwift }) {
  // 1. Include Widgets.xcconfig from App.xcconfig.
  const appXcconfigRel = 'apps/ios/Config/App.xcconfig'
  const appXcconfigFile = path.join(root, appXcconfigRel)
  if (existsSync(appXcconfigFile)) {
    const current = readFileSync(appXcconfigFile, 'utf8')
    if (!current.includes('#include? "Widgets.xcconfig"')) {
      const next = current.includes('#include "Identity.xcconfig"')
        ? current.replace('#include "Identity.xcconfig"', '#include "Identity.xcconfig"\n#include? "Widgets.xcconfig"')
        : `#include? "Widgets.xcconfig"\n${current}`
      if (!check) writeFileSync(appXcconfigFile, next)
      changed.push(appXcconfigRel)
    }
  }

  if (!contract.needsIosExtension) return

  // 2. Ensure GeeknativePackages exposes GeeknativeWidgetsKit so AppWidgets.appex links only extension-safe code.
  const pkgSwiftRel = 'apps/ios/GeeknativePackages/Package.swift'
  const pkgSwiftFile = path.join(root, pkgSwiftRel)
  const kitExportsRel = 'apps/ios/GeeknativePackages/Sources/GeeknativeWidgetsKit/Exports.swift'
  const kitExportsFile = path.join(root, kitExportsRel)
  if (renderPackageSwift && packages.some((p) => p.id === 'widgets')) {
    const existingPkgSwift = existsSync(pkgSwiftFile) ? readFileSync(pkgSwiftFile, 'utf8') : null
    const desiredPkgSwift = ensurePackageSwiftHasWidgetsKit(existingPkgSwift, () => renderPackageSwift(packages))
    if (existingPkgSwift !== desiredPkgSwift) {
      if (!check) writeIfChanged(pkgSwiftFile, desiredPkgSwift)
      changed.push(pkgSwiftRel)
    }
    const desiredKitExports = '@_exported import GeeknativeWidgets\n'
    if (!existsSync(kitExportsFile) || readFileSync(kitExportsFile, 'utf8') !== desiredKitExports) {
      if (!check) writeIfChanged(kitExportsFile, desiredKitExports)
      changed.push(kitExportsRel)
    }
  }

  // 3. Ensure App.xcodeproj contains the AppWidgets extension target and embeds it into App.app.
  const pbxRel = 'apps/ios/App.xcodeproj/project.pbxproj'
  const pbxFile = path.join(root, pbxRel)
  if (existsSync(pbxFile)) {
    const currentPbx = readFileSync(pbxFile, 'utf8')
    const nextPbx = ensureIosWidgetExtensionTarget(currentPbx)
    if (nextPbx !== currentPbx) {
      if (!check) writeFileSync(pbxFile, nextPbx)
      changed.push(pbxRel)
    }
  }

  // 4. Seed starter SwiftUI WidgetBundle & widget structs if not yet created by the app developer.
  if (!check) {
    const appWidgetsDir = path.join(root, 'apps', 'ios', 'AppWidgets')
    mkdirSync(appWidgetsDir, { recursive: true })
    const bundleRel = 'apps/ios/AppWidgets/AppWidgetsBundle.swift'
    const bundleFile = path.join(root, bundleRel)
    if (!existsSync(bundleFile)) {
      writeFileSync(bundleFile, renderSeedIosWidgetBundle(contract))
      changed.push(bundleRel)
    }
    for (const widget of contract.iosWidgets) {
      const widgetRel = `apps/ios/AppWidgets/${widget.structName}.swift`
      const widgetFile = path.join(root, widgetRel)
      if (!existsSync(widgetFile)) {
        writeFileSync(widgetFile, renderSeedIosWidgetSwift(widget))
        changed.push(widgetRel)
      }
    }
  }
}

/**
 * Idempotently injects the `AppWidgets` `.appex` target into `project.pbxproj`.
 * @param {string} pbx
 */
export function ensureIosWidgetExtensionTarget(pbx) {
  if (pbx.includes('A1B2C3D4E5F6000000000110 /* AppWidgets */')) {
    return pbx
  }
  let next = pbx

  // 1. PBXContainerItemProxy
  next = next.replace(
    '/* End PBXContainerItemProxy section */',
    `\t\tA1B2C3D4E5F6000000000120 /* PBXContainerItemProxy */ = {
\t\t\tisa = PBXContainerItemProxy;
\t\t\tcontainerPortal = A1B2C3D4E5F6000000000001 /* Project object */;
\t\t\tproxyType = 1;
\t\t\tremoteGlobalIDString = A1B2C3D4E5F6000000000110;
\t\t\tremoteInfo = AppWidgets;
\t\t};
/* End PBXContainerItemProxy section */`,
  )

  // 2. PBXFileReference
  next = next.replace(
    '/* End PBXFileReference section */',
    `\t\tA1B2C3D4E5F6000000000101 /* AppWidgets.appex */ = {isa = PBXFileReference; explicitFileType = "wrapper.app-extension"; includeInIndex = 0; path = AppWidgets.appex; sourceTree = BUILT_PRODUCTS_DIR; };
\t\tA1B2C3D4E5F6000000000102 /* Widgets.xcconfig */ = {isa = PBXFileReference; lastKnownFileType = text.xcconfig; path = Widgets.xcconfig; sourceTree = "<group>"; };
\t\tA1B2C3D4E5F6000000000103 /* AppWidgets.xcconfig */ = {isa = PBXFileReference; lastKnownFileType = text.xcconfig; path = AppWidgets.xcconfig; sourceTree = "<group>"; };
/* End PBXFileReference section */`,
  )

  // 3. PBXFileSystemSynchronizedBuildFileExceptionSet
  next = next.replace(
    '/* End PBXFileSystemSynchronizedBuildFileExceptionSet section */',
    `\t\tA1B2C3D4E5F6000000000105 /* Exceptions for "AppWidgets" folder in "AppWidgets" target */ = {
\t\t\tisa = PBXFileSystemSynchronizedBuildFileExceptionSet;
\t\t\tmembershipExceptions = (
\t\t\t\tAppWidgets.entitlements,
\t\t\t\tInfo.plist,
\t\t\t);
\t\t\ttarget = A1B2C3D4E5F6000000000110 /* AppWidgets */;
\t\t};
/* End PBXFileSystemSynchronizedBuildFileExceptionSet section */`,
  )

  // 4. PBXFileSystemSynchronizedRootGroup
  next = next.replace(
    '/* End PBXFileSystemSynchronizedRootGroup section */',
    `\t\tA1B2C3D4E5F6000000000104 /* AppWidgets */ = {
\t\t\tisa = PBXFileSystemSynchronizedRootGroup;
\t\t\texceptions = (
\t\t\t\tA1B2C3D4E5F6000000000105 /* Exceptions for "AppWidgets" folder in "AppWidgets" target */,
\t\t\t);
\t\t\tpath = AppWidgets;
\t\t\tsourceTree = "<group>";
\t\t};
/* End PBXFileSystemSynchronizedRootGroup section */`,
  )

  // 5. PBXFrameworksBuildPhase
  next = next.replace(
    '/* End PBXFrameworksBuildPhase section */',
    `\t\tA1B2C3D4E5F6000000000112 /* Frameworks */ = {
\t\t\tisa = PBXFrameworksBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
\t\t\t\tA1B2C3D4E5F6000000000119 /* GeeknativeWidgetsKit in Frameworks */,
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t};
/* End PBXFrameworksBuildPhase section */`,
  )

  // 6. Add AppWidgets folder, AppWidgets.appex product, and Config files to PBXGroup
  next = next.replace(
    'A1B2C3D4E5F6000000000005 /* App */,',
    'A1B2C3D4E5F6000000000005 /* App */,\n\t\t\t\tA1B2C3D4E5F6000000000104 /* AppWidgets */,',
  )
  next = next.replace(
    'A1B2C3D4E5F6000000000007 /* App.app */,',
    'A1B2C3D4E5F6000000000007 /* App.app */,\n\t\t\t\tA1B2C3D4E5F6000000000101 /* AppWidgets.appex */,',
  )
  next = next.replace(
    'A1B2C3D4E5F6000000000015 /* Identity.xcconfig */,',
    'A1B2C3D4E5F6000000000015 /* Identity.xcconfig */,\n\t\t\t\tA1B2C3D4E5F6000000000102 /* Widgets.xcconfig */,\n\t\t\t\tA1B2C3D4E5F6000000000103 /* AppWidgets.xcconfig */,',
  )

  // 7. Wire Embed Foundation Extensions phase & target dependency into App target, and add AppWidgets PBXNativeTarget
  next = next.replace(
    `A1B2C3D4E5F6000000000023 /* Resources */,\n\t\t\t);`,
    `A1B2C3D4E5F6000000000023 /* Resources */,\n\t\t\t\tA1B2C3D4E5F6000000000123 /* Embed Foundation Extensions */,\n\t\t\t);`,
  )
  next = next.replace(
    `A1B2C3D4E5F6000000000020 /* App */ = {
\t\t\tisa = PBXNativeTarget;
\t\t\tbuildConfigurationList = A1B2C3D4E5F6000000000050 /* Build configuration list for PBXNativeTarget "App" */;
\t\t\tbuildPhases = (
\t\t\t\tA1B2C3D4E5F6000000000021 /* Sources */,
\t\t\t\tA1B2C3D4E5F6000000000022 /* Frameworks */,
\t\t\t\tA1B2C3D4E5F6000000000023 /* Resources */,
\t\t\t\tA1B2C3D4E5F6000000000123 /* Embed Foundation Extensions */,
\t\t\t);
\t\t\tbuildRules = (
\t\t\t);
\t\t\tdependencies = (`,
    `A1B2C3D4E5F6000000000020 /* App */ = {
\t\t\tisa = PBXNativeTarget;
\t\t\tbuildConfigurationList = A1B2C3D4E5F6000000000050 /* Build configuration list for PBXNativeTarget "App" */;
\t\t\tbuildPhases = (
\t\t\t\tA1B2C3D4E5F6000000000021 /* Sources */,
\t\t\t\tA1B2C3D4E5F6000000000022 /* Frameworks */,
\t\t\t\tA1B2C3D4E5F6000000000023 /* Resources */,
\t\t\t\tA1B2C3D4E5F6000000000123 /* Embed Foundation Extensions */,
\t\t\t);
\t\t\tbuildRules = (
\t\t\t);
\t\t\tdependencies = (
\t\t\t\tA1B2C3D4E5F6000000000121 /* PBXTargetDependency */,`,
  )

  next = next.replace(
    '/* End PBXNativeTarget section */',
    `\t\tA1B2C3D4E5F6000000000110 /* AppWidgets */ = {
\t\t\tisa = PBXNativeTarget;
\t\t\tbuildConfigurationList = A1B2C3D4E5F6000000000115 /* Build configuration list for PBXNativeTarget "AppWidgets" */;
\t\t\tbuildPhases = (
\t\t\t\tA1B2C3D4E5F6000000000111 /* Sources */,
\t\t\t\tA1B2C3D4E5F6000000000112 /* Frameworks */,
\t\t\t\tA1B2C3D4E5F6000000000113 /* Resources */,
\t\t\t);
\t\t\tbuildRules = (
\t\t\t);
\t\t\tdependencies = (
\t\t\t);
\t\t\tfileSystemSynchronizedGroups = (
\t\t\t\tA1B2C3D4E5F6000000000104 /* AppWidgets */,
\t\t\t);
\t\t\tname = AppWidgets;
\t\t\tpackageProductDependencies = (
\t\t\t\tA1B2C3D4E5F6000000000118 /* GeeknativeWidgetsKit */,
\t\t\t);
\t\t\tproductName = AppWidgets;
\t\t\tproductReference = A1B2C3D4E5F6000000000101 /* AppWidgets.appex */;
\t\t\tproductType = "com.apple.product-type.app-extension";
\t\t};
/* End PBXNativeTarget section */`,
  )

  // 8. TargetAttributes & targets array in PBXProject
  next = next.replace(
    `A1B2C3D4E5F6000000000020 = {\n\t\t\t\t\t\tCreatedOnToolsVersion = 26.3;\n\t\t\t\t\t};`,
    `A1B2C3D4E5F6000000000020 = {\n\t\t\t\t\t\tCreatedOnToolsVersion = 26.3;\n\t\t\t\t\t};\n\t\t\t\t\tA1B2C3D4E5F6000000000110 = {\n\t\t\t\t\t\tCreatedOnToolsVersion = 26.3;\n\t\t\t\t\t};`,
  )
  next = next.replace(
    `targets = (\n\t\t\t\tA1B2C3D4E5F6000000000020 /* App */,`,
    `targets = (\n\t\t\t\tA1B2C3D4E5F6000000000020 /* App */,\n\t\t\t\tA1B2C3D4E5F6000000000110 /* AppWidgets */,`,
  )

  // 9. PBXBuildFile & PBXCopyFilesBuildPhase
  next = next.replace(
    '/* End PBXBuildFile section */',
    `\t\tA1B2C3D4E5F6000000000119 /* GeeknativeWidgetsKit in Frameworks */ = {
\t\t\tisa = PBXBuildFile;
\t\t\tproductRef = A1B2C3D4E5F6000000000118 /* GeeknativeWidgetsKit */;
\t\t};
\t\tA1B2C3D4E5F6000000000122 /* AppWidgets.appex in Embed Foundation Extensions */ = {
\t\t\tisa = PBXBuildFile;
\t\t\tfileRef = A1B2C3D4E5F6000000000101 /* AppWidgets.appex */;
\t\t\tsettings = {
\t\t\t\tATTRIBUTES = (
\t\t\t\t\tRemoveHeadersOnCopy,
\t\t\t\t);
\t\t\t};
\t\t};
/* End PBXBuildFile section */

/* Begin PBXCopyFilesBuildPhase section */
\t\tA1B2C3D4E5F6000000000123 /* Embed Foundation Extensions */ = {
\t\t\tisa = PBXCopyFilesBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tdstPath = "";
\t\t\tdstSubfolderSpec = 13;
\t\t\tfiles = (
\t\t\t\tA1B2C3D4E5F6000000000122 /* AppWidgets.appex in Embed Foundation Extensions */,
\t\t\t);
\t\t\tname = "Embed Foundation Extensions";
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t};
/* End PBXCopyFilesBuildPhase section */`,
  )

  // 10. XCSwiftPackageProductDependency
  next = next.replace(
    '/* End XCSwiftPackageProductDependency section */',
    `\t\tA1B2C3D4E5F6000000000118 /* GeeknativeWidgetsKit */ = {
\t\t\tisa = XCSwiftPackageProductDependency;
\t\t\tpackage = A1B2C3D4E5F60000000000B0 /* XCLocalSwiftPackageReference "GeeknativePackages" */;
\t\t\tproductName = GeeknativeWidgetsKit;
\t\t};
/* End XCSwiftPackageProductDependency section */`,
  )

  // 11. PBXResourcesBuildPhase & PBXSourcesBuildPhase
  next = next.replace(
    '/* End PBXResourcesBuildPhase section */',
    `\t\tA1B2C3D4E5F6000000000113 /* Resources */ = {
\t\t\tisa = PBXResourcesBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t};
/* End PBXResourcesBuildPhase section */`,
  )
  next = next.replace(
    '/* End PBXSourcesBuildPhase section */',
    `\t\tA1B2C3D4E5F6000000000111 /* Sources */ = {
\t\t\tisa = PBXSourcesBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t};
/* End PBXSourcesBuildPhase section */`,
  )

  // 12. PBXTargetDependency, XCBuildConfiguration, XCConfigurationList
  next = next.replace(
    '/* End PBXTargetDependency section */',
    `\t\tA1B2C3D4E5F6000000000121 /* PBXTargetDependency */ = {
\t\t\tisa = PBXTargetDependency;
\t\t\ttarget = A1B2C3D4E5F6000000000110 /* AppWidgets */;
\t\t\ttargetProxy = A1B2C3D4E5F6000000000120 /* PBXContainerItemProxy */;
\t\t};
/* End PBXTargetDependency section */`,
  )
  next = next.replace(
    '/* End XCBuildConfiguration section */',
    `\t\tA1B2C3D4E5F6000000000116 /* Debug */ = {
\t\t\tisa = XCBuildConfiguration;
\t\t\tbaseConfigurationReference = A1B2C3D4E5F6000000000103 /* AppWidgets.xcconfig */;
\t\t\tbuildSettings = {
\t\t\t};
\t\t\tname = Debug;
\t\t};
\t\tA1B2C3D4E5F6000000000117 /* Release */ = {
\t\t\tisa = XCBuildConfiguration;
\t\t\tbaseConfigurationReference = A1B2C3D4E5F6000000000103 /* AppWidgets.xcconfig */;
\t\t\tbuildSettings = {
\t\t\t};
\t\t\tname = Release;
\t\t};
/* End XCBuildConfiguration section */`,
  )
  next = next.replace(
    '/* End XCConfigurationList section */',
    `\t\tA1B2C3D4E5F6000000000115 /* Build configuration list for PBXNativeTarget "AppWidgets" */ = {
\t\t\tisa = XCConfigurationList;
\t\t\tbuildConfigurations = (
\t\t\t\tA1B2C3D4E5F6000000000116 /* Debug */,
\t\t\t\tA1B2C3D4E5F6000000000117 /* Release */,
\t\t\t);
\t\t\tdefaultConfigurationIsVisible = 0;
\t\t\tdefaultConfigurationName = Release;
\t\t};
/* End XCConfigurationList section */`,
  )

  return next
}

/**
 * @param {string} root
 * @param {WidgetsContract} contract
 * @param {{ check: boolean, changed: string[] }} ctx
 */
function syncAndroidProjectForWidgets(root, contract, { check, changed }) {
  const manifestRel = 'apps/android/app/src/main/AndroidManifest.xml'
  const manifestFile = path.join(root, manifestRel)
  if (existsSync(manifestFile)) {
    const current = readFileSync(manifestFile, 'utf8')
    const next = stampAndroidManifestWidgets(current, contract.androidWidgets)
    if (next !== current) {
      if (!check) writeFileSync(manifestFile, next)
      changed.push(manifestRel)
    }
  }

  if (!check && contract.androidWidgets.length > 0) {
    const widgetsDir = path.join(root, 'apps', 'android', 'app', 'src', 'main', 'kotlin', 'app', 'widgets')
    mkdirSync(widgetsDir, { recursive: true })
    for (const widget of contract.androidWidgets) {
      const widgetRel = `apps/android/app/src/main/kotlin/app/widgets/${widget.structName}.kt`
      const widgetFile = path.join(root, widgetRel)
      if (!existsSync(widgetFile)) {
        writeFileSync(widgetFile, renderSeedAndroidWidgetKotlin(widget))
        changed.push(widgetRel)
      }
    }
  }
}

/**
 * @param {string} manifest
 * @param {WidgetDefinition[]} androidWidgets
 */
export function stampAndroidManifestWidgets(manifest, androidWidgets) {
  if (androidWidgets.length === 0) return stripAndroidManifestWidgets(manifest)
  const receivers = androidWidgets
    .map(
      (w) => `        <receiver
            android:name=".widgets.${w.structName}Receiver"
            android:label="@string/generated_widget_${w.snake}_label"
            android:exported="true">
            <intent-filter>
                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
            </intent-filter>
            <meta-data
                android:name="android.appwidget.provider"
                android:resource="@xml/generated_widget_${w.snake}" />
            <meta-data
                android:name="dev.geeknative.widgets.name"
                android:value="${escapeXml(w.name)}" />
        </receiver>`,
    )
    .join('\n')
  const block = `        ${MANIFEST_WIDGETS_BEGIN}\n${receivers}\n        ${MANIFEST_WIDGETS_END}`

  const begin = manifest.indexOf(MANIFEST_WIDGETS_BEGIN)
  const end = manifest.indexOf(MANIFEST_WIDGETS_END)
  if (begin !== -1 && end !== -1 && end > begin) {
    const lineStart = manifest.lastIndexOf('\n', begin)
    const startIdx = lineStart === -1 ? begin : lineStart + 1
    return `${manifest.slice(0, startIdx)}${block}${manifest.slice(end + MANIFEST_WIDGETS_END.length)}`
  }
  return manifest.replace('    </application>', `\n${block}\n    </application>`)
}

/** @param {string} manifest */
function stripAndroidManifestWidgets(manifest) {
  const begin = manifest.indexOf(MANIFEST_WIDGETS_BEGIN)
  const end = manifest.indexOf(MANIFEST_WIDGETS_END)
  if (begin === -1 || end === -1 || end < begin) return manifest
  const lineStart = manifest.lastIndexOf('\n', begin)
  const startIdx = lineStart === -1 ? begin : lineStart
  const afterEnd = end + MANIFEST_WIDGETS_END.length
  const nextNewline = manifest[afterEnd] === '\n' ? afterEnd + 1 : afterEnd
  return `${manifest.slice(0, startIdx)}\n${manifest.slice(nextNewline)}`.replace(/\n\n(\s*<\/application>)/, '\n$1')
}

/** @param {WidgetsContract} contract */
function renderSeedIosWidgetBundle(contract) {
  const entries = contract.iosWidgets.map((w) => `        ${w.structName}()`).join('\n')
  return `import AppIntents
import GeeknativeWidgetsKit
import SwiftUI
import WidgetKit

struct AppWidgetsIntentsPackage: AppIntentsPackage {
    static var includedPackages: [any AppIntentsPackage.Type] {
        [GeeknativeWidgetsAppIntentsPackage.self]
    }
}

@main
struct AppWidgetsBundle: WidgetBundle {
    var body: some Widget {
${entries || '        EmptyWidgetPlaceholder()'}
    }
}
${entries ? '' : '\nprivate struct EmptyWidgetPlaceholder: Widget {\n    var body: some WidgetConfiguration {\n        StaticConfiguration(kind: "Placeholder", provider: EmptyProvider()) { _ in EmptyView() }\n    }\n}\nprivate struct EmptyEntry: TimelineEntry { let date = Date() }\nprivate struct EmptyProvider: TimelineProvider {\n    func placeholder(in context: Context) -> EmptyEntry { EmptyEntry() }\n    func getSnapshot(in context: Context, completion: @escaping (EmptyEntry) -> Void) { completion(EmptyEntry()) }\n    func getTimeline(in context: Context, completion: @escaping (Timeline<EmptyEntry>) -> Void) { completion(Timeline(entries: [EmptyEntry()], policy: .never)) }\n}\n'}`
}

/** @param {WidgetDefinition} widget */
function renderSeedIosWidgetSwift(widget) {
  const bodyOverride = widget.ios?.contentMarginsDisabled
    ? `\n    var body: some WidgetConfiguration {\n        makeWidgetConfiguration().contentMarginsDisabled()\n    }\n`
    : ''
  return `import GeeknativeWidgetsKit
import SwiftUI
import WidgetKit

struct ${widget.structName}Props: Codable, Sendable {
    var title: String
    var body: String
    var count: Int?
}

struct ${widget.structName}: GeeknativeHomeWidget {
    static let kind = WidgetDescriptors.${widget.pascal}.kind
    static let displayName = WidgetDescriptors.${widget.pascal}.displayName
    static let widgetDescription = WidgetDescriptors.${widget.pascal}.widgetDescription
    static let supportedFamilies = WidgetDescriptors.${widget.pascal}.supportedFamilies
    static let defaultProps = ${widget.structName}Props(
        title: WidgetDescriptors.${widget.pascal}.displayName,
        body: WidgetDescriptors.${widget.pascal}.widgetDescription,
        count: 0
    )
${bodyOverride}
    func render(props: ${widget.structName}Props, environment: GeeknativeWidgetEnvironment) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(props.title)
                .font(.headline)
                .lineLimit(1)
            Text(props.body)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .lineLimit(environment.family == .systemSmall ? 2 : 3)
            Spacer(minLength: 0)
            HStack {
                if let count = props.count {
                    Text("\\(count)")
                        .font(.caption.monospacedDigit())
                        .foregroundStyle(.secondary)
                }
                Spacer()
                GeeknativeWidgetButton(
                    widget: Self.kind,
                    target: "increment",
                    incrementField: "count",
                    by: 1
                ) {
                    Image(systemName: "plus.circle.fill")
                        .font(.title3)
                }
                .buttonStyle(.plain)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}
`
}

/** @param {WidgetDefinition} widget */
function renderSeedAndroidWidgetKotlin(widget) {
  return `package app.widgets

import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import androidx.glance.Button
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.LocalContext
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.padding
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import app.R
import dev.geeknative.widgets.GeeknativeGlanceWidget
import dev.geeknative.widgets.GeeknativeWidgetEnvironment
import dev.geeknative.widgets.GeeknativeWidgetReceiver
import dev.geeknative.widgets.geeknativeWidgetIncrementAction
import org.json.JSONObject

data class ${widget.structName}Props(
    val title: String,
    val body: String,
    val count: Int = 0,
)

class ${widget.structName} : GeeknativeGlanceWidget<${widget.structName}Props>(
    name = ${kotlinString(widget.name)},
    defaultProps = ${widget.structName}Props(
        title = "",
        body = "",
        count = 0,
    ),
) {
    override fun decodeProps(json: JSONObject): ${widget.structName}Props = ${widget.structName}Props(
        title = json.optString("title", ""),
        body = json.optString("body", ""),
        count = json.optInt("count", 0),
    )

    @Composable
    override fun Render(props: ${widget.structName}Props, environment: GeeknativeWidgetEnvironment) {
        val context = LocalContext.current
        val resolvedTitle = props.title.ifEmpty {
            context.getString(R.string.generated_widget_${widget.snake}_label)
        }
        val resolvedBody = props.body.ifEmpty {
            context.getString(R.string.generated_widget_${widget.snake}_description)
        }
        Column(
            modifier = GlanceModifier
                .fillMaxSize()
                .background(GlanceTheme.colors.widgetBackground)
                .padding(12.dp),
        ) {
            Text(
                text = resolvedTitle,
                style = TextStyle(
                    color = GlanceTheme.colors.onSurface,
                    fontWeight = FontWeight.Bold,
                ),
                maxLines = 1,
            )
            Text(
                text = resolvedBody,
                style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant),
                maxLines = 2,
            )
            Spacer(modifier = GlanceModifier.defaultWeight())
            Row(
                modifier = GlanceModifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = props.count.toString(),
                    style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant),
                )
                Spacer(modifier = GlanceModifier.defaultWeight())
                Button(
                    text = "+1",
                    onClick = geeknativeWidgetIncrementAction(
                        widgetName = name,
                        target = "increment",
                        field = "count",
                        delta = 1,
                    ),
                )
            }
        }
    }
}

class ${widget.structName}Receiver : GeeknativeWidgetReceiver<${widget.structName}>(${widget.structName}())
`
}

/** @param {unknown} value @param {string} where */
function requireInlineText(value, where) {
  if (typeof value !== 'string' || !value.trim() || /[\r\n]/.test(value)) {
    throw new CliError(`${where} must be a non-empty single-line string.`)
  }
  return value.trim()
}

/** @param {unknown} value @param {string} where @param {number} min */
function positiveInt(value, where, min) {
  if (!Number.isInteger(value) || /** @type {number} */ (value) < min) {
    throw new CliError(`${where} must be an integer >= ${min}.`)
  }
  return /** @type {number} */ (value)
}

/** @param {unknown} value @param {string} where */
function nonNegativeInt(value, where) {
  if (!Number.isInteger(value) || /** @type {number} */ (value) < 0) {
    throw new CliError(`${where} must be an integer >= 0.`)
  }
  return /** @type {number} */ (value)
}

/** @param {string} name */
function toPascal(name) {
  return name
    .replace(/(?:^|_+)([A-Za-z0-9])/g, (_, ch) => ch.toUpperCase())
}

/** @param {string} name */
function toCamel(name) {
  const pascal = toPascal(name)
  return pascal ? pascal[0].toLowerCase() + pascal.slice(1) : pascal
}

/** @param {string} name */
function toSnake(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase()
}

/** @param {string} value */
function escapeAndroidString(value) {
  return escapeXml(value).replace(/(['"\\])/g, '\\$1')
}

/**
 * Preserves existing Package.swift dependency paths (including local `Checkouts/...` symlinks)
 * while ensuring `GeeknativeWidgetsKit` is exposed as a standalone product and target.
 * @param {string | null} currentText
 * @param {() => string} fallbackRender
 */
function ensurePackageSwiftHasWidgetsKit(currentText, fallbackRender) {
  if (!currentText) return fallbackRender()
  if (currentText.includes('name: "GeeknativeWidgetsKit"')) return currentText
  const match = currentText.match(/\.product\(\s*name:\s*"GeeknativeWidgets"\s*,\s*package:\s*"([^"]+)"\s*\)/)
  if (!match) return fallbackRender()
  const pkgName = match[1]
  let next = currentText.replace(
    '.library(name: "GeeknativePackages", targets: ["GeeknativePackages"]),',
    '.library(name: "GeeknativePackages", targets: ["GeeknativePackages"]),\n        .library(name: "GeeknativeWidgetsKit", targets: ["GeeknativeWidgetsKit"]),',
  )
  next = next.replace(
    /\n    \]\n\)\s*$/,
    `        .target(\n            name: "GeeknativeWidgetsKit",\n            dependencies: [\n                .product(name: "GeeknativeWidgets", package: ${JSON.stringify(pkgName)}),\n            ]\n        ),\n    ]\n)\n`,
  )
  return next
}
