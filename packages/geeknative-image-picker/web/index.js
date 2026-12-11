/**
 * Host plugin for `geeknative_image_picker`. One function, same JSON envelope as a native module.
 * Opens the browser file dialog. Safe during server rendering: there is no document, so a launch
 * returns an error envelope and permission is denied.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function imagePickerPlugin(method, payloadJson) {
  switch (method) {
    case 'request_camera_permission':
    case 'get_camera_permission':
      return ok(await cameraPermission())
    case 'request_media_library_permission':
    case 'get_media_library_permission':
      return ok(libraryPermission())
    case 'launch_camera':
      return launch(payloadJson, true)
    case 'launch_library':
      return launch(payloadJson, false)
    default:
      return err('method_not_found', `Unknown image_picker method '${method}'`)
  }
}

async function cameraPermission() {
  if (typeof document === 'undefined') return 'denied'
  const permissions = typeof navigator !== 'undefined' ? navigator.permissions : undefined
  if (!permissions?.query) return 'undetermined'
  try {
    const result = await permissions.query({ name: 'camera' })
    if (result.state === 'granted') return 'granted'
    if (result.state === 'denied') return 'denied'
    return 'undetermined'
  } catch {
    return 'undetermined'
  }
}

function libraryPermission() {
  return typeof document === 'undefined' ? 'denied' : 'granted'
}

/**
 * @param {string} payloadJson
 * @param {boolean} camera
 */
async function launch(payloadJson, camera) {
  if (typeof document === 'undefined') return err('unavailable', 'The file dialog is not available')
  let options
  try {
    options = normalizeOptions(JSON.parse(payloadJson))
  } catch {
    return err('unavailable', 'The pick options could not be read')
  }
  const files = await pickFiles(options, camera)
  if (!files) return ok({ canceled: true, assets: [] })
  const assets = []
  for (const file of files) assets.push(await assetFromFile(file, options))
  return ok({ canceled: false, assets })
}

/**
 * Multiple selection wins over the crop flag. The file dialog has no crop UI.
 * @param {Record<string, unknown>} raw
 */
function normalizeOptions(raw) {
  const allowsMultiple = raw.allows_multiple === true
  const quality = typeof raw.quality === 'number' && Number.isFinite(raw.quality) ? Math.min(1, Math.max(0, raw.quality)) : 1
  return {
    mediaTypes: typeof raw.media_types === 'string' ? raw.media_types : 'images',
    allowsMultiple,
    selectionLimit: typeof raw.selection_limit === 'number' ? raw.selection_limit : 0,
    quality,
    includeBase64: raw.include_base64 === true,
    cameraFacing: raw.camera_facing === 'front' ? 'front' : 'back',
    allowsEditing: raw.allows_editing === true && !allowsMultiple,
  }
}

/**
 * @param {ReturnType<typeof normalizeOptions>} options
 * @param {boolean} camera
 * @returns {Promise<File[] | null>}
 */
function pickFiles(options, camera) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = acceptFor(options.mediaTypes)
  input.multiple = options.allowsMultiple
  if (camera) input.capture = options.cameraFacing === 'front' ? 'user' : 'environment'
  const chosen = new Promise((resolve) => {
    input.addEventListener('change', () => {
      const files = input.files ? [...input.files] : []
      resolve(limitFiles(files, options))
    })
    input.addEventListener('cancel', () => resolve(null))
  })
  input.click()
  return chosen
}

/** @param {string} mediaTypes */
function acceptFor(mediaTypes) {
  if (mediaTypes === 'videos') return 'video/*'
  if (mediaTypes === 'all') return 'image/*,video/*'
  return 'image/*'
}

/**
 * @param {File[]} files
 * @param {ReturnType<typeof normalizeOptions>} options
 */
function limitFiles(files, options) {
  if (!options.allowsMultiple) return files.slice(0, 1)
  if (options.selectionLimit > 0) return files.slice(0, options.selectionLimit)
  return files
}

/**
 * @param {File} file
 * @param {ReturnType<typeof normalizeOptions>} options
 */
async function assetFromFile(file, options) {
  const kind = file.type.startsWith('video/') ? 'video' : 'image'
  let bytes = new Uint8Array(await file.arrayBuffer())
  let mime = file.type || (kind === 'video' ? 'video/mp4' : 'image/jpeg')
  let size = await measure(file, kind)
  if (kind === 'image' && options.quality < 1) {
    const compressed = await recompress(file, options.quality, size)
    if (compressed) {
      bytes = compressed.bytes
      mime = compressed.mime
      size = compressed.size
    }
  }
  return {
    uri: objectUrl(file, bytes, mime),
    width: size.width,
    height: size.height,
    mime_type: mime,
    kind,
    file_name: file.name || null,
    file_size: bytes.byteLength,
    duration_ms: null,
    base64: options.includeBase64 ? encodeBase64(bytes) : null,
  }
}

/**
 * @param {File} file
 * @param {string} kind
 */
async function measure(file, kind) {
  if (kind !== 'image') return { width: 0, height: 0 }
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      const size = { width: bitmap.width, height: bitmap.height }
      bitmap.close?.()
      return size
    } catch {
      return { width: 0, height: 0 }
    }
  }
  return { width: 0, height: 0 }
}

/**
 * @param {File} file
 * @param {number} quality
 * @param {{ width: number, height: number }} size
 */
async function recompress(file, quality, size) {
  if (typeof document === 'undefined' || size.width < 1 || size.height < 1) return null
  const canvas = document.createElement('canvas')
  if (!canvas.getContext) return null
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')
  if (!context || typeof createImageBitmap !== 'function') return null
  const bitmap = await createImageBitmap(file)
  context.drawImage(bitmap, 0, 0)
  bitmap.close?.()
  const dataUrl = canvas.toDataURL('image/jpeg', quality)
  const encoded = dataUrl.split(',')[1]
  if (!encoded) return null
  const bytes = decodeBase64(encoded)
  return { bytes, mime: 'image/jpeg', size }
}

/**
 * @param {File} file
 * @param {Uint8Array} bytes
 * @param {string} mime
 */
function objectUrl(file, bytes, mime) {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Blob !== 'undefined') {
    try {
      return URL.createObjectURL(new Blob([bytes], { type: mime }))
    } catch {
      // A test double may not accept a real Blob. Fall through to a data URL.
    }
  }
  return `data:${mime};base64,${encodeBase64(bytes)}`
}

/** @param {Uint8Array} bytes */
function encodeBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64')
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/** @param {string} value */
function decodeBase64(value) {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(value, 'base64'))
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
