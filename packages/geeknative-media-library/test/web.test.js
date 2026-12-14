import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { mediaLibraryPlugin } from '../web/index.js'

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await mediaLibraryPlugin('crop', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
  })

  test('server rendering denies permission and has no library', async () => {
    const permission = JSON.parse(await mediaLibraryPlugin('get_permission', '{}'))
    assert.equal(permission.data, 'denied')
    const assets = JSON.parse(await mediaLibraryPlugin('get_assets', '{}'))
    assert.equal(assets.ok, false)
    assert.equal(assets.code, 'unavailable')
    const created = JSON.parse(await mediaLibraryPlugin('create_asset', JSON.stringify({ local_uri: 'file:///a.jpg' })))
    assert.equal(created.code, 'unavailable')
  })

  test('a document can download a file and cannot list the library', async () => {
    /** @type {{ href: string, download: string, clicked: boolean }} */
    let link
    await withDocument((element) => {
      link = element
    }, async () => {
      const permission = JSON.parse(await mediaLibraryPlugin('request_permission', '{}'))
      assert.equal(permission.data, 'granted')
      const listed = JSON.parse(await mediaLibraryPlugin('get_albums', '{}'))
      assert.equal(listed.code, 'unavailable')
      const created = JSON.parse(await mediaLibraryPlugin('create_asset', JSON.stringify({ local_uri: 'blob:shot.mp4' })))
      assert.equal(created.ok, true)
      assert.equal(created.data.filename, 'shot.mp4')
      assert.equal(created.data.media_type, 'video')
      assert.equal(link.href, 'blob:shot.mp4')
      assert.equal(link.download, 'shot.mp4')
      assert.equal(link.clicked, true)
    })
  })
})

/**
 * @param {(link: { href: string, download: string, clicked: boolean }) => void} capture
 * @param {() => Promise<void>} run
 */
async function withDocument(capture, run) {
  const previousDocument = globalThis.document
  globalThis.document = /** @type {any} */ ({
    createElement() {
      const link = { href: '', download: '', clicked: false, click() { this.clicked = true } }
      capture(link)
      return link
    },
  })
  try {
    await run()
  } finally {
    globalThis.document = previousDocument
  }
}
