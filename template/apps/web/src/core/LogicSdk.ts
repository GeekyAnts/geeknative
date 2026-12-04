import { logicSdkConfigValues } from '#/generated/config'
import { configureLogicSdk, LogicSdkConfig, realtimeHandle, realtimeTakeEvents } from '#/generated/logic/logic'
import {
  clearWebLogicPlugins,
  installWebLogicHandlers,
  registerWebLogicPlugin,
  registerWebLogicPluginIfAbsent,
  resetWebMemoryStorage,
  type WebHttpRequest,
  type WebHttpResponse,
  type WebKeyValueStorage,
  type WebLogicPlugin,
} from '#/generated/logic/runtime'
import { registerLiveSdkPlugins } from '#/generated/sdks'

export {
  clearWebLogicPlugins as clearLogicPlugins,
  registerWebLogicPlugin as registerLogicPlugin,
  type WebLogicPlugin as LogicPlugin,
}

export interface ConfigureWebLogicOptions {
  environment?: string
  apiBaseUrl?: string | null
  wsUrl?: string | null
  realtimeEnabled?: boolean
  http?: ((request: WebHttpRequest) => Promise<WebHttpResponse> | WebHttpResponse) | null
  storage?: WebKeyValueStorage | null
  plugins?: Record<string, WebLogicPlugin> | null
  livePlugins?: boolean
}

/**
 * Configures the shared Rust business logic crate (`logic/`) for browser or SSR execution.
 */
export function configureLiveLogicSdk(overrides: ConfigureWebLogicOptions = {}): void {
  installWebLogicHandlers({
    http: overrides.http ?? null,
    storage: overrides.storage ?? null,
    ...(overrides.plugins !== undefined ? { plugins: overrides.plugins } : {}),
  })
  if (overrides.livePlugins !== false && overrides.plugins === undefined) {
    registerLiveSdkPlugins((sdk, plugin) => registerWebLogicPluginIfAbsent(sdk, plugin))
  }
  configureLogicSdk(
    new LogicSdkConfig(
      overrides.environment ?? logicSdkConfigValues.environment,
      overrides.apiBaseUrl !== undefined ? overrides.apiBaseUrl : logicSdkConfigValues.apiBaseUrl,
      overrides.wsUrl !== undefined ? overrides.wsUrl : logicSdkConfigValues.wsUrl,
      overrides.realtimeEnabled ?? logicSdkConfigValues.realtimeEnabled,
    ),
  )
}

/**
 * Configures the shared Rust business logic crate (`logic/`) with isolated in-memory storage for tests.
 */
export function configureTestLogicSdk(overrides: ConfigureWebLogicOptions = {}): void {
  const entries = new Map<string, string>()
  resetWebMemoryStorage()
  const memoryStorage: WebKeyValueStorage = overrides.storage ?? {
    getItem: (key) => (entries.has(key) ? (entries.get(key) ?? null) : null),
    setItem: (key, value) => {
      entries.set(key, value)
    },
    removeItem: (key) => {
      entries.delete(key)
    },
    clear: () => {
      entries.clear()
    },
  }
  configureLiveLogicSdk({
    ...overrides,
    storage: memoryStorage,
    livePlugins: overrides.livePlugins ?? false,
  })
}

interface RealtimeAction {
  op: 'connect' | 'send' | 'close' | 'wait'
  url?: string
  text?: string
  untilMs?: number
}

let socket: WebSocket | undefined
let wait: ReturnType<typeof setTimeout> | undefined

function applyRealtime(encoded: string): void {
  if (typeof WebSocket === 'undefined') return
  const actions = JSON.parse(encoded) as RealtimeAction[]
  for (const action of actions) {
    if (action.op === 'connect' && action.url) {
      const next = new WebSocket(action.url)
      socket = next
      next.addEventListener('open', () => drive('{"kind":"opened"}'))
      next.addEventListener('message', (event) => {
        drive(JSON.stringify({ kind: 'text', text: String(event.data) }))
      })
      next.addEventListener('close', () => drive('{"kind":"closed"}'))
      next.addEventListener('error', () => drive('{"kind":"closed"}'))
    } else if (action.op === 'send' && action.text) {
      socket?.send(action.text)
    } else if (action.op === 'close') {
      socket?.close()
      socket = undefined
    } else if (action.op === 'wait') {
      if (wait) clearTimeout(wait)
      const until = action.untilMs ?? 0
      if (until <= 0) {
        wait = undefined
        continue
      }
      wait = setTimeout(() => drive('{"kind":"tick"}'), Math.max(0, until - Date.now()))
    }
  }
}

function drive(event: string): void {
  applyRealtime(realtimeHandle(event, Date.now()))
}

/** Opens the shared realtime socket when `realtimeEnabled` is true and this runtime has WebSocket. */
export function startRealtime(): void {
  drive('{"kind":"start"}')
}

/** Events Rust decoded since the last call. */
export function takeRealtimeEvents(): unknown[] {
  return JSON.parse(realtimeTakeEvents()) as unknown[]
}
