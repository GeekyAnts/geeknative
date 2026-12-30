import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { classifyEnv, dotenvForChild, mergeEnvMaps, parseEnv, readEnvFile, readProjectEnv, requestedEnvironment } from '../src/lib/env.js'
import { CliError } from '../src/lib/log.js'
import { tempDir } from './helpers.js'

test('parseEnv reads KEY=value lines, skipping blanks and comments', () => {
  assert.deepEqual(parseEnv('# a comment\n\nMAPS_API_KEY=abc123\nOTHER=x=y\n'), { MAPS_API_KEY: 'abc123', OTHER: 'x=y' })
})

test('parseEnv accepts an export prefix and Windows line endings', () => {
  assert.deepEqual(parseEnv('export A=1\r\nB=2\r\n'), { A: '1', B: '2' })
})

test('parseEnv handles quotes', () => {
  const env = parseEnv(`DOUBLE="a \\"b\\" \\n c"\nSINGLE='no \\n escapes'\nHASH="a # b"\n`)
  assert.equal(env.DOUBLE, 'a "b" \n c')
  assert.equal(env.SINGLE, 'no \\n escapes')
  assert.equal(env.HASH, 'a # b', 'a # inside quotes is not a comment')
})

test('parseEnv drops a trailing comment on unquoted values only', () => {
  assert.deepEqual(parseEnv('A=value # note\nB=a#b\n'), { A: 'value', B: 'a#b' })
})

test('parseEnv lets a later key win', () => {
  assert.deepEqual(parseEnv('A=1\nA=2\n'), { A: '2' })
})

test('parseEnv names the line of a malformed entry', () => {
  assert.throws(
    () => parseEnv('A=1\nnot a pair\n'),
    (error) => error instanceof CliError && /\.env line 2 is not KEY=value/.test(error.message),
  )
})

test('readEnvFile returns null when there is no .env', () => {
  const dir = tempDir()
  assert.equal(readEnvFile(dir), null)
  writeFileSync(path.join(dir, '.env'), 'A=1\n')
  assert.deepEqual(readEnvFile(dir), { A: '1' })
})

/** Runs `body` with GEEKNATIVE_ENV (or any variable) set, restoring it afterwards. */
function withEnv(name, value, body) {
  const before = process.env[name]
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
  try {
    body()
  } finally {
    if (before === undefined) delete process.env[name]
    else process.env[name] = before
  }
}

test('dotenvForChild passes .env entries but lets the real environment win', () => {
  const dir = tempDir()
  writeFileSync(path.join(dir, '.env'), 'GN_TEST_FROM_FILE=file\nGN_TEST_BOTH=file\n')
  withEnv('GN_TEST_BOTH', 'shell', () => {
    assert.deepEqual(dotenvForChild(dir), { GN_TEST_FROM_FILE: 'file' })
  })
  assert.deepEqual(dotenvForChild(tempDir()), {}, 'no .env, nothing to pass')
})

test('requestedEnvironment returns the declared environment, or undefined when unset', () => {
  const declared = ['development', 'staging', 'production']
  withEnv('GEEKNATIVE_ENV', undefined, () => assert.equal(requestedEnvironment(declared), undefined))
  withEnv('GEEKNATIVE_ENV', 'staging', () => assert.equal(requestedEnvironment(declared), 'staging'))
})

test('classifyEnv splits public keys per environment and leaves other keys as secrets', () => {
  const classified = classifyEnv({
    GEEKNATIVE_PUBLIC_API_BASE_URL__development: 'http://localhost:8080',
    GEEKNATIVE_PUBLIC_API_BASE_URL__staging: 'https://staging.example.com',
    GEEKNATIVE_PUBLIC_API_BASE_URL__production: 'https://api.example.com',
    GEEKNATIVE_PUBLIC_REALTIME_ENABLED__development: 'false',
    GEEKNATIVE_PUBLIC_REALTIME_ENABLED__staging: 'true',
    GEEKNATIVE_PUBLIC_REALTIME_ENABLED__production: 'false',
    GEEKNATIVE_PUBLIC_PAGE_SIZE__development: '10',
    GEEKNATIVE_PUBLIC_PAGE_SIZE__staging: '20',
    GEEKNATIVE_PUBLIC_PAGE_SIZE__production: '20',
    MAPS_API_KEY: 'secret',
  })
  assert.deepEqual(classified.environments, ['development', 'staging', 'production'])
  assert.equal(classified.values.apiBaseUrl.type, 'url')
  assert.equal(classified.values.apiBaseUrl.perEnv.development, 'http://localhost:8080')
  assert.equal(classified.values.realtimeEnabled.type, 'boolean')
  assert.equal(classified.values.realtimeEnabled.perEnv.staging, true)
  assert.equal(classified.values.pageSize.type, 'int')
  assert.equal(classified.values.pageSize.perEnv.development, 10)
  assert.deepEqual(classified.secrets, { mapsApiKey: { envKey: 'MAPS_API_KEY' } })
  assert.deepEqual(classified.secretValues, { mapsApiKey: 'secret' })
  assert.deepEqual(classified.warnings, [])
})

test('classifyEnv keeps development, staging, and production when nothing is declared', () => {
  const classified = classifyEnv({})
  assert.deepEqual(classified.environments, ['development', 'staging', 'production'])
  assert.deepEqual(classified.values, {})
  assert.deepEqual(classified.secrets, {})
})

test('classifyEnv adds an extra environment only when every public value defines it', () => {
  const entries = {
    GEEKNATIVE_PUBLIC_API_BASE_URL__development: 'http://localhost:8080',
    GEEKNATIVE_PUBLIC_API_BASE_URL__staging: 'https://staging.example.com',
    GEEKNATIVE_PUBLIC_API_BASE_URL__production: 'https://api.example.com',
    GEEKNATIVE_PUBLIC_API_BASE_URL__qa: 'https://qa.example.com',
  }
  assert.deepEqual(classifyEnv(entries).environments, ['development', 'staging', 'production', 'qa'])
  assert.throws(
    () => classifyEnv({ ...entries, GEEKNATIVE_PUBLIC_TITLE__development: 'Dev', GEEKNATIVE_PUBLIC_TITLE__staging: 'Stage', GEEKNATIVE_PUBLIC_TITLE__production: 'Prod' }),
    (error) => error instanceof CliError && /GEEKNATIVE_PUBLIC_TITLE is missing a value for "qa"/.test(error.message),
  )
})

test('classifyEnv rejects a public key that cannot be split, a reserved switch, and mixed types', () => {
  assert.throws(
    () => classifyEnv({ GEEKNATIVE_PUBLIC_API_BASE_URL_DEVELOPMENT: 'http://localhost:8080' }),
    (error) => error instanceof CliError && /GEEKNATIVE_PUBLIC_API_BASE_URL__development/.test(error.message),
  )
  assert.throws(
    () => classifyEnv({ GEEKNATIVE_ENV: 'staging' }),
    (error) => error instanceof CliError && /reserved/.test(error.message),
  )
  assert.throws(
    () =>
      classifyEnv({
        GEEKNATIVE_PUBLIC_API_BASE_URL__development: 'localhost:8080',
        GEEKNATIVE_PUBLIC_API_BASE_URL__staging: 'https://staging.example.com',
        GEEKNATIVE_PUBLIC_API_BASE_URL__production: 'https://api.example.com',
      }),
    (error) => error instanceof CliError && /mixed types/.test(error.message),
  )
})

test('classifyEnv warns when a secret is empty, and names a missing .env', () => {
  const withFile = classifyEnv({ MAPS_API_KEY: '' }, { hasEnvFile: true })
  assert.match(withFile.warnings[0], /\.env lacks MAPS_API_KEY/)
  const withoutFile = classifyEnv({ MAPS_API_KEY: '' }, { hasEnvFile: false })
  assert.match(withoutFile.warnings[0], /\.env is missing: MAPS_API_KEY is empty/)
})

test('classifyEnv warns when a public value is empty, and names a missing .env', () => {
  const entries = {
    GEEKNATIVE_PUBLIC_TITLE__development: '',
    GEEKNATIVE_PUBLIC_TITLE__staging: '',
    GEEKNATIVE_PUBLIC_TITLE__production: '',
  }
  const withFile = classifyEnv(entries, { hasEnvFile: true })
  assert.equal(withFile.values.title.perEnv.development, '')
  assert.match(withFile.warnings[0], /\.env lacks GEEKNATIVE_PUBLIC_TITLE__development/)
  assert.match(withFile.warnings[0], /empty in AppConfig/)
  const withoutFile = classifyEnv(entries, { hasEnvFile: false })
  assert.match(withoutFile.warnings[0], /\.env is missing: GEEKNATIVE_PUBLIC_TITLE__development/)
  assert.match(withoutFile.warnings[0], /Copy \.env\.example to \.env and fill it in/)
})

test('mergeEnvMaps lets .env override a blank .env.example', () => {
  assert.deepEqual(
    mergeEnvMaps(
      { MAPS_API_KEY: '', GEEKNATIVE_PUBLIC_TITLE__development: '' },
      { MAPS_API_KEY: 'secret', GEEKNATIVE_PUBLIC_TITLE__development: 'Live' },
    ),
    {
      MAPS_API_KEY: 'secret',
      GEEKNATIVE_PUBLIC_TITLE__development: 'Live',
    },
  )
})

test('readProjectEnv reads the example first and lets .env override it', () => {
  const dir = tempDir()
  writeFileSync(
    path.join(dir, '.env.example'),
    'GEEKNATIVE_PUBLIC_TITLE__development=\nGEEKNATIVE_PUBLIC_TITLE__staging=\nGEEKNATIVE_PUBLIC_TITLE__production=\nMAPS_API_KEY=\n',
  )
  writeFileSync(
    path.join(dir, '.env'),
    'GEEKNATIVE_PUBLIC_TITLE__development=Live\nGEEKNATIVE_PUBLIC_TITLE__staging=Live\nGEEKNATIVE_PUBLIC_TITLE__production=Live\nMAPS_API_KEY=secret\n',
  )
  const classified = readProjectEnv(dir)
  assert.equal(classified.values.title.perEnv.development, 'Live')
  assert.equal(classified.secretValues.mapsApiKey, 'secret')
  assert.deepEqual(classified.warnings, [])
})

test('requestedEnvironment rejects a name the contract does not declare', () => {
  withEnv('GEEKNATIVE_ENV', 'qa', () => {
    assert.throws(
      () => requestedEnvironment(['development', 'production']),
      (error) => error instanceof CliError && /GEEKNATIVE_ENV is "qa"\. \.env declares: development, production\./.test(error.message),
    )
  })
})
