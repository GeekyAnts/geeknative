import type { Plugin } from 'vite'

/**
 * Prints shared-logic errors forwarded from the browser during `make run-web`.
 * The Rust hook calls `hostLogicReport`, which sends `geeknative:logic-error`.
 */
export function geeknativeLogicLog(): Plugin {
  return {
    name: 'geeknative-logic-log',
    apply: 'serve',
    configureServer(server) {
      server.ws.on('geeknative:logic-error', (line: unknown) => {
        if (typeof line !== 'string' || line.length === 0) return
        server.config.logger.error(line)
      })
    },
  }
}
