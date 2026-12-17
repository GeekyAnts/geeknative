import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatPlatformList } from '../src/lib/platform-prompt.js'

test('formatPlatformList joins one, two, or three names', () => {
  assert.equal(formatPlatformList(['web']), 'web')
  assert.equal(formatPlatformList(['ios', 'android']), 'iOS and Android')
  assert.equal(formatPlatformList(['ios', 'android', 'web']), 'iOS, Android and web')
})
