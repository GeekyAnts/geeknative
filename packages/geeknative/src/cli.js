// @ts-check
import { parseArgs } from 'node:util'
import { add } from './commands/add.js'
import { addPackage, formatPackageList, listCapabilityPackages } from './commands/add-package.js'
import { build } from './commands/build.js'
import { androidAbiForCheck, check } from './commands/check.js'
import { create } from './commands/create.js'
import { doctor } from './commands/doctor.js'
import { font } from './commands/font.js'
import { gen } from './commands/gen.js'
import { importApi } from './commands/import-api.js'
import { switchLogic } from './commands/logic.js'
import { lint } from './commands/lint.js'
import { nativeModule } from './commands/native-module.js'
import { parity } from './commands/parity.js'
import { pin } from './commands/pin.js'
import { run } from './commands/run.js'
import { migrate } from './commands/migrate.js'
import { upgrade } from './commands/upgrade.js'
import { CliError, color } from './lib/log.js'
import { createParseArgsOptions } from './lib/create-schema.js'
import { parseLogicFlag, parsePlatformsFlag, readApp } from './codegen/app.js'
import { promptLogic } from './lib/logic-prompt.js'
import { promptPlatforms } from './lib/platform-prompt.js'
import { findProjectRoot, packageVersion } from './lib/project.js'

const HELP = `${color.bold('geeknative')}: one prompt, three native apps (SwiftUI, Jetpack Compose, TanStack Start)

Usage: geeknative <command>

  create <folder>      Create a project. Options: --name "My App" --id com.acme.myapp --platforms ios,android,web --logic native|shared --consistency <strict|adapted> --no-install --no-git
                       (from a geeknative checkout, --link follows the checkout instead of pinning a snapshot)
  add <platforms>      Add apps left out at create: ios, android, web (comma-separated)
  logic <native|shared> Switch product state. native keeps it in each app. shared keeps the Rust crate.
  import-api [file]    Write core/crates/services/src/api Rust from a dropped OpenAPI 3.1 document (or a directory of task files).
                       With no path, reads openapi.json or contracts/openapi.json. Then run gen.
  native-module <fn>   Scaffold a native function across iOS, Android, Web and core/crates/app/src/native/<fn>_native_module.rs, then run gen.
  packages             List capability packages in this checkout (packages/). Prefer one of these over new device code.
  add-package <crate>  Install a capability package from that list (or a path) and run gen. A crate found in packages/ is linked from disk.
  gen [ios|android|web ...] [--active] [--check]
                       Regenerate contracts and assets/. When core/ exists, also write the Android, iOS, and web bindings.
                       Naming ios or android also compiles that library (.a, .so); --active builds only the simulator or active ABI. Web's .wasm is part of a plain gen.
                       --check writes no generated source and fails if it is out of date.
  font <family>        Switch the shared typeface: a Google Fonts family ("Open Sans") or system
  build [targets]      Compile without tests. Targets: all (default), ios, android, web. iOS is the simulator, Android is one ABI, web type-checks only
  check [targets]      Verify contracts, then build and test. Targets: all (default), contracts, ios, android, web
  doctor [--fix]       Check Xcode, the Android SDK and Node; --fix installs what it can
  parity               Update spec/parity.md from feature specs and tests
  lint [platforms]     Find hardcoded text, unknown test IDs, centered titles and stale specs (or one app's code)
  run <platform>       Build and launch: ios (simulator), android (emulator or device), web (dev server), all (web plus keys)
                       (--hot enables live UI hot reload for ios, android, or all)
  dev                  Same as run all: web stays up, and keys launch iOS and Android
  pin                  Pin the project to a fresh snapshot of the geeknative checkout it came from
  upgrade              Replace framework files from this CLI; merge ones you edited. Options: --dry-run --force --no-install
  migrate              Apply/prepare project-owned migrations. Options: --dry-run --status --complete <id>
  version              Print the version
`

/** @param {string[]} argv */
export async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      ...createParseArgsOptions(),
      fix: { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      force: { type: 'boolean' },
      hot: { type: 'boolean' },
      status: { type: 'boolean' },
      complete: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      check: { type: 'boolean' },
      active: { type: 'boolean' },
    },
  })
  const [command, ...rest] = positionals

  if (values.version || command === 'version') return console.log(packageVersion())
  if (values.help || !command || command === 'help') return console.log(HELP)

  switch (command) {
    case 'create': {
      // A terminal with no flag gets the checkbox prompt. Scripts and CI keep all three.
      const platforms = values.platforms !== undefined
        ? parsePlatformsFlag(values.platforms)
        : process.stdin.isTTY
          ? await promptPlatforms()
          : undefined
      // A terminal with no flag gets one question. Scripts and CI keep each app separate.
      const logic = values.logic !== undefined
        ? parseLogicFlag(values.logic)
        : process.stdin.isTTY
          ? await promptLogic()
          : 'native'
      return create(rest[0], {
        name: values.name,
        id: values.id,
        consistency: values.consistency,
        platforms,
        logic,
        install: !values['no-install'],
        git: !values['no-git'],
        link: values.link,
      })
    }
    case 'add':
      return add(findProjectRoot(), rest)
    case 'logic':
      return switchLogic(findProjectRoot(), rest)
    case 'import-api':
      return importApi(findProjectRoot(), rest[0])
    case 'native-module':
      return void nativeModule(findProjectRoot(), rest[0])
    case 'packages':
      return void process.stdout.write(formatPackageList(listCapabilityPackages()))
    case 'add-package':
      return void addPackage(findProjectRoot(), rest[0])
    case 'gen': {
      const platforms = rest.filter((p) => ['ios', 'android', 'web'].includes(p))
      if (rest.length !== platforms.length) throw new CliError('Usage: geeknative gen [ios | android | web ...] [--active] [--check]')
      const root = findProjectRoot()
      const active = Boolean(values.active)
      const androidAbi = active && platforms.includes('android') ? androidAbiForCheck(root) : undefined
      return void gen(root, { check: values.check, platforms, active, androidAbi })
    }
    case 'font':
      return font(findProjectRoot(), rest.join(' '))
    case 'build': {
      const names = ['ios', 'android', 'web']
      if (rest.some((name) => name !== 'all' && !names.includes(name))) {
        throw new CliError('Usage: geeknative build [all | ios | android | web ...]')
      }
      return build(findProjectRoot(), rest.includes('all') ? [] : rest)
    }
    case 'check':
      return check(findProjectRoot(), rest)
    case 'doctor':
      return doctor(findProjectRoot(), { fix: values.fix })
    case 'parity':
      return parity(findProjectRoot())
    case 'lint': {
      // `lint ios` checks one app's code only; plain `lint` checks every app and the specs.
      const platforms = rest.filter((p) => ['ios', 'android', 'web'].includes(p))
      if (rest.length !== platforms.length) throw new CliError('Usage: geeknative lint [ios | android | web ...]')
      const root = findProjectRoot()
      const projectPlatforms = readApp(root).platforms
      const missing = platforms.filter((platform) => !projectPlatforms.includes(/** @type {'ios' | 'android' | 'web'} */ (platform)))
      if (missing.length) {
        throw new CliError(`${missing.join(', ')} is not in this project. contracts/app.json platforms: ${projectPlatforms.join(', ')}.`)
      }
      const ok = platforms.length
        ? lint(root, { platforms: /** @type {('ios' | 'android' | 'web')[]} */ (platforms), specs: false })
        : lint(root)
      if (!ok) process.exitCode = 1
      return
    }
    case 'pin':
      return pin(findProjectRoot(), { install: !values['no-install'] })
    case 'upgrade': {
      const result = await upgrade(findProjectRoot(), {
        dryRun: values['dry-run'],
        force: values.force,
        install: !values['no-install'],
      })
      if (result.conflicts.length) process.exitCode = 1
      return
    }
    case 'migrate':
      return void (await migrate(findProjectRoot(), {
        dryRun: values['dry-run'],
        status: values.status,
        complete: values.complete,
      }))
    case 'dev':
      return run(findProjectRoot(), 'all', { hot: values.hot })
    case 'run':
      return run(findProjectRoot(), rest[0], { hot: values.hot })
    default:
      throw new CliError(`Unknown command "${command}".\n\n${HELP}`)
  }
}
