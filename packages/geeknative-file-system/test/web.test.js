import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { fileSystemPlugin } from '../web/index.js'

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = await call('reboot', {})
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /reboot/)
  })

  test('files and directories round-trip inside document and cache', async () => {
    const paths = (await call('get_paths', {})).data
    assert.equal(paths.bundle, null)
    assert.match(paths.document, /^file:\/\//)
    assert.match(paths.cache, /^file:\/\//)
    const space = await call('get_disk_space', {})
    assert.equal(space.ok, true)
    assert.equal(space.data.available, null)
    assert.equal(space.data.total, null)

    const directory = `${paths.document}/suite/notes/drafts`
    assert.equal((await call('directory_create', { uri: directory, overwrite: false, intermediates: true })).ok, true)
    const file = `${directory}/hello.txt`
    assert.equal((await call('file_create', { uri: file, overwrite: false, intermediates: false })).ok, true)
    assert.equal((await call('file_create', { uri: file, overwrite: false, intermediates: false })).code, 'already_exists')
    assert.equal((await call('file_write', { uri: file, text: 'Hello' })).ok, true)
    assert.equal((await call('file_read_text', { uri: file })).data, 'Hello')

    const binary = `${directory}/bin.dat`
    const encoded = Buffer.from([0, 255, 10]).toString('base64')
    assert.equal((await call('file_create', { uri: binary, overwrite: false, intermediates: false })).ok, true)
    assert.equal((await call('file_write', { uri: binary, base64: encoded })).ok, true)
    assert.equal((await call('file_read_bytes', { uri: binary })).data, encoded)
    assert.equal((await call('file_write', { uri: binary, text: 'Hello', base64: encoded })).code, 'invalid_argument')

    const nested = `${paths.document}/suite/made/deep.txt`
    assert.equal((await call('file_create', { uri: nested, overwrite: false, intermediates: true })).ok, true)

    const listed = (await call('directory_list', { uri: directory })).data
    assert.deepEqual(
      listed.map((entry) => entry.name),
      ['bin.dat', 'hello.txt'],
    )
    assert.deepEqual(
      listed.map((entry) => entry.kind),
      ['file', 'file'],
    )

    const details = (await call('file_info', { uri: file, md5: true })).data
    assert.equal(details.exists, true)
    assert.equal(details.size, 5)
    assert.equal(details.md5, '8b1a9953c4611296a827abf8c47804d7')
    assert.equal(typeof details.modification_time, 'number')
    assert.equal((await call('file_info', { uri: file, md5: false })).data.md5, null)
    assert.equal((await call('file_info', { uri: directory })).code, 'not_a_file')
    assert.equal((await call('directory_info', { uri: file })).code, 'not_a_directory')
    assert.equal((await call('file_info', { uri: `${directory}/missing.txt` })).data.exists, false)

    const copied = `${directory}/hello-copy.txt`
    assert.equal((await call('file_copy', { from: file, to: copied })).ok, true)
    assert.equal((await call('file_read_text', { uri: copied })).data, 'Hello')
    assert.equal((await call('file_copy', { from: file, to: copied })).code, 'already_exists')
    assert.equal((await call('file_rename', { uri: copied, name: 'renamed.txt' })).ok, true)
    assert.equal((await call('file_read_text', { uri: `${directory}/renamed.txt` })).data, 'Hello')
    assert.equal((await call('file_read_text', { uri: copied })).code, 'not_found')

    const moved = `${paths.cache}/moved.txt`
    assert.equal((await call('file_move', { from: file, to: moved })).ok, true)
    assert.equal((await call('file_read_text', { uri: moved })).data, 'Hello')
    assert.equal((await call('file_read_text', { uri: file })).code, 'not_found')

    const folder = `${paths.document}/suite/folder`
    assert.equal((await call('directory_create', { uri: folder, overwrite: false, intermediates: true })).ok, true)
    const inside = `${folder}/inside.txt`
    assert.equal((await call('file_create', { uri: inside, overwrite: false, intermediates: false })).ok, true)
    assert.equal((await call('file_write', { uri: inside, text: 'inside' })).ok, true)
    const folderCopy = `${paths.document}/suite/folder-copy`
    assert.equal((await call('directory_copy', { from: folder, to: folderCopy })).ok, true)
    assert.equal((await call('file_read_text', { uri: `${folderCopy}/inside.txt` })).data, 'inside')
    assert.equal((await call('directory_delete', { uri: folder })).ok, true)
    assert.equal((await call('directory_list', { uri: folder })).code, 'not_found')
    assert.equal((await call('file_read_text', { uri: `${folderCopy}/inside.txt` })).data, 'inside')

    assert.equal((await call('file_delete', { uri: `${directory}/missing.txt` })).code, 'not_found')
    assert.equal((await call('file_delete', { uri: directory })).code, 'not_a_file')
    assert.equal((await call('file_create', { uri: `${paths.document}/../../outside.txt`, overwrite: false, intermediates: true })).code, 'path_escapes_root')
  })
})

/** @param {string} method @param {Record<string, unknown>} payload */
async function call(method, payload) {
  return JSON.parse(await fileSystemPlugin(method, JSON.stringify(payload)))
}
