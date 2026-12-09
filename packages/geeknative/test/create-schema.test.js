import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { main } from '../src/cli.js'
import {
  buildCreateCommand,
  CLI_DEFAULT_ID_DOMAIN,
  CONSISTENCY_LEVELS,
  CREATE_OPTIONS_SCHEMA,
  createConfigValid,
  createParseArgsOptions,
  DEFAULT_CREATE_CONFIG,
  derivedIdentity,
  LOGIC_MODES,
  PLATFORM_IDS,
  RUNNER_MODES,
  validateCreateConfig,
} from '../src/lib/create-schema.js'
import { readJson, tempDir } from './helpers.js'

/**
 * Splits a single-line shell command produced by buildCreateCommand into argv tokens.
 * @param {string} line
 * @returns {string[]}
 */
function splitShellTokens(line) {
  /** @type {string[]} */
  const tokens = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '\\' && inQuotes && i + 1 < line.length) {
      current += line[++i]
    } else if (ch === '"') {
      inQuotes = !inQuotes
    } else if (/\s/.test(ch) && !inQuotes) {
      if (current) {
        tokens.push(current)
        current = ''
      }
    } else {
      current += ch
    }
  }
  if (current) tokens.push(current)
  return tokens
}

test('createParseArgsOptions exposes every schema option to cli.js parseArgs', () => {
  const options = createParseArgsOptions()
  for (const entry of CREATE_OPTIONS_SCHEMA) {
    assert.deepEqual(options[entry.parseArgsKey], { type: entry.parseArgsType })
  }
})

test('derivedIdentity handles standard folders, nested paths, and numeric-leading slugs', () => {
  assert.deepEqual(derivedIdentity('my-app'), {
    slug: 'my-app',
    name: 'My App',
    id: 'com.acme.myapp',
  })
  assert.deepEqual(derivedIdentity('projects/wander-notes', { idDomain: CLI_DEFAULT_ID_DOMAIN }), {
    slug: 'wander-notes',
    name: 'Wander Notes',
    id: 'com.example.wandernotes',
  })
  const numeric = derivedIdentity('2048-puzzle')
  assert.equal(numeric.slug, '2048-puzzle')
  assert.equal(numeric.name, '2048 Puzzle')
  assert.equal(numeric.id, 'com.acme.app2048puzzle')
  assert.equal(
    createConfigValid(validateCreateConfig({ ...DEFAULT_CREATE_CONFIG, folder: '2048-puzzle', name: numeric.name, id: numeric.id })),
    true,
  )
})

test('validateCreateConfig catches invalid folders, display names, app IDs, and empty platforms', () => {
  assert.match(validateCreateConfig({ ...DEFAULT_CREATE_CONFIG, folder: '   ' }).folder ?? '', /Enter a project folder/)
  assert.match(validateCreateConfig({ ...DEFAULT_CREATE_CONFIG, folder: 'my app' }).folder ?? '', /spaces/)
  assert.match(validateCreateConfig({ ...DEFAULT_CREATE_CONFIG, folder: '-bad' }).folder ?? '', /hyphen/)
  assert.match(validateCreateConfig({ ...DEFAULT_CREATE_CONFIG, folder: '../escape' }).folder ?? '', /\.\./)

  assert.match(validateCreateConfig({ ...DEFAULT_CREATE_CONFIG, name: '' }).name ?? '', /Enter a display name/)
  assert.match(validateCreateConfig({ ...DEFAULT_CREATE_CONFIG, name: 'Bad $Name' }).name ?? '', /"\$"/)
  assert.match(validateCreateConfig({ ...DEFAULT_CREATE_CONFIG, name: 'Bad // Name' }).name ?? '', /"\/\/"/)

  assert.match(validateCreateConfig({ ...DEFAULT_CREATE_CONFIG, id: 'com.acme.my-app' }).id ?? '', /hyphens/)
  assert.match(validateCreateConfig({ ...DEFAULT_CREATE_CONFIG, id: 'singleword' }).id ?? '', /two dot-separated/)
  assert.match(validateCreateConfig({ ...DEFAULT_CREATE_CONFIG, id: 'com.123.app' }).id ?? '', /start with a letter/)

  assert.match(validateCreateConfig({ ...DEFAULT_CREATE_CONFIG, platforms: [] }).platforms ?? '', /at least one platform/)
})

test('buildCreateCommand covers all platform subsets, logic modes, consistency levels, runners, and setup flags', () => {
  /** @type {import('../src/lib/create-schema.js').PlatformId[][]} */
  const subsets = [
    ['ios'],
    ['android'],
    ['web'],
    ['ios', 'android'],
    ['ios', 'web'],
    ['android', 'web'],
    ['ios', 'android', 'web'],
  ]

  for (const platforms of subsets) {
    for (const logic of LOGIC_MODES) {
      for (const consistency of CONSISTENCY_LEVELS) {
        for (const runner of RUNNER_MODES) {
          const config = {
            folder: 'acme-app',
            name: 'Acme App',
            id: 'com.acme.acmeapp',
            platforms,
            logic,
            consistency,
            runner,
            install: logic === 'native',
            git: consistency === 'adapted',
          }
          assert.equal(createConfigValid(validateCreateConfig(config)), true)

          const built = buildCreateCommand(config)
          if (runner === 'npm') {
            assert.match(built.line, /^npm create geeknative@latest acme-app -- /)
            const tokens = splitShellTokens(built.line)
            const sepIndex = tokens.indexOf('--')
            assert.equal(sepIndex, 4)
            const forwarded = [tokens[3], ...tokens.slice(sepIndex + 1)]
            assert.deepEqual(forwarded, built.args)
          } else {
            assert.match(built.line, /^npx geeknative@latest create acme-app /)
            const tokens = splitShellTokens(built.line)
            assert.deepEqual(tokens.slice(3), built.args)
          }

          assert.ok(built.line.includes(`--platforms ${platforms.join(',')}`))
          assert.ok(built.line.includes(`--logic ${logic}`))
          assert.ok(built.line.includes(`--consistency ${consistency}`))
          assert.equal(built.line.includes('--no-install'), !config.install)
          assert.equal(built.line.includes('--no-git'), !config.git)
        }
      }
    }
  }
})

test('buildCreateCommand marks modified flags accurately and quotes names with spaces or quotes', () => {
  const stock = buildCreateCommand(DEFAULT_CREATE_CONFIG)
  assert.equal(stock.flags.filter((f) => f.isModified).length, 0)

  const custom = buildCreateCommand({
    folder: 'field-notes',
    name: 'Field "Pro" Notes',
    id: 'io.geeknative.fieldnotes',
    platforms: ['web', 'ios'],
    logic: 'shared',
    consistency: 'strict',
    runner: 'npx',
    install: false,
    git: false,
  })
  assert.ok(custom.line.includes('--platforms ios,web'), 'platforms are emitted in canonical order')
  assert.ok(custom.line.includes('--name "Field \\"Pro\\" Notes"'))
  assert.equal(custom.flags.every((f) => f.isModified), true)
})

test('CLI round-trip: generated web builder command executes through cli.js main() and writes matching project', async () => {
  const parent = tempDir()
  const target = path.join(parent, 'builder-roundtrip')

  const built = buildCreateCommand({
    folder: 'builder-roundtrip',
    name: 'Builder Roundtrip',
    id: 'com.acme.roundtrip',
    platforms: ['ios', 'web'],
    logic: 'native',
    consistency: 'strict',
    runner: 'npm',
    install: false,
    git: false,
  })

  // Replace relative folder with temp path and pass --link to avoid packing a tarball in tests.
  const cliArgs = ['create', target, ...built.args.slice(1), '--link']
  await main(cliArgs)

  const app = readJson(path.join(target, 'contracts', 'app.json'))
  assert.equal(app.name, 'Builder Roundtrip')
  assert.equal(app.id, 'com.acme.roundtrip')
  assert.deepEqual(app.platforms, ['ios', 'web'])
  assert.equal(app.logic, 'native')
  assert.equal(app.consistency, 'strict')

  assert.ok(existsSync(path.join(target, 'apps', 'ios')))
  assert.ok(existsSync(path.join(target, 'apps', 'web')))
  assert.ok(!existsSync(path.join(target, 'apps', 'android')))
  assert.ok(!existsSync(path.join(target, 'logic')))
  assert.ok(existsSync(path.join(target, '.claude', 'agents', 'ios-engineer.md')))
  assert.ok(existsSync(path.join(target, '.claude', 'agents', 'web-engineer.md')))
  assert.ok(!existsSync(path.join(target, '.claude', 'agents', 'android-engineer.md')))
})
