import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { sqlitePlugin } from '../web/index.js'

const schema = `CREATE TABLE test (id INTEGER PRIMARY KEY NOT NULL, value TEXT NOT NULL, intValue INTEGER);
CREATE TABLE extra (id INTEGER);`

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = await call('not_a_method', {})
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /not_a_method/)
  })

  test('run before open is database_not_open', async () => {
    const database = 'not-open.db'
    await reset(database)
    const body = await call('run', { database, source: 'SELECT 1', params: [] })
    assert.equal(body.ok, false)
    assert.equal(body.code, 'database_not_open')
  })

  test('a name containing .. is invalid_database_name', async () => {
    const body = await call('open', { database: '../secret.db' })
    assert.equal(body.ok, false)
    assert.equal(body.code, 'invalid_database_name')
  })

  test('exec, run, and get return bound rows', async () => {
    const database = 'crud.db'
    await reset(database)
    assert.equal((await call('open', { database })).ok, true)
    assert.equal((await call('open', { database })).ok, true)
    assert.equal((await call('exec', { database, source: schema })).ok, true)

    const inserted = await call('run', {
      database,
      source: 'INSERT INTO test (value, intValue) VALUES (?, ?)',
      params: ['aaa', 100],
    })
    assert.equal(inserted.ok, true)
    assert.equal(inserted.data.last_insert_row_id, 1)
    assert.equal(inserted.data.changes, 1)

    const first = await call('get_first', {
      database,
      source: 'SELECT value, intValue FROM test WHERE value = ?',
      params: ['aaa'],
    })
    assert.equal(first.data.value, 'aaa')
    assert.equal(first.data.intValue, 100)

    const named = await call('run', {
      database,
      source: 'INSERT INTO test (value, intValue) VALUES ($value, $intValue)',
      params: { $value: 'bbb', $intValue: 200 },
    })
    assert.equal(named.data.changes, 1)

    const all = await call('get_all', {
      database,
      source: 'SELECT value, intValue FROM test ORDER BY id',
      params: [],
    })
    assert.equal(all.data.length, 2)
    assert.equal(all.data[0].value, 'aaa')
    assert.equal(all.data[0].intValue, 100)
    assert.equal(all.data[1].value, 'bbb')
    assert.equal(all.data[1].intValue, 200)
    await reset(database)
  })

  test('rollback drops the insert and commit keeps it', async () => {
    const database = 'tx.db'
    await reset(database)
    await call('open', { database })
    await call('exec', { database, source: schema })

    await call('begin', { database })
    await call('run', {
      database,
      source: 'INSERT INTO test (value, intValue) VALUES (?, ?)',
      params: ['temp', 1],
    })
    await call('rollback', { database })
    const rolled = await call('get_all', { database, source: 'SELECT value FROM test', params: [] })
    assert.deepEqual(rolled.data, [])

    await call('begin', { database })
    await call('run', {
      database,
      source: 'INSERT INTO test (value, intValue) VALUES (?, ?)',
      params: ['kept', 2],
    })
    await call('commit', { database })
    const kept = await call('get_all', { database, source: 'SELECT value FROM test', params: [] })
    assert.deepEqual(kept.data, [{ value: 'kept' }])
    await reset(database)
  })

  test('prepare, execute, and finalize reuse a statement', async () => {
    const database = 'stmt.db'
    await reset(database)
    await call('open', { database })
    await call('exec', { database, source: schema })
    const prepared = await call('prepare', {
      database,
      source: 'INSERT INTO test (value, intValue) VALUES (?, ?)',
    })
    assert.equal(typeof prepared.data.statement, 'string')
    const first = await call('execute', { statement: prepared.data.statement, params: ['p1', 1] })
    const second = await call('execute', { statement: prepared.data.statement, params: ['p2', 2] })
    assert.equal(first.data.changes, 1)
    assert.equal(second.data.last_insert_row_id, first.data.last_insert_row_id + 1)
    assert.equal((await call('finalize', { statement: prepared.data.statement })).ok, true)
    const rows = await call('get_all', {
      database,
      source: 'SELECT value FROM test ORDER BY id',
      params: [],
    })
    assert.deepEqual(rows.data, [{ value: 'p1' }, { value: 'p2' }])
    await reset(database)
  })

  test('close keeps the file and delete_database removes it', async () => {
    const database = 'persist.db'
    await reset(database)
    await call('open', { database })
    await call('exec', { database, source: schema })
    await call('run', {
      database,
      source: 'INSERT INTO test (value, intValue) VALUES (?, ?)',
      params: ['aaa', 100],
    })
    assert.equal((await call('close', { database })).ok, true)
    assert.equal((await call('open', { database })).ok, true)
    const row = await call('get_first', { database, source: 'SELECT value FROM test', params: [] })
    assert.equal(row.data.value, 'aaa')

    assert.equal((await call('delete_database', { database })).ok, true)
    assert.equal((await call('open', { database })).ok, true)
    const gone = await call('get_first', {
      database,
      source: "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'test'",
      params: [],
    })
    assert.equal(gone.data, null)
    await reset(database)
  })
})

/** @param {string} method @param {Record<string, unknown>} payload */
async function call(method, payload) {
  return JSON.parse(await sqlitePlugin(method, JSON.stringify(payload)))
}

/** @param {string} database */
async function reset(database) {
  const body = await call('delete_database', { database })
  assert.equal(body.ok, true, body.message)
}
