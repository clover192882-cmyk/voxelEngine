import test from 'node:test'
import assert from 'node:assert/strict'
import { MeshBasicMaterial } from 'three'
import { BatchManager } from '../../src/engine/renderer/BatchManager.js'

const meshData = () => ({
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
  uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
  tiles: new Float32Array([5, 5, 5]),
  indices: new Uint16Array([0, 1, 2]),
  quadCount: 1,
})

test('section LOD replacement keeps old geometry visible until post-render commit', () => {
  const scene = { add() {}, remove() {} }
  const manager = new BatchManager(scene, new MeshBasicMaterial(), { maxInstances: 4 })

  manager.stageInstall('0,0,0', 0, 0, 0, 16, meshData(), 0, 1, '{}')
  manager.commitAfterRender()
  const previous = manager.entries.get('0,0,0')
  assert.equal(manager.mesh.getVisibleAt(previous.instanceId), true)

  manager.stageInstall('0,0,0', 0, 0, 0, 16, meshData(), 0, 2, '{}')
  const replacement = manager.pendingEntries.get('0,0,0').entry
  assert.equal(manager.mesh.getVisibleAt(previous.instanceId), true)
  assert.equal(manager.mesh.getVisibleAt(replacement.instanceId), false)

  manager.commitAfterRender()
  assert.equal(manager.entries.get('0,0,0'), replacement)
  assert.equal(manager.mesh.getVisibleAt(replacement.instanceId), true)
  assert.equal(replacement.visible, true, 'the entry state matches the visible BatchedMesh instance')
  manager.dispose()
})

test('transparent geometry batches separately and swaps visibility after render', () => {
  const scene = { add() {}, remove() {} }
  const manager = new BatchManager(scene, new MeshBasicMaterial(), {
    maxInstances: 4,
    transparentMaterial: new MeshBasicMaterial({ transparent: true }),
  })
  const data = { ...meshData(), transparent: meshData(), isSolid: false }

  manager.stageInstall('0,0,0', 0, 0, 0, 16, data, 0, 1, '{}')
  manager.commitAfterRender()
  const entry = manager.entries.get('0,0,0')
  assert.ok(entry.opaque && entry.transparent)
  assert.equal(manager.mesh.getVisibleAt(entry.opaque.instanceId), true)
  assert.equal(manager.transparentMesh.getVisibleAt(entry.transparent.instanceId), true)
  assert.equal(manager.triangleCount, 4)

  manager.setVisible('0,0,0', false)
  assert.equal(manager.mesh.getVisibleAt(entry.opaque.instanceId), false)
  assert.equal(manager.transparentMesh.getVisibleAt(entry.transparent.instanceId), false)
  manager.dispose()
})
