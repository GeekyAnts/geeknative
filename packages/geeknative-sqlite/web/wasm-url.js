// Vite rewrites this to the wasm asset URL. Node tests never import it.
export { default } from 'sql.js/dist/sql-wasm.wasm?url'
