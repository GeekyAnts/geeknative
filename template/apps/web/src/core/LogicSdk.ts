import { logicSdkConfigValues } from '#/generated/config'
import { configureLogicSdk, LogicSdkConfig } from '#/generated/logic/logic'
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
