import { logicSdkConfigValues } from '#/generated/config'
import { configureLogicSdk, LogicSdkConfig, realtimeHandle, realtimeTakeEvents, setLogicAuthToken } from '#/generated/logic/logic'
import {
  installWebLogicHandlers,
  resetWebMemoryStorage,
  type WebHttpRequest,
  type WebHttpResponse,
  type WebKeyValueStorage,
} from '#/generated/logic/runtime'

export interface ConfigureWebLogicOptions {
  environment?: string
  apiBaseUrl?: string | null
  wsUrl?: string | null
  realtimeEnabled?: boolean
  http?: ((request: WebHttpRequest) => Promise<WebHttpResponse> | WebHttpResponse) | null
  storage?: WebKeyValueStorage | null
}

/**
 * Configures the shared Rust business logic crate (`logic/`) for browser or SSR execution.
 */
export function configureLiveLogicSdk(overrides: ConfigureWebLogicOptions = {}): void {
  installWebLogicHandlers({
    http: overrides.http ?? null,
    storage: overrides.storage ?? null,
  })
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
  })
}

interface RealtimeAction {
  op: 'connect' | 'send' | 'close' | 'wait'
  url?: string
  text?: string
  untilMs?: number
}

export interface RealtimeEvent {
  kind: string
  id?: string | null
  payload: unknown
}

let socket: WebSocket | undefined
let generation = 0
let wait: ReturnType<typeof setTimeout> | undefined
let lifecycleInstalled = false
/** Called after an inbound text frame. The repository drains [takeRealtimeEvents] from here. */
let eventsListener: (() => void) | undefined

function connectSocket(url: string): void {
  const previous = socket
  generation += 1
  socket = undefined
  previous?.close()
  const mine = generation
  const next = new WebSocket(url)
  socket = next
  let reported = false
  const reportClosed = () => {
    if (mine !== generation || reported) return
    reported = true
    if (socket === next) socket = undefined
    drive('{"kind":"closed"}')
  }
  next.addEventListener('open', () => {
    if (mine === generation) drive('{"kind":"opened"}')
  })
  next.addEventListener('message', (event) => {
    if (mine !== generation) return
    drive(JSON.stringify({ kind: 'text', text: String(event.data) }))
  })
  next.addEventListener('close', reportClosed)
}

function applyRealtime(encoded: string): void {
  if (typeof WebSocket === 'undefined') return
  const actions = JSON.parse(encoded) as RealtimeAction[]
  for (const action of actions) {
    if (action.op === 'connect' && action.url) {
      connectSocket(action.url)
    } else if (action.op === 'send' && action.text) {
      socket?.send(action.text)
    } else if (action.op === 'close') {
      socket?.close()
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
  if (event.includes('"kind":"text"')) eventsListener?.()
}

function installLifecycle(): void {
  if (lifecycleInstalled || typeof document === 'undefined') return
  lifecycleInstalled = true
  document.addEventListener('visibilitychange', () => {
    drive(document.hidden ? '{"kind":"background"}' : '{"kind":"foreground"}')
  })
}

/** Opens the shared realtime socket when `realtimeEnabled` is true and this runtime has WebSocket. */
export function startRealtime(): void {
  installLifecycle()
  drive('{"kind":"start"}')
}

/** Closes the socket and forgets the resume id. */
export function stopRealtime(): void {
  drive('{"kind":"stop"}')
}

/** Stores the bearer token Rust sends on the next open, and attaches to `sdk::http`. Pass null to clear it. */
export function setRealtimeAuthToken(token: string | null): void {
  setLogicAuthToken(token)
}

/** Called after an inbound text frame. The repository drains [takeRealtimeEvents] from here. */
export function setRealtimeEventsListener(listener: (() => void) | undefined): void {
  eventsListener = listener
}

/** Events Rust decoded since the last call. */
export function takeRealtimeEvents(): RealtimeEvent[] {
  return JSON.parse(realtimeTakeEvents()) as RealtimeEvent[]
}
