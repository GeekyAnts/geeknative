// @ts-check
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { cacheTargetDir, withLogicCacheLock } from '../src/logic/build.js'
import { tempDir } from './helpers.js'

test('projects with the same Cargo.lock share a Cargo cache', () => {
  /** @param {string} name @param {string} [lock] */
  const write = (name, lock) => {
    const dir = path.join(tempDir(), name)
    mkdirSync(path.join(dir, 'logic'), { recursive: true })
    if (lock !== undefined) writeFileSync(path.join(dir, 'logic', 'Cargo.lock'), lock)
    return dir
  }
  const first = write('one', 'lock-v1\n')
  const second = write('two', 'lock-v1\n')
  assert.equal(cacheTargetDir(first), cacheTargetDir(second))
  assert.notEqual(cacheTargetDir(first), cacheTargetDir(write('three', 'lock-v2\n')))
  assert.notEqual(cacheTargetDir(write('bare')), cacheTargetDir(write('other')))
})

test('a shared Cargo cache is locked one build at a time', () => {
  const dir = path.join(tempDir(), 'locked')
  mkdirSync(path.join(dir, 'logic'), { recursive: true })
  writeFileSync(path.join(dir, 'logic', 'Cargo.lock'), 'lock-held\n')
  const previous = process.env.CARGO_TARGET_DIR
  delete process.env.CARGO_TARGET_DIR
  const lock = path.join(cacheTargetDir(dir), '.geeknative-cargo.lock')
  try {
    withLogicCacheLock(dir, () => {
      assert.equal(readFileSync(lock, 'utf8'), String(process.pid))
    })
    assert.equal(existsSync(lock), false)
  } finally {
    if (previous === undefined) delete process.env.CARGO_TARGET_DIR
    else process.env.CARGO_TARGET_DIR = previous
  }
})
