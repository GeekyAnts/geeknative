import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { CliError } from '../src/lib/log.js'
import { templateDir } from '../src/lib/project.js'
import { checkCoreLayout } from '../src/logic/layout-check.js'

test('the template workspace keeps the crate edges', () => {
  checkCoreLayout(templateDir())
})

test('a module that depends on another module fails the layout check', () => {
  const root = path.join(tmpdir(), `geeknative-layout-${Date.now()}`)
  const notes = path.join(root, 'core', 'crates', 'modules', 'notes')
  mkdirSync(notes, { recursive: true })
  writeFileSync(
    path.join(notes, 'Cargo.toml'),
    '[package]\nname = "notes"\nversion = "0.1.0"\n\n[dependencies]\nsettings = { path = "../settings" }\n',
  )
  assert.throws(
    () => checkCoreLayout(root),
    (error) => error instanceof CliError && /Modules never import each other/.test(error.message),
  )
})

test('services may depend on geeknative-sdk-core', () => {
  const root = path.join(tmpdir(), `geeknative-layout-sdk-${Date.now()}`)
  const services = path.join(root, 'core', 'crates', 'services')
  mkdirSync(services, { recursive: true })
  mkdirSync(path.join(root, 'core', 'crates', 'shared'), { recursive: true })
  mkdirSync(path.join(root, 'core', 'crates', 'platform'), { recursive: true })
  writeFileSync(path.join(root, 'core', 'crates', 'shared', 'Cargo.toml'), '[package]\nname = "shared"\nversion = "0.1.0"\n')
  writeFileSync(
    path.join(root, 'core', 'crates', 'platform', 'Cargo.toml'),
    '[package]\nname = "platform"\nversion = "0.1.0"\n\n[dependencies]\nshared = { path = "../shared" }\n',
  )
  writeFileSync(
    path.join(services, 'Cargo.toml'),
    '[package]\nname = "services"\nversion = "0.1.0"\n\n[dependencies]\ngeeknative-sdk-core = { version = "0.1.0", path = "../../../../packages/geeknative/logic/sdk-core" }\nshared = { path = "../shared" }\nplatform = { path = "../platform" }\n',
  )
  checkCoreLayout(root)
})

test('bindings that depend on services fail the layout check', () => {
  const root = path.join(tmpdir(), `geeknative-layout-bind-${Date.now()}`)
  const ffi = path.join(root, 'core', 'bindings', 'ffi')
  mkdirSync(ffi, { recursive: true })
  writeFileSync(
    path.join(ffi, 'Cargo.toml'),
    '[package]\nname = "logic-ffi"\nversion = "0.1.0"\n\n[dependencies]\nservices = { path = "../../crates/services" }\n',
  )
  assert.throws(
    () => checkCoreLayout(root),
    (error) => error instanceof CliError && /bindings depend only on app/.test(error.message),
  )
})
