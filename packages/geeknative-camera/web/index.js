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
    const system = await captureWithDeviceCamera(front)
    if (system !== 'fallback') return system
  }
  return captureWithWebcam(media, front)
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
 * @returns {Promise<string | 'fallback'>}
 */
function captureWithDeviceCamera(front) {
  const body = document.body
  if (!body) return Promise.resolve(err('camera_unavailable', 'Camera is not available'))
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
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
      blobToJpeg(file).then((photo) => finish(ok(photo)), (error) => {
        const message = error instanceof Error ? error.message : 'Could not read the photo'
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
