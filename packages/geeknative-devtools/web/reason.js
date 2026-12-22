/** Classify a UI execution. Only a Vite HMR update may mark `hot_reload`. */

let viteHotReload = false
let watching = false

/**
 * @param {string | undefined} explicit
 * @param {boolean} [hotReload]
 */
export function classifyReason(explicit, hotReload = viteHotReload) {
  if (explicit && explicit !== 'unknown') return explicit
  return hotReload ? 'hot_reload' : 'unknown'
}

export function noteViteHotUpdate() {
  viteHotReload = true
}

export function resetHotReloadSignal() {
  viteHotReload = false
}

/**
 * @param {{ on?: (event: string, listener: () => void) => void } | undefined} hot
 */
export function watchViteHot(hot) {
  if (watching || !hot || typeof hot.on !== 'function') return
  watching = true
  hot.on('vite:afterUpdate', () => {
    noteViteHotUpdate()
  })
}

try {
  watchViteHot(import.meta.hot)
} catch {
  // Node tests have no Vite HMR client.
}
