import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { geeknativeWasm } from './wasm-plugin.ts'

export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [geeknativeWasm(), tailwindcss(), tanstackStart(), viteReact()],
})
