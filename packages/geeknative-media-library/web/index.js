/**
 * Host plugin for `geeknative_media_library`. One function, same JSON envelope as a native module.
 * A browser has no photo library. Listing, albums, and delete return `unavailable`.
 * `create_asset` downloads the file. Safe during server rendering.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function mediaLibraryPlugin(method, payloadJson) {
  switch (method) {
    case 'get_permission':
    case 'request_permission':
    case 'request_write_permission':
      return ok(typeof document === 'undefined' ? 'denied' : 'granted')
    case 'create_asset':
      return createAsset(payloadJson)
    case 'get_assets':
    case 'get_asset_info':
    case 'delete_assets':
    case 'get_albums':
    case 'create_album':
    case 'add_assets_to_album':
    case 'remove_assets_from_album':
      return err('unavailable', 'The browser has no media library')
    default:
      return err('method_not_found', `Unknown media_library method '${method}'`)
  }
}

/** @param {string} payloadJson */
function createAsset(payloadJson) {
  if (typeof document === 'undefined') return err('unavailable', 'The browser has no media library')
  let body
  try {
    body = JSON.parse(payloadJson)
  } catch {
    return err('unavailable', 'The asset could not be read')
  }
  const uri = typeof body.local_uri === 'string' ? body.local_uri : ''
  if (!uri) return err('unavailable', 'The asset could not be read')
  const path = uri.includes('/') ? uri.split('/').pop() : uri.split(':').pop()
  const name = (path || 'download').split('?')[0] || 'download'
  const link = document.createElement('a')
  link.href = uri
  link.download = name
  link.click()
  return ok({
    id: name,
    uri,
    filename: name,
    media_type: mediaType(name),
    width: 0,
    height: 0,
    duration_ms: null,
    creation_time_ms: Date.now(),
  })
}

/** @param {string} name */
function mediaType(name) {
  const lower = name.toLowerCase()
  if (/\.(mp4|mov|webm|m4v)$/.test(lower)) return 'video'
  if (/\.(mp3|m4a|wav|aac)$/.test(lower)) return 'audio'
  return 'photo'
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
