/**
 * Host plugin for `geeknative_document_picker`. One function, same JSON envelope as a native module.
 * Opens the browser file dialog. Safe during server rendering: there is no document, so a pick
 * returns an error envelope.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function documentPickerPlugin(method, payloadJson) {
  if (method !== 'pick') return err('method_not_found', `Unknown document_picker method '${method}'`)
  if (typeof document === 'undefined') return err('unavailable', 'The file dialog is not available')
  let options
  try {
    options = normalizeOptions(JSON.parse(payloadJson))
  } catch {
    return err('unavailable', 'The pick options could not be read')
  }
  const files = await pickFiles(options)
  if (!files) return ok({ canceled: true, assets: [] })
  const assets = []
  for (const file of files) assets.push(assetFromFile(file))
  return ok({ canceled: false, assets })
}

/**
 * `copy_to_cache` has no web equivalent. The browser already holds the bytes.
 * @param {Record<string, unknown>} raw
 */
function normalizeOptions(raw) {
  const types = Array.isArray(raw.types) ? raw.types.filter((type) => typeof type === 'string' && type.length > 0) : []
  return {
    types,
    multiple: raw.multiple === true,
  }
}

/**
 * @param {{ types: string[], multiple: boolean }} options
 * @returns {Promise<File[] | null>}
 */
function pickFiles(options) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = options.types.join(',')
  input.multiple = options.multiple
  const chosen = new Promise((resolve) => {
    input.addEventListener('change', () => {
      const files = input.files ? [...input.files] : []
      resolve(options.multiple ? files : files.slice(0, 1))
    })
    input.addEventListener('cancel', () => resolve(null))
  })
  input.click()
  return chosen
}

/** @param {File} file */
function assetFromFile(file) {
  const mime = file.type || 'application/octet-stream'
  return {
    uri: objectUrl(file, mime),
    name: file.name || 'file',
    mime_type: mime,
    size: typeof file.size === 'number' ? file.size : null,
  }
}

/** @param {File} file @param {string} mime */
function objectUrl(file, mime) {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Blob !== 'undefined') {
    try {
      return URL.createObjectURL(file)
    } catch {
      // A test double may not accept a real Blob.
    }
  }
  return `data:${mime};base64,`
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
