import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera } from 'three'
import { VisibilityManager } from '../../src/engine/visibility/VisibilityManager.js'
import { sectionKey } from '../../src/engine/world/WorldCoordinates.js'

function mockBatches(items) {
  const entries = new Map()
  const visibility = new Map()
  for (const item of items) {
    const key = sectionKey(item.sx, item.sy, item.sz)
    entries.set(key, {
      ...item,
      opaque: { instanceId: entries.size },
      transparent: null,
      visible: true,
    })
    visibility.set(key, true)
  }
  return {
    entries,
    setVisible(key, visible) {
      visibility.set(key, visible)
      entries.get(key).visible = visible
    },
    getVisible(sx, sy, sz) {
      return visibility.get(sectionKey(sx, sy, sz))
    },
  }
}

test('hierarchical frustum culling rejects entire out-of-frustum columns', () => {
  const camera = new PerspectiveCamera(70, 1, 0.1, 200)
  camera.position.set(8, 24, 32)
  camera.lookAt(8, 24, 0)
  camera.updateProjectionMatrix()

  const batches = mockBatches([
    { sx: 0, sy: 0, sz: 0, lodStep: 1, isSolid: false },
    { sx: 0, sy: 1, sz: 0, lodStep: 1, isSolid: false },
    { sx: 0, sy: 0, sz: 10, lodStep: 1, isSolid: false },
    { sx: 0, sy: 1, sz: 10, lodStep: 1, isSolid: false },
  ])

  const manager = new VisibilityManager(16, 48)
  const stats = manager.evaluate(camera, batches)

  assert.equal(batches.getVisible(0, 0, 0), true)
  assert.equal(batches.getVisible(0, 1, 0), true)
  assert.equal(batches.getVisible(0, 0, 10), false)
  assert.equal(batches.getVisible(0, 1, 10), false)
  assert.equal(stats.parentColumnsRejected, 1)
  assert.equal(stats.frustumCulledSections, 2)
  assert.equal(stats.visibleSections, 2)
})

test('conservative occlusion culling hides sections enclosed on camera-facing sides by solid sections', () => {
  const camera = new PerspectiveCamera(70, 1, 0.1, 200)
  camera.position.set(40, 40, 40)
  camera.lookAt(8, 8, 8)
  camera.updateProjectionMatrix()

  // Camera is in (+x, +y, +z) relative to section (0, 0, 0).
  // Providing solid neighbors at (1,0,0), (0,1,0), and (0,0,1) fully covers its camera-facing faces.
  const batches = mockBatches([
    { sx: 0, sy: 0, sz: 0, lodStep: 1, isSolid: true },
    { sx: 1, sy: 0, sz: 0, lodStep: 1, isSolid: true },
    { sx: 0, sy: 1, sz: 0, lodStep: 1, isSolid: true },
    { sx: 0, sy: 0, sz: 1, lodStep: 1, isSolid: true },
  ])

  const manager = new VisibilityManager(16, 48)
  const stats = manager.evaluate(camera, batches)
  assert.equal(batches.getVisible(0, 0, 0), false, 'enclosed section is conservatively occluded')
  assert.equal(stats.occlusionCulledSections, 1)

  // If one camera-facing neighbor is not solid, visibility defaults to visible.
  batches.entries.get(sectionKey(0, 1, 0)).isSolid = false
  const statsOpen = manager.evaluate(camera, batches)
  assert.equal(batches.getVisible(0, 0, 0), true, 'non-solid neighbor keeps section visible')
  assert.equal(statsOpen.occlusionCulledSections, 0)
})
