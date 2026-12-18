import React, { useEffect, useRef, useSyncExternalStore } from 'react'
import { clickTarget, markerOffset, panByPixels, tileLayout, zoomBy } from './camera.js'
import { clickMap, clickMarker, getSnapshot, moveCamera, subscribe } from './plugin.js'

/**
 * OpenStreetMap view of the camera and markers stored by `mapsPlugin`.
 * Pan, wheel, and zoom buttons call `moveCamera`. A marker click does not also record a map click.
 * Logic reads those through `geeknative_maps::take_events`.
 */
export function MapView() {
  const ref = useRef(null)
  const size = useRef({ width: 0, height: 0 })
  const [, setSizeTick] = React.useState(0)
  const drag = useRef(null)
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const cam = snapshot.camera
  const markers = snapshot.markers
  const layout = tileLayout(cam, size.current.width, size.current.height)

  useEffect(() => {
    const node = ref.current
    if (!node || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect
      if (!box) return
      size.current = { width: box.width, height: box.height }
      setSizeTick((tick) => tick + 1)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const node = ref.current
    if (!node) return undefined
    const onWheel = (event) => {
      event.preventDefault()
      moveCamera(zoomBy(getSnapshot().camera, event.deltaY > 0 ? -1 : 1))
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [])

  function onPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, camera: getSnapshot().camera, moved: false }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  function onPointerMove(event) {
    const start = drag.current
    if (!start || start.id !== event.pointerId) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (dx * dx + dy * dy < 9) return
    start.moved = true
    moveCamera(panByPixels(start.camera, dx, dy))
  }

  function onPointerUp(event) {
    const start = drag.current
    if (!start || start.id !== event.pointerId) return
    drag.current = null
    if (start.moved) return
    const rect = event.currentTarget.getBoundingClientRect()
    const current = getSnapshot()
    const target = clickTarget({
      camera: current.camera,
      width: size.current.width,
      height: size.current.height,
      markers: current.markers,
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    })
    if (target.type === 'marker') clickMarker(target.marker)
    else clickMap(target.latitude, target.longitude)
  }

  return React.createElement(
    'div',
    {
      ref,
      role: 'application',
      'aria-label': 'Map',
      onPointerDown,
      onPointerMove,
      onPointerUp,
      style: {
        position: 'relative',
        width: '100%',
        height: '100%',
        minHeight: 240,
        overflow: 'hidden',
        background: '#d5e6d5',
        touchAction: 'none',
        userSelect: 'none',
      },
    },
    layout.tiles.map((tile) =>
      React.createElement('img', {
        key: tile.key,
        alt: '',
        src: tile.url,
        draggable: false,
        style: {
          position: 'absolute',
          left: tile.left,
          top: tile.top,
          width: tile.size,
          height: tile.size,
          pointerEvents: 'none',
        },
      }),
    ),
    markers.map((marker) => {
      const point = markerOffset(cam, size.current.width, size.current.height, marker)
      return React.createElement(
        'button',
        {
          key: marker.id,
          type: 'button',
          'aria-label': marker.title || marker.id,
          onPointerDown: (event) => event.stopPropagation(),
          onClick: (event) => {
            event.stopPropagation()
            clickMarker(marker)
          },
          style: {
            position: 'absolute',
            left: point.x,
            top: point.y,
            transform: 'translate(-50%, -100%)',
            border: 0,
            padding: '2px 6px',
            borderRadius: 4,
            background: '#CA0515',
            color: '#fff',
            font: '12px sans-serif',
            cursor: 'pointer',
          },
        },
        marker.title || marker.id,
      )
    }),
    React.createElement(
      'div',
      { style: { position: 'absolute', top: 8, right: 8, display: 'flex', flexDirection: 'column', gap: 4 } },
      zoomButton('Zoom in', () => moveCamera(zoomBy(getSnapshot().camera, 1))),
      zoomButton('Zoom out', () => moveCamera(zoomBy(getSnapshot().camera, -1))),
    ),
    React.createElement(
      'a',
      {
        href: 'https://www.openstreetmap.org/copyright',
        target: '_blank',
        rel: 'noreferrer',
        style: {
          position: 'absolute',
          right: 6,
          bottom: 4,
          font: '11px sans-serif',
          color: '#172018',
          background: 'rgba(255,255,255,0.85)',
          padding: '1px 4px',
          textDecoration: 'none',
        },
      },
      'OpenStreetMap',
    ),
  )
}

export { mapsPlugin } from './plugin.js'

/** @param {string} label @param {() => void} onClick */
function zoomButton(label, onClick) {
  return React.createElement(
    'button',
    {
      type: 'button',
      'aria-label': label,
      onPointerDown: (event) => event.stopPropagation(),
      onClick: (event) => {
        event.stopPropagation()
        onClick()
      },
      style: {
        width: 32,
        height: 32,
        border: '1px solid #c8c8c8',
        borderRadius: 4,
        background: '#fff',
        cursor: 'pointer',
        font: '16px sans-serif',
      },
    },
    label === 'Zoom in' ? '+' : '−',
  )
}
