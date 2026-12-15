/**
 * Host plugin for `geeknative_camera`. One function, same JSON envelope as a native module.
 * Safe to call during server rendering: there is no navigator, so it returns an error envelope.
 *
 * On a phone or tablet, capture opens the device camera and returns that camera's photo.
 * On a desktop browser it takes a still from the webcam at the largest photo size the camera offers.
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
    case 'record_video':
      return recordVideo(media, payloadJson)
    case 'scan_barcode':
      return scanBarcode(media, payloadJson)
    default:
      return err('method_not_found', `Unknown camera method '${method}'`)
  }
}

/** @param {MediaDevices | undefined} media */
async function permission(media) {
  if (!media?.getUserMedia && !canOpenDeviceCamera()) return 'denied'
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
  if (typeof document === 'undefined') return err('camera_unavailable', 'Camera is not available')
  const front = payloadJson.includes('"front"')
  if (canOpenDeviceCamera()) {
    const system = await captureWithDeviceCamera(front, { accept: 'image/*', kind: 'photo' })
    if (system !== 'fallback') return system
  }
  return captureWithWebcam(media, front)
}

/**
 * @param {MediaDevices | undefined} media
 * @param {string} payloadJson
 */
async function recordVideo(media, payloadJson) {
  if (typeof document === 'undefined') return err('camera_unavailable', 'Camera is not available')
  const options = readPayload(payloadJson)
  const front = options.facing === 'front'
  const maxDuration = Math.max(0, Number(options.max_duration_seconds) || 0)
  const quality = options.quality === 'low' ? 'low' : 'high'
  if (canOpenDeviceCamera()) {
    const system = await captureWithDeviceCamera(front, { accept: 'video/*', kind: 'video' })
    if (system !== 'fallback') return system
  }
  return recordWithWebcam(media, front, maxDuration, quality)
}

/**
 * @param {MediaDevices | undefined} media
 * @param {boolean} front
 * @param {number} maxDuration
 * @param {'high' | 'low'} quality
 */
async function recordWithWebcam(media, front, maxDuration, quality) {
  if (!media?.getUserMedia) return err('camera_unavailable', 'Camera is not available')
  if (typeof MediaRecorder !== 'function') return err('camera_unavailable', 'This browser cannot record video')
  const seconds = maxDuration > 0 ? maxDuration : 15
  /** @type {MediaStream | undefined} */
  let stream
  try {
    stream = await media.getUserMedia({
      audio: true,
      video: {
        facingMode: { ideal: front ? 'user' : 'environment' },
        width: { ideal: quality === 'low' ? 640 : 1920 },
        height: { ideal: quality === 'low' ? 480 : 1080 },
      },
    })
    const mime = pickVideoMime()
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
    const blob = await new Promise((resolve, reject) => {
      /** @type {Blob[]} */
      const chunks = []
      recorder.addEventListener('dataavailable', (event) => {
        if (event.data && event.data.size > 0) chunks.push(event.data)
      })
      recorder.addEventListener('error', () => reject(new Error('Could not record video')))
      recorder.addEventListener('stop', () => resolve(new Blob(chunks, { type: recorder.mimeType || mime || 'video/webm' })))
      recorder.start()
      const timer = (typeof window !== 'undefined' && window.setTimeout) || setTimeout
      timer(() => {
        if (recorder.state !== 'inactive') recorder.stop()
      }, seconds * 1000)
    })
    const size = await videoSize(blob)
    const uri = typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(blob) : ''
    return ok({
      mime_type: blob.type || 'video/webm',
      uri,
      duration_ms: seconds * 1000,
      width: size.width,
      height: size.height,
    })
  } catch (error) {
    return cameraError(error, 'Could not record video')
  } finally {
    stream?.getTracks().forEach((track) => track.stop())
  }
}

function pickVideoMime() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return ''
  if (MediaRecorder.isTypeSupported('video/mp4')) return 'video/mp4'
  if (MediaRecorder.isTypeSupported('video/webm')) return 'video/webm'
  return ''
}

/**
 * @param {MediaDevices | undefined} media
 * @param {string} payloadJson
 */
async function scanBarcode(media, payloadJson) {
  if (typeof document === 'undefined') return err('camera_unavailable', 'Camera is not available')
  if (typeof BarcodeDetector !== 'function') {
    return err('unavailable', 'This browser cannot read barcodes')
  }
  const options = readPayload(payloadJson)
  const front = options.facing === 'front'
  const types = Array.isArray(options.types) ? options.types.map(String) : []
  const formats = types.map(barcodeFormat)
  if (formats.some((format) => format == null)) return err('invalid_payload', 'Unknown barcode type')
  /** @type {string[]} */
  const accepted = formats.filter((format) => typeof format === 'string')
  let detector
  try {
    detector = accepted.length ? new BarcodeDetector({ formats: accepted }) : new BarcodeDetector()
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not start a barcode scan'
    return err('unavailable', message)
  }
  if (canOpenDeviceCamera()) {
    const system = await captureWithDeviceCamera(front, { accept: 'image/*', kind: 'barcode', detector })
    if (system !== 'fallback') return system
  }
  return scanWithWebcam(media, front, detector)
}

/**
 * @param {MediaDevices | undefined} media
 * @param {boolean} front
 * @param {{ detect: (source: CanvasImageSource | Blob) => Promise<Array<{ rawValue?: string, format?: string }>> }} detector
 */
async function scanWithWebcam(media, front, detector) {
  if (!media?.getUserMedia) return err('camera_unavailable', 'Camera is not available')
  /** @type {MediaStream | undefined} */
  let stream
  try {
    stream = await media.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: front ? 'user' : 'environment' } },
    })
    const track = stream.getVideoTracks()[0]
    if (!track) return err('camera_unavailable', 'No video track')
    const video = document.createElement('video')
    video.srcObject = new MediaStream([track])
    video.muted = true
    video.playsInline = true
    await video.play()
    await paintedFrame(video)
    const found = await detector.detect(video)
    const code = firstBarcode(found)
    if (!code) return err('not_found', 'No barcode was found')
    return ok(code)
  } catch (error) {
    return cameraError(error, 'Could not scan a barcode')
  } finally {
    stream?.getTracks().forEach((track) => track.stop())
  }
}

/** @param {string} payloadJson */
function readPayload(payloadJson) {
  try {
    const body = JSON.parse(payloadJson)
    return body && typeof body === 'object' ? body : {}
  } catch {
    return {}
  }
}

/** @param {unknown} error @param {string} fallback */
function cameraError(error, fallback) {
  const name = error && typeof error === 'object' && 'name' in error ? String(error.name) : ''
  const message = error instanceof Error ? error.message : fallback
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return err('permission_denied', message)
  }
  return err('camera_unavailable', message)
}

/** @param {string} name */
function barcodeFormat(name) {
  switch (name) {
    case 'qr': return 'qr_code'
    case 'ean13': return 'ean_13'
    case 'ean8': return 'ean_8'
    case 'code128': return 'code_128'
    case 'code39': return 'code_39'
    case 'code93': return 'code_93'
    case 'upce': return 'upc_e'
    case 'pdf417': return 'pdf417'
    case 'aztec': return 'aztec'
    case 'data_matrix': return 'data_matrix'
    case 'itf': return 'itf'
    case 'codabar': return 'codabar'
    default: return null
  }
}

/** @param {string} format */
function barcodeType(format) {
  switch (format) {
    case 'qr_code': return 'qr'
    case 'ean_13': return 'ean13'
    case 'ean_8': return 'ean8'
    case 'code_128': return 'code128'
    case 'code_39': return 'code39'
    case 'code_93': return 'code93'
    case 'upc_e': return 'upce'
    case 'upc_a': return 'upca'
    case 'pdf417': return 'pdf417'
    case 'aztec': return 'aztec'
    case 'data_matrix': return 'data_matrix'
    case 'itf': return 'itf'
    case 'codabar': return 'codabar'
    default: return format
  }
}

/** @param {Array<{ rawValue?: string, format?: string }> | undefined} codes */
function firstBarcode(codes) {
  const code = codes?.find((item) => item && item.rawValue)
  if (!code?.rawValue) return null
  return { type: barcodeType(String(code.format || '')), value: String(code.rawValue) }
}

/** A phone or tablet can hand the shot to the device camera. A desktop browser uses the webcam. */
function canOpenDeviceCamera() {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false
  const ua = navigator.userAgent || ''
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return true
  const coarse = window.matchMedia?.('(pointer: coarse)').matches
  return navigator.maxTouchPoints > 1 && coarse === true
}

/**
 * `<input capture>` opens the device camera. The file it returns is that camera's photo, unread
 * and recompressed only when it is not already a JPEG.
 * Resolves `'fallback'` when the picker never opens, so a desktop-style still can run instead.
 * @param {boolean} front
 * @param {{ accept: string, kind: 'photo' | 'video' | 'barcode', detector?: { detect: (source: Blob) => Promise<Array<{ rawValue?: string, format?: string }>> } }} options
 * @returns {Promise<string | 'fallback'>}
 */
function captureWithDeviceCamera(front, options) {
  const body = document.body
  if (!body) return Promise.resolve(err('camera_unavailable', 'Camera is not available'))
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = options.accept
    input.capture = front ? 'user' : 'environment'
    // display:none makes some mobile browsers ignore the click, so the control sits off-screen.
    input.style.position = 'fixed'
    input.style.left = '-9999px'
    input.style.opacity = '0'
    let settled = false
    /** @param {string | 'fallback'} value */
    const finish = (value) => {
      if (settled) return
      settled = true
      window.clearTimeout(openTimer)
      input.remove()
      resolve(value)
    }
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (!file) {
        finish(err('cancelled', 'The camera was dismissed'))
        return
      }
      readDeviceFile(file, options).then((body) => finish(body), (error) => {
        const message = error instanceof Error ? error.message : 'Could not read the camera'
        finish(err('camera_unavailable', message))
      })
    })
    input.addEventListener('cancel', () => finish(err('cancelled', 'The camera was dismissed')))
    const markOpened = () => window.clearTimeout(openTimer)
    window.addEventListener('blur', markOpened, { once: true })
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') markOpened()
    }, { once: true })
    // If the page never leaves the foreground, the browser ignored the click and no camera opened.
    const openTimer = window.setTimeout(() => {
      if (document.visibilityState !== 'hidden' && document.hasFocus()) finish('fallback')
    }, 800)
    body.appendChild(input)
    try {
      input.click()
    } catch {
      finish('fallback')
    }
  })
}

/**
 * @param {MediaDevices | undefined} media
 * @param {boolean} front
 */
async function captureWithWebcam(media, front) {
  if (!media?.getUserMedia) return err('camera_unavailable', 'Camera is not available')
  /** @type {MediaStream | undefined} */
  let stream
  try {
    stream = await media.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: front ? 'user' : 'environment' },
        width: { ideal: 4096 },
        height: { ideal: 3072 },
      },
    })
    const track = stream.getVideoTracks()[0]
    if (!track) return err('camera_unavailable', 'No video track')
    await useLargestPhotoSize(track)
    if (typeof ImageCapture === 'function') {
      try {
        return ok(await takeStill(track))
      } catch {
        // Some cameras reject a still request. A full-size frame is the fallback.
      }
    }
    return ok(await frameStill(track))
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

/** Asks the camera for its largest frame and continuous focus, which is what a still wants. */
async function useLargestPhotoSize(track) {
  const caps = track.getCapabilities?.() ?? {}
  /** @type {MediaTrackConstraints} */
  const video = {}
  if (caps.width?.max) video.width = { ideal: caps.width.max }
  if (caps.height?.max) video.height = { ideal: caps.height.max }
  const advanced = []
  if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
    advanced.push({ focusMode: 'continuous' })
  }
  if (advanced.length) video.advanced = advanced
  if (!video.width && !video.height && !video.advanced) return
  try {
    await track.applyConstraints(video)
  } catch {
    // The camera kept the size it already granted.
  }
}

/**
 * `ImageCapture.takePhoto` uses the camera's still pipeline, not a video frame.
 * @param {MediaStreamTrack} track
 */
async function takeStill(track) {
  const capture = new ImageCapture(track)
  /** @type {Record<string, number | string>} */
  const settings = {}
  if (typeof capture.getPhotoCapabilities === 'function') {
    const caps = await capture.getPhotoCapabilities()
    if (caps.imageWidth?.max) settings.imageWidth = caps.imageWidth.max
    if (caps.imageHeight?.max) settings.imageHeight = caps.imageHeight.max
    if (Array.isArray(caps.fillLightMode) && caps.fillLightMode.includes('auto')) {
      settings.fillLightMode = 'auto'
    }
  }
  const blob = await capture.takePhoto(settings)
  return blobToJpeg(blob)
}

/** @param {MediaStreamTrack} track */
async function frameStill(track) {
  const stream = new MediaStream([track])
  const video = document.createElement('video')
  video.srcObject = stream
  video.muted = true
  video.playsInline = true
  await video.play()
  const { width, height } = await paintedFrame(video)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not draw the frame')
  context.drawImage(video, 0, 0, width, height)
  const blob = await canvasToJpeg(canvas)
  video.pause()
  return blobToJpeg(blob)
}

/**
 * @param {Blob} file
 * @param {{ kind: 'photo' | 'video' | 'barcode', detector?: { detect: (source: Blob) => Promise<Array<{ rawValue?: string, format?: string }>> } }} options
 */
async function readDeviceFile(file, options) {
  if (options.kind === 'video') {
    const size = await videoSize(file)
    const uri = typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(file) : ''
    return ok({
      mime_type: file.type || 'video/mp4',
      uri,
      duration_ms: size.durationMs,
      width: size.width,
      height: size.height,
    })
  }
  if (options.kind === 'barcode') {
    const found = await options.detector.detect(file)
    const code = firstBarcode(found)
    if (!code) return err('not_found', 'No barcode was found')
    return ok(code)
  }
  return ok(await blobToJpeg(file))
}

/**
 * @param {Blob} blob
 * @returns {Promise<{ width: number, height: number, durationMs: number }>}
 */
function videoSize(blob) {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve({ width: 0, height: 0, durationMs: 0 })
      return
    }
    let video
    try {
      video = document.createElement('video')
    } catch {
      resolve({ width: 0, height: 0, durationMs: 0 })
      return
    }
    if (!video || typeof video.play !== 'function') {
      resolve({ width: 0, height: 0, durationMs: 0 })
      return
    }
    const url = typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(blob) : ''
    const finish = () => {
      const width = video.videoWidth || 0
      const height = video.videoHeight || 0
      const durationMs = Number.isFinite(video.duration) ? Math.round(video.duration * 1000) : 0
      if (url && URL.revokeObjectURL) URL.revokeObjectURL(url)
      resolve({ width, height, durationMs })
    }
    video.preload = 'metadata'
    video.muted = true
    video.onloadedmetadata = finish
    video.onerror = finish
    if (url) video.src = url
    else finish()
  })
}

/**
 * Keeps a JPEG from the camera as-is. Other formats are drawn once and encoded at quality 0.95.
 * @param {Blob} blob
 */
async function blobToJpeg(blob) {
  if (await isJpeg(blob)) {
    const size = await imageSize(blob)
    return {
      mime_type: 'image/jpeg',
      width: size.width,
      height: size.height,
      base64: await blobToBase64(blob),
    }
  }
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const context = canvas.getContext('2d')
  if (!context) {
    bitmap.close?.()
    throw new Error('Could not draw the photo')
  }
  context.drawImage(bitmap, 0, 0)
  const width = bitmap.width
  const height = bitmap.height
  bitmap.close?.()
  const jpeg = await canvasToJpeg(canvas)
  return {
    mime_type: 'image/jpeg',
    width,
    height,
    base64: await blobToBase64(jpeg),
  }
}

/** @param {HTMLCanvasElement} canvas */
function canvasToJpeg(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Could not encode the photo'))
    }, 'image/jpeg', 0.95)
  })
}

/** A camera file is often a JPEG even when the browser leaves the MIME type blank. */
async function isJpeg(blob) {
  if (blob.type === 'image/jpeg' || blob.type === 'image/jpg') return true
  const header = new Uint8Array(await blob.slice(0, 3).arrayBuffer())
  return header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff
}

/** @param {Blob} blob */
async function imageSize(blob) {
  const bitmap = await createImageBitmap(blob)
  const size = { width: bitmap.width, height: bitmap.height }
  bitmap.close?.()
  return size
}

/** @param {Blob} blob */
async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const chunk = 0x8000
  let binary = ''
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

/**
 * Waits until the element has a real picture. The first buffer after `play()` is often black,
 * and a zero `videoWidth` used to be drawn as a blank 640×480 JPEG.
 * @param {HTMLVideoElement} video
 * @returns {Promise<{ width: number, height: number }>}
 */
function paintedFrame(video) {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    let skipped = 0
    const finish = () => resolve({ width: video.videoWidth, height: video.videoHeight })
    const tick = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        if (typeof video.requestVideoFrameCallback === 'function') {
          video.requestVideoFrameCallback(() => {
            skipped += 1
            if (skipped >= 2) finish()
            else video.requestVideoFrameCallback(() => finish())
          })
        } else {
          setTimeout(finish, 250)
        }
        return
      }
      if (Date.now() - started > 3000) {
        reject(new Error('The camera did not produce a picture'))
        return
      }
      requestAnimationFrame(tick)
    }
    tick()
  })
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
