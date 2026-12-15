import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { widgetsPlugin } from '../web/index.js'

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await widgetsPlugin('charge_now', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /charge_now/)
  })

  test('server rendering returns unavailable and does not throw', async () => {
    await withBrowser(undefined, async () => {
      const raw = await widgetsPlugin('update_snapshot', '{')
      const body = JSON.parse(raw)
      assert.equal(body.ok, false)
      assert.equal(body.code, 'unavailable')
      assert.equal(JSON.parse(await widgetsPlugin('get_snapshot', '{}')).code, 'unavailable')
      assert.equal(JSON.parse(await widgetsPlugin('get_timeline', '{}')).code, 'unavailable')
      assert.equal(JSON.parse(await widgetsPlugin('get_placed_widgets', '{}')).code, 'unavailable')
      assert.equal(JSON.parse(await widgetsPlugin('is_pin_widget_supported', '{}')).code, 'unavailable')
      assert.equal(JSON.parse(await widgetsPlugin('request_pin_widget', '{}')).code, 'unavailable')
      assert.equal(JSON.parse(await widgetsPlugin('take_user_interactions', '{}')).code, 'unavailable')
      assert.equal(JSON.parse(await widgetsPlugin('reload_all', '{}')).code, 'unavailable')
      assert.equal(JSON.parse(await widgetsPlugin('start', '{}')).code, 'unavailable')
      assert.equal(JSON.parse(await widgetsPlugin('post', '{}')).code, 'unavailable')
      assert.equal(JSON.parse(await widgetsPlugin('widgets_directory', '{}')).code, 'unavailable')
    })
  })

  test('a stubbed browser still cannot show a widget', async () => {
    await withBrowser({ window: {}, navigator: { userAgent: 'test' } }, async () => {
      const snapshot = JSON.parse(await widgetsPlugin('update_snapshot', JSON.stringify({
        name: 'Counter',
        props: { count: 1 },
      })))
      assert.deepEqual(snapshot, {
        ok: false,
        code: 'unavailable',
        message: 'Widgets are not available in the browser',
      })
      const timeline = JSON.parse(await widgetsPlugin('update_timeline', '{}'))
      assert.equal(timeline.ok, false)
      assert.equal(timeline.code, 'unavailable')
      const activities = JSON.parse(await widgetsPlugin('are_activities_enabled', '{}'))
      assert.equal(activities.code, 'unavailable')
    })
  })
})

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')

/**
 * @param {{ window?: object, navigator?: object } | undefined} browser
 * @param {() => Promise<void>} run
 */
async function withBrowser(browser, run) {
  if (browser) {
    Object.defineProperty(globalThis, 'window', { configurable: true, enumerable: true, writable: true, value: browser.window })
    Object.defineProperty(globalThis, 'navigator', { configurable: true, enumerable: true, writable: true, value: browser.navigator })
  } else {
    delete globalThis.window
    delete globalThis.navigator
  }
  try {
    await run()
  } finally {
    restore('window', originalWindow)
    restore('navigator', originalNavigator)
  }
}

/** @param {'window' | 'navigator'} key @param {PropertyDescriptor | undefined} descriptor */
function restore(key, descriptor) {
  if (descriptor) Object.defineProperty(globalThis, key, descriptor)
  else delete globalThis[key]
}
