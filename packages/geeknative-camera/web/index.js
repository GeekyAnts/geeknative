/**
 * Host plugin for `geeknative_camera`. One function, same JSON envelope as a native module.
 * Safe to call during server rendering: there is no navigator, so it returns an error envelope.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function cameraPlugin(method, payloadJson) {
  const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
  switch (method) {
    case 'request_permission':
    case 'get_permission':
      return ok(await permission(media))
    case 'capture_photo':
      return capture(media, payloadJson)
    default:
      return err('method_not_found', `Unknown camera method '${method}'`)
  }
}

/** @param {MediaDevices | undefined} media */
async function permission(media) {
  if (!media?.getUserMedia) return 'denied'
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

/**
 * @param {MediaDevices | undefined} media
 * @param {string} payloadJson
 */
async function capture(media, payloadJson) {
  if (!media?.getUserMedia) return err('camera_unavailable', 'Camera is not available')
  if (typeof document === 'undefined') return err('camera_unavailable', 'Camera is not available')
  const front = payloadJson.includes('"front"')
  /** @type {MediaStream | undefined} */
  let stream
  try {
    stream = await media.getUserMedia({
      audio: false,
      video: { facingMode: front ? 'user' : 'environment' },
    })
    const track = stream.getVideoTracks()[0]
    if (!track) return err('camera_unavailable', 'No video track')
    const video = document.createElement('video')
    video.srcObject = stream
    video.muted = true
    await video.play()
    const width = video.videoWidth || 640
    const height = video.videoHeight || 480
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) return err('camera_unavailable', 'Could not draw the frame')
    context.drawImage(video, 0, 0, width, height)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9)
    const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '')
    return ok({ mime_type: 'image/jpeg', width, height, base64 })
  } catch (error) {
    const name = error && typeof error === 'object' && 'name' in error ? String(error.name) : ''
    const message = error instanceof Error ? error.message : 'Could not capture a photo'
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return err('permission_denied', message)
    }
    return err('camera_unavailable', message)
  } finally {
    stream?.getTracks().forEach((track) => track.stop())
  }
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
