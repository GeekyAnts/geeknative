import { defineConfig } from 'vitest/config'
import { geeknativeWasm } from './wasm-plugin.ts'

// Unit tests run in Node without the TanStack Start plugin.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [geeknativeWasm()],
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
