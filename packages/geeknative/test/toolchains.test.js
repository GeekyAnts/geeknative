import assert from 'node:assert/strict'
import { test } from 'node:test'
import { abiFromAvdConfig, chooseSimulator, firstOnlineDevice } from '../src/lib/toolchains.js'
import { nativeTargetsFor } from '../src/logic/build.js'

const list = {
  devices: {
    'com.apple.CoreSimulator.SimRuntime.iOS-26-5': [
      { udid: 'old-booted', name: 'iPhone 17 Pro', state: 'Booted', isAvailable: true },
    ],
    'com.apple.CoreSimulator.SimRuntime.iOS-27-0': [
      { udid: 'new-1', name: 'iPhone 18 Pro', state: 'Shutdown', isAvailable: true },
      { udid: 'new-2', name: 'iPhone 18', state: 'Shutdown', isAvailable: true },
      { udid: 'ipad', name: 'iPad Pro', state: 'Booted', isAvailable: true },
    ],
    'com.apple.CoreSimulator.SimRuntime.watchOS-12-0': [{ udid: 'watch', name: 'Apple Watch', state: 'Booted' }],
  },
}

test('simulator: always the newest iOS runtime, even when an older iPhone is booted', () => {
  assert.equal(chooseSimulator(list)?.udid, 'new-1')
})

test('simulator: a booted iPhone on the newest runtime wins the tie', () => {
  const booted = structuredClone(list)
  booted.devices['com.apple.CoreSimulator.SimRuntime.iOS-27-0'][1].state = 'Booted'
  assert.equal(chooseSimulator(booted)?.udid, 'new-2')
})

test('simulator: GEEKNATIVE_IOS_SIMULATOR picks by name or UDID', () => {
  assert.equal(chooseSimulator(list, 'iPhone 17 Pro')?.udid, 'old-booted')
  assert.equal(chooseSimulator(list, 'new-2')?.name, 'iPhone 18')
  assert.equal(chooseSimulator(list, 'Missing Phone'), null)
})

test('simulator: none without an iPhone', () => {
  assert.equal(chooseSimulator({ devices: {} }), null)
})

test('android ABI comes from the device list or an AVD config', () => {
  assert.equal(firstOnlineDevice('List of devices attached\nemulator-5554\tdevice\n'), 'emulator-5554')
  assert.equal(firstOnlineDevice('List of devices attached\nemulator-5554\toffline\n'), null)
  assert.equal(abiFromAvdConfig('hw.cpu.arch=arm64\nabi.type=arm64-v8a\n'), 'arm64-v8a')
  assert.equal(abiFromAvdConfig('abi.type=x86_64\n'), 'x86_64')
  assert.equal(abiFromAvdConfig('abi.type=riscv64\n'), null)
})

test('a launch or a check compiles one native slice and a full gen compiles every slice', () => {
  assert.deepEqual(nativeTargetsFor('ios', { active: true }), ['simulator'])
  assert.deepEqual(nativeTargetsFor('ios'), ['device', 'simulator'])
  assert.deepEqual(nativeTargetsFor('android', { active: true, androidAbi: 'x86_64' }), ['x86_64'])
  assert.deepEqual(nativeTargetsFor('android'), ['arm64-v8a', 'armeabi-v7a', 'x86_64'])
  assert.throws(() => nativeTargetsFor('android', { active: true, androidAbi: 'riscv64' }), /unknown Android ABI/)
})
