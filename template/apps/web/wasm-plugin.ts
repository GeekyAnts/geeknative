import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

const QUERY = '?geeknative-wasm'

/**
 * Loads the wasm-bindgen bundler glue. The generated module imports the `.wasm`
 * file as a WebAssembly module, which Vite would otherwise emit as a URL.
 * The same bytes load in the browser, in server rendering, and in Vitest.
 */
export function geeknativeWasm(): Plugin {
  return {
    name: 'geeknative-wasm',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!source.endsWith('.wasm') || !importer?.includes(`${path.sep}generated${path.sep}logic${path.sep}`)) return
      return path.resolve(path.dirname(importer), source) + QUERY
    },
    load(id) {
      if (!id.endsWith(QUERY)) return
      const file = id.slice(0, -QUERY.length)
      const bytes = readFileSync(file)
      const wasmModule = new WebAssembly.Module(bytes)
      const modules = [...new Set(WebAssembly.Module.imports(wasmModule).map((item) => item.module))]
      const imports = modules.map((name, index) => `import * as __imp${index} from ${JSON.stringify(name)}`).join('\n')
      const table = modules.map((name, index) => `${JSON.stringify(name)}: __imp${index}`).join(', ')
      const exported = WebAssembly.Module.exports(wasmModule)
        .map((item) => `export const ${item.name} = __instance.exports[${JSON.stringify(item.name)}]`)
        .join('\n')
      return `${imports}
const __bytes = Uint8Array.from(atob(${JSON.stringify(bytes.toString('base64'))}), (char) => char.charCodeAt(0))
const { instance: __instance } = await WebAssembly.instantiate(__bytes, { ${table} })
${exported}
`
    },
  }
}
