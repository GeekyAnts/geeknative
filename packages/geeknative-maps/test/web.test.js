import assert from 'node:assert/strict'
import test from 'node:test'
import { clampCamera, clickTarget, markerOffset, project, unproject, zoomBy } from '../web/camera.js'
import { clickMarker, mapsPlugin, resetSession } from '../web/plugin.js'

const marker = { id: 'cafe', latitude: 12.97, longitude: 77.59, title: 'Cafe' }

test('clamp keeps zoom, latitude, and longitude in range', () => {
  const high = clampCamera({ latitude: 100, longitude: 190, zoom: 40 })
  assert.equal(high.zoom, 18)
  assert.ok(high.latitude < 85.06)
  assert.ok(Math.abs(high.longitude - -170) < 1e-9)

  const low = clampCamera({ latitude: -100, longitude: -190, zoom: 0 })
  assert.equal(low.zoom, 1)
  assert.ok(low.latitude > -85.06)
  assert.ok(Math.abs(low.longitude - 170) < 1e-9)
})

test('project and unproject round-trip', () => {
  const zoom = 12
  const point = project(12.97, 77.59, zoom)
  const back = unproject(point.x, point.y, zoom)
  assert.ok(Math.abs(back.latitude - 12.97) < 1e-6)
  assert.ok(Math.abs(back.longitude - 77.59) < 1e-6)
})

test('zoomBy stays inside 1 to 18', () => {
  assert.equal(zoomBy({ latitude: 0, longitude: 0, zoom: 18 }, 1).zoom, 18)
  assert.equal(zoomBy({ latitude: 0, longitude: 0, zoom: 1 }, -1).zoom, 1)
  assert.equal(zoomBy({ latitude: 0, longitude: 0, zoom: 4 }, 1).zoom, 5)
})

test('a click on a marker is not a map click', () => {
  resetSession()
  const camera = { latitude: marker.latitude, longitude: marker.longitude, zoom: 12 }
  const width = 400
  const height = 300
  const point = markerOffset(camera, width, height, marker)
  const hit = clickTarget({ camera, width, height, markers: [marker], x: point.x, y: point.y })
  assert.equal(hit.type, 'marker')
  if (hit.type === 'marker') clickMarker(hit.marker)

  const miss = clickTarget({ camera, width, height, markers: [marker], x: 8, y: 8 })
  assert.equal(miss.type, 'map')

  const events = JSON.parse(mapsPlugin('take_events', '{}')).data
  assert.equal(events.length, 1)
  assert.equal(events[0].kind, 'marker_click')
  assert.equal(events[0].id, 'cafe')
})

test('mapsPlugin follows the same invoke envelope as the other packages', () => {
  resetSession()
  const unknown = JSON.parse(mapsPlugin('fly', '{}'))
  assert.equal(unknown.ok, false)
  assert.equal(unknown.code, 'method_not_found')

  const set = JSON.parse(mapsPlugin('set_camera', JSON.stringify({ latitude: 12.97, longitude: 77.59, zoom: 12 })))
  assert.equal(set.ok, true)
  const camera = JSON.parse(mapsPlugin('get_camera', '{}')).data
  assert.equal(camera.latitude, 12.97)
  assert.equal(camera.zoom, 12)
  assert.deepEqual(JSON.parse(mapsPlugin('take_events', '{}')).data, [])
})
