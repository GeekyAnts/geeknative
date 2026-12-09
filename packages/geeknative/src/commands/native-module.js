// @ts-check
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import {
  NATIVE_MODULES_CONTRACT,
  normalizeNativeModuleName,
  readNativeModules,
} from '../codegen/native-modules.js'
import { CliError, log } from '../lib/log.js'
import { gen } from './gen.js'

/**
 * Scaffolds a native module function across iOS, Android, Web, and `logic/src/native.rs`,
 * registers it in `contracts/native-modules.json`, and regenerates `AppSdks` bindings.
 * @param {string} root
 * @param {string | undefined} rawName
 * @param {{ runGen?: boolean, quiet?: boolean }} [options]
 * @returns {{ name: { snake: string, camel: string, pascal: string }, files: string[] }}
 */
export function nativeModule(root, rawName, { runGen = true, quiet = false } = {}) {
  const name = normalizeNativeModuleName(rawName ?? '')
  const existing = readNativeModules(root)
  if (existing.includes(name.snake)) {
    throw new CliError(`Native module "${name.snake}" already exists in ${NATIVE_MODULES_CONTRACT}.`)
  }

  /** @type {string[]} */
  const files = []

  // 1. Update contracts/native-modules.json
  const contractFile = path.join(root, NATIVE_MODULES_CONTRACT)
  mkdirSync(path.dirname(contractFile), { recursive: true })
  writeFileSync(contractFile, `${JSON.stringify({ modules: [...existing, name.snake] }, null, 2)}\n`)
  files.push(NATIVE_MODULES_CONTRACT)

  // 2. Create or append to logic/src/native.rs and wire `pub mod native;` in logic/src/lib.rs
  if (existsSync(path.join(root, 'logic', 'src'))) {
    const nativeRsPath = 'logic/src/native.rs'
    const nativeRsFile = path.join(root, nativeRsPath)
    if (!existsSync(nativeRsFile)) {
      writeFileSync(nativeRsFile, `${rustHeader()}\n${rustFunction(name.snake)}`)
      files.push(nativeRsPath)
    } else {
      const current = readFileSync(nativeRsFile, 'utf8')
      const fnRegex = new RegExp(`\\bpub\\s+async\\s+fn\\s+${name.snake}\\s*\\(`)
      if (!fnRegex.test(current)) {
        const sep = current.endsWith('\n\n') ? '' : current.endsWith('\n') ? '\n' : '\n\n'
        writeFileSync(nativeRsFile, `${current}${sep}${rustFunction(name.snake)}`)
        files.push(nativeRsPath)
      }
    }

    const libRsFile = path.join(root, 'logic', 'src', 'lib.rs')
    if (existsSync(libRsFile)) {
      const libSrc = readFileSync(libRsFile, 'utf8')
      if (!/^\s*pub\s+mod\s+native\s*;/m.test(libSrc)) {
        const next = /^\s*pub\s+mod\s+sdk\s*;/m.test(libSrc)
          ? libSrc.replace(/^(\s*pub\s+mod\s+sdk\s*;)/m, 'pub mod native;\n$1')
          : `${libSrc.trimEnd()}\npub mod native;\n`
        writeFileSync(libRsFile, next)
        files.push('logic/src/lib.rs')
      }
    }
  }

  // 3. Platform skeletons (only for platforms present in this project; never overwrite existing files)
  if (existsSync(path.join(root, 'apps', 'ios', 'App'))) {
    const iosRel = `apps/ios/App/Native/${name.pascal}NativeModule.swift`
    if (writeIfAbsent(path.join(root, iosRel), swiftSkeleton(name))) files.push(iosRel)
  }

  if (existsSync(path.join(root, 'apps', 'android', 'app', 'src', 'main', 'kotlin', 'app'))) {
    const androidRel = `apps/android/app/src/main/kotlin/app/nativemodules/${name.pascal}NativeModule.kt`
    if (writeIfAbsent(path.join(root, androidRel), kotlinSkeleton(name))) files.push(androidRel)
  }

  if (existsSync(path.join(root, 'apps', 'web', 'src'))) {
    const webRel = `apps/web/src/native/${name.camel}NativeModule.ts`
    if (writeIfAbsent(path.join(root, webRel), webSkeleton(name))) files.push(webRel)
  }

  if (!quiet) {
    log.ok('native-module', `scaffolded "${name.snake}"`)
    for (const file of files) log.detail(file)
  }

  if (runGen) gen(root, { quiet })

  return { name, files }
}

/** @param {string} file @param {string} content @returns {boolean} */
function writeIfAbsent(file, content) {
  if (existsSync(file)) return false
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
  return true
}

function rustHeader() {
  return `//! Native platform functions bridged through \`sdk::plugin\` ("native" namespace).
//!
//! Call these async functions from anywhere in \`logic/src/\`.
//! Each function dispatches to its platform implementation in:
//! - iOS: \`apps/ios/App/Native/<Name>NativeModule.swift\`
//! - Android: \`apps/android/app/src/main/kotlin/app/nativemodules/<Name>NativeModule.kt\`
//! - Web: \`apps/web/src/native/<name>NativeModule.ts\`

use crate::sdk::{plugin, SdkError};
`
}

/** @param {string} snake */
function rustFunction(snake) {
  return `/// Calls the native \`${snake}\` implementation on iOS, Android, and Web.
///
/// Mock in \`cargo test\` with:
/// \`crate::sdk::plugin::install_mock_plugin("native", |method, payload| ...)\`
pub async fn ${snake}(payload_json: &str) -> Result<String, SdkError> {
    let value = plugin::invoke_raw("native", "${snake}", payload_json).await?;
    Ok(value.to_string())
}
`
}

/** @param {{ snake: string, camel: string, pascal: string }} name */
function swiftSkeleton({ snake, pascal }) {
  return `import Foundation

/// Native iOS implementation for \`logic::native::${snake}\`.
/// Auto-registered with \`LogicSdk\` by \`AppSdks\` on \`make gen\`.
nonisolated enum ${pascal}NativeModule {
    static func invoke(payloadJson: String) async -> String {
        _ = payloadJson
        // TODO: implement native iOS logic for "${snake}" and return:
        //   {"ok":true,"data":...}
        return #"{"ok":false,"code":"unimplemented","message":"Native module '${snake}' is not implemented on iOS"}"#
    }
}
`
}

/** @param {{ snake: string, camel: string, pascal: string }} name */
function kotlinSkeleton({ snake, pascal }) {
  return `package app.nativemodules

import android.content.Context

/**
 * Native Android implementation for \`logic::native::${snake}\`.
 * Auto-registered with \`LogicSdk\` by \`AppSdks\` on \`make gen\`.
 */
object ${pascal}NativeModule {
    @Suppress("UNUSED_PARAMETER")
    suspend fun invoke(context: Context, payloadJson: String): String {
        // TODO: implement native Android logic for "${snake}" and return:
        //   {"ok":true,"data":...}
        return """{"ok":false,"code":"unimplemented","message":"Native module '${snake}' is not implemented on Android"}"""
    }
}
`
}

/** @param {{ snake: string, camel: string, pascal: string }} name */
function webSkeleton({ snake, camel }) {
  return `/**
 * Native Web implementation for \`logic::native::${snake}\`.
 * Auto-registered with \`LogicSdk\` by \`generated/sdks.ts\` on \`make gen\`.
 */
export async function ${camel}NativeModule(payloadJson: string): Promise<string> {
  void payloadJson
  // TODO: implement native Web logic for "${snake}" and return:
  //   JSON.stringify({ ok: true, data: ... })
  return JSON.stringify({
    ok: false,
    code: 'unimplemented',
    message: "Native module '${snake}' is not implemented on Web",
  })
}
`
}
