// @ts-check
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { generate } from '../src/codegen/index.js'
import { normalizeNativeModuleName, readNativeModules } from '../src/codegen/native-modules.js'
import { nativeModule } from '../src/commands/native-module.js'

const TEMPLATE_CONTRACTS = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../template/contracts',
)

function makeMiniProject() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'geeknative-native-mod-'))
  cpSync(TEMPLATE_CONTRACTS, path.join(root, 'contracts'), { recursive: true })
  mkdirSync(path.join(root, 'core', 'crates', 'app', 'src'), { recursive: true })
  mkdirSync(path.join(root, 'apps', 'ios', 'App'), { recursive: true })
  mkdirSync(path.join(root, 'apps', 'android', 'app', 'src', 'main', 'kotlin', 'app'), { recursive: true })
  mkdirSync(path.join(root, 'apps', 'web', 'src'), { recursive: true })
  writeFileSync(path.join(root, 'core', 'crates', 'app', 'src', 'lib.rs'), 'pub mod sdk;\nmod glue;\n')
  return root
}

test('normalizeNativeModuleName handles kebab, snake, and camel case and rejects invalid/reserved names', () => {
  assert.deepEqual(normalizeNativeModuleName('get-battery-level'), {
    snake: 'get_battery_level',
    camel: 'getBatteryLevel',
    pascal: 'GetBatteryLevel',
  })
  assert.deepEqual(normalizeNativeModuleName('vibrate'), {
    snake: 'vibrate',
    camel: 'vibrate',
    pascal: 'Vibrate',
  })
  assert.deepEqual(normalizeNativeModuleName('shareSheet'), {
    snake: 'share_sheet',
    camel: 'shareSheet',
    pascal: 'ShareSheet',
  })
  assert.throws(() => normalizeNativeModuleName(''), /Usage:/)
  assert.throws(() => normalizeNativeModuleName('123bad'), /Invalid native module function name/)
  assert.throws(() => normalizeNativeModuleName('match'), /reserved Rust keyword/)
})

test('nativeModule scaffolds Rust + iOS + Android + Web skeletons and wires AppSdks via generate()', () => {
  const root = makeMiniProject()
  try {
    assert.deepEqual(readNativeModules(root), [])

    const first = nativeModule(root, 'vibrate', { runGen: false, quiet: true })
    assert.equal(first.name.snake, 'vibrate')
    assert.deepEqual(readNativeModules(root), ['vibrate'])

    const second = nativeModule(root, 'get-battery-level', { runGen: false, quiet: true })
    assert.equal(second.name.snake, 'get_battery_level')
    assert.deepEqual(readNativeModules(root), ['vibrate', 'get_battery_level'])

    // Duplicate is rejected
    assert.throws(() => nativeModule(root, 'vibrate', { runGen: false, quiet: true }), /already exists/)

    // One Rust file per module under native/, wired in native/mod.rs and lib.rs
    const vibrateRs = readFileSync(path.join(root, 'core', 'crates', 'app', 'src', 'native', 'vibrate_native_module.rs'), 'utf8')
    assert.match(vibrateRs, /pub async fn vibrate\(payload_json: &str\) -> Result<String, SdkError>/)
    const batteryRs = readFileSync(
      path.join(root, 'core', 'crates', 'app', 'src', 'native', 'get_battery_level_native_module.rs'),
      'utf8',
    )
    assert.match(batteryRs, /pub async fn get_battery_level\(payload_json: &str\) -> Result<String, SdkError>/)

    const modRs = readFileSync(path.join(root, 'core', 'crates', 'app', 'src', 'native', 'mod.rs'), 'utf8')
    assert.match(modRs, /pub mod vibrate_native_module;/)
    assert.match(modRs, /pub mod get_battery_level_native_module;/)

    const libRs = readFileSync(path.join(root, 'core', 'crates', 'app', 'src', 'lib.rs'), 'utf8')
    assert.equal(libRs.match(/pub mod native;/g)?.length, 1)

    // Platform skeletons
    assert.ok(existsSync(path.join(root, 'apps/ios/App/Native/VibrateNativeModule.swift')))
    assert.ok(existsSync(path.join(root, 'apps/ios/App/Native/GetBatteryLevelNativeModule.swift')))
    assert.ok(existsSync(path.join(root, 'apps/android/app/src/main/kotlin/app/nativemodules/VibrateNativeModule.kt')))
    assert.ok(existsSync(path.join(root, 'apps/android/app/src/main/kotlin/app/nativemodules/GetBatteryLevelNativeModule.kt')))
    assert.ok(existsSync(path.join(root, 'apps/web/src/native/vibrateNativeModule.ts')))
    assert.ok(existsSync(path.join(root, 'apps/web/src/native/getBatteryLevelNativeModule.ts')))

    // Codegen auto-registers both modules in AppSdks across all three platforms
    const outputs = generate(root)
    const swiftSdks = String(outputs.find((o) => o.path.endsWith('AppSdks.swift'))?.content)
    const kotlinSdks = String(outputs.find((o) => o.path.endsWith('AppSdks.kt'))?.content)
    const webSdks = String(outputs.find((o) => o.path.endsWith('generated/sdks.ts'))?.content)

    assert.match(swiftSdks, /register\("native"\)/)
    assert.match(swiftSdks, /case "vibrate":/)
    assert.match(swiftSdks, /GetBatteryLevelNativeModule\.invoke\(payloadJson: payloadJson\)/)

    assert.match(kotlinSdks, /import app\.nativemodules\.VibrateNativeModule/)
    assert.match(kotlinSdks, /import app\.nativemodules\.GetBatteryLevelNativeModule/)
    assert.match(kotlinSdks, /"get_battery_level" -> GetBatteryLevelNativeModule\.invoke\(context, payloadJson\)/)

    assert.match(webSdks, /import \{ vibrateNativeModule \} from '\.\.\/native\/vibrateNativeModule'/)
    assert.match(webSdks, /import \{ getBatteryLevelNativeModule \} from '\.\.\/native\/getBatteryLevelNativeModule'/)
    assert.match(webSdks, /case "get_battery_level":/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
