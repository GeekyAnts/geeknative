import { expect, test } from 'vitest'
import { formatGreeting } from '#/generated/logic/logic.js'

test('formatGreeting includes the name', () => {
  expect(formatGreeting('Ada')).toBe('Hello, Ada')
})
