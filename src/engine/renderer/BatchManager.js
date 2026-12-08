import { BatchedMesh, BufferAttribute, BufferGeometry } from './webgl/Resources.js'
import { Matrix4 } from './webgl/Math.js'

class BatchLayer {
  constructor(scene, material, maxInstances, vertexCapacity, indexCapacity, renderOrder = 0) {
    this.scene = scene
    this.vertexCapacity = vertexCapacity
    this.indexCapacity = indexCapacity
    this.mesh = new BatchedMesh(maxInstances, vertexCapacity, indexCapacity, material)
    this.mesh.frustumCulled = false
    this.mesh.perObjectFrustumCulled = true
    this.mesh.renderOrder = renderOrder
    this.mesh.name = renderOrder === 0 ? 'voxel-terrain-opaque' : 'voxel-terrain-water'
    this.mesh.castShadow = renderOrder === 0
    this.mesh.receiveShadow = renderOrder === 0
    this.scene.add(this.mesh)
  }

  addSection(sx, sy, sz, size, data, lodStep, visible) {
    if (!data?.indices?.length) return null
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(data.positions, 3))
    geometry.setAttribute('uv', new BufferAttribute(data.uvs, 2))
    const tileAttribute = new BufferAttribute(data.tiles, 1)
    geometry.setAttribute('tile', tileAttribute)
    geometry.setAttribute('aLayer', tileAttribute)
    geometry.setAttribute('lodLevel', new BufferAttribute(new Float32Array(data.positions.length / 3).fill(Math.log2(lodStep)), 1))
    geometry.setIndex(new BufferAttribute(data.indices, 1))
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
    this.reserve(data.positions.length / 3, data.indices.length)
    const geometryId = this.mesh.addGeometry(geometry)
    const instanceId = this.mesh.addInstance(geometryId)
    this.mesh.setMatrixAt(instanceId, new Matrix4().makeTranslation(sx * size, sy * size, sz * size))
    this.mesh.setVisibleAt(instanceId, visible)
    const bytes = data.positions.byteLength + data.uvs.byteLength + data.tiles.byteLength + data.indices.byteLength
    return { geometry, geometryId, instanceId, quads: data.quadCount, bytes }
  }

  setVisible(slot, visible) {
    if (slot) this.mesh.setVisibleAt(slot.instanceId, visible)
  }

  deleteSlot(slot) {
    if (!slot) return
    this.mesh.deleteGeometry(slot.geometryId)
    slot.geometry.dispose()
  }

  reserve(vertices, indices) {
    const mesh = this.mesh
    if (mesh.unusedVertexCount >= vertices && mesh.unusedIndexCount >= indices) return
    mesh.optimize()
    const usedVertices = this.vertexCapacity - mesh.unusedVertexCount
    const usedIndices = this.indexCapacity - mesh.unusedIndexCount
    const wantVertices = Math.ceil((usedVertices + vertices) * 1.3)
    const wantIndices = Math.ceil((usedIndices + indices) * 1.3)
    if (wantVertices <= this.vertexCapacity && wantIndices <= this.indexCapacity) return
    this.vertexCapacity = Math.max(this.vertexCapacity, wantVertices)
    this.indexCapacity = Math.max(this.indexCapacity, wantIndices)
    mesh.setGeometrySize(this.vertexCapacity, this.indexCapacity)
  }

  dispose() {
    this.scene.remove(this.mesh)
    this.mesh.dispose()
  }
}

/** Owns replaceable opaque and transparent GPU geometries per independently streamed section. */
export class BatchManager {
  constructor(scene, material, { maxInstances = 1024, transparentMaterial = null } = {}) {
    this.scene = scene
    this.material = material
    this.entries = new Map()
    this.entriesVersion = 0
    this.pendingEntries = new Map()
    this.opaqueLayer = new BatchLayer(scene, material, maxInstances, 180000, 270000, 0)
    this.mesh = this.opaqueLayer.mesh
    this.transparentLayer = transparentMaterial
      ? new BatchLayer(scene, transparentMaterial, maxInstances, 48000, 72000, 1)
      : null
    this.transparentMesh = this.transparentLayer?.mesh ?? null
  }

  stageInstall(key, sx, sy, sz, size, data, revision, lodStep, boundaryKey) {
    this.discardPending(key)
    const previous = this.entries.get(key) ?? null
    const hasOpaque = Boolean(data.indices?.length)
    const hasTransparent = Boolean(this.transparentLayer && data.transparent?.indices?.length)
    if (!hasOpaque && !hasTransparent) {
      this.pendingEntries.set(key, {
        previous,
        entry: {
          sx, sy, sz, size,
          geometry: null,
          opaque: null,
          transparent: null,
          isSolid: Boolean(data.isSolid),
          revision,
          lodStep,
          boundaryKey,
          quads: 0,
          bytes: 0,
          visible: false,
        },
        visible: false,
      })
      return
    }
    // Replacements stay hidden for one render while their buffers are uploaded;
    // initial meshes can appear immediately because no old mesh can overlap.
    const visible = !(previous?.opaque || previous?.transparent)
    const opaque = hasOpaque ? this.opaqueLayer.addSection(sx, sy, sz, size, data, lodStep, visible) : null
    const transparent = hasTransparent ? this.transparentLayer.addSection(sx, sy, sz, size, data.transparent, lodStep, visible) : null
    const quads = (opaque?.quads ?? 0) + (transparent?.quads ?? 0)
    const bytes = (opaque?.bytes ?? 0) + (transparent?.bytes ?? 0)
    this.pendingEntries.set(key, {
      previous,
      entry: {
        sx, sy, sz, size,
        geometry: opaque?.geometry ?? transparent?.geometry ?? null,
        geometryId: opaque?.geometryId ?? null,
        instanceId: opaque?.instanceId ?? null,
        opaque,
        transparent,
        isSolid: Boolean(data.isSolid),
        revision,
        lodStep,
        boundaryKey,
        quads,
        bytes,
        visible,
      },
      visible,
    })
  }

  /** Switch prepared replacements after Renderer.render has submitted their GPU buffers. */
  commitAfterRender() {
    const committed = []
    for (const [key, pending] of this.pendingEntries) {
      const { previous, entry } = pending
      const hasGeometry = Boolean(entry.opaque || entry.transparent)
      if (hasGeometry && !pending.visible) {
        this.opaqueLayer.setVisible(entry.opaque, true)
        this.transparentLayer?.setVisible(entry.transparent, true)
      }
      entry.visible = hasGeometry
      if (previous?.opaque || previous?.transparent) {
        this.opaqueLayer.setVisible(previous.opaque, false)
        this.transparentLayer?.setVisible(previous.transparent, false)
        this.deleteEntry(previous)
      }
      this.entries.set(key, entry)
      committed.push([key, entry])
    }
    this.pendingEntries.clear()
    if (committed.length) this.entriesVersion++
    return committed
  }

  hasPending(key, lodStep, boundaryKey, revision) {
    const entry = this.pendingEntries.get(key)?.entry
    return entry?.lodStep === lodStep && entry.boundaryKey === boundaryKey && entry.revision === revision
  }

  discardPending(key) {
    const pending = this.pendingEntries.get(key)
    if (pending?.entry) this.deleteEntry(pending.entry)
    this.pendingEntries.delete(key)
  }

  remove(key) {
    this.discardPending(key)
    const entry = this.entries.get(key)
    if (entry) {
      this.deleteEntry(entry)
      this.entries.delete(key)
      this.entriesVersion++
    }
  }

  deleteEntry(entry) {
    this.opaqueLayer.deleteSlot(entry.opaque)
    this.transparentLayer?.deleteSlot(entry.transparent)
  }

  setVisible(key, visible) {
    const entry = this.entries.get(key)
    if (!entry || (!entry.opaque && !entry.transparent)) return
    const nextVisible = Boolean(visible)
    if (entry.visible === nextVisible) return
    this.opaqueLayer.setVisible(entry.opaque, nextVisible)
    this.transparentLayer?.setVisible(entry.transparent, nextVisible)
    entry.visible = nextVisible
  }

  dispose() {
    for (const key of [...this.pendingEntries.keys()]) this.discardPending(key)
    for (const key of [...this.entries.keys()]) this.remove(key)
    this.opaqueLayer.dispose()
    this.transparentLayer?.dispose()
  }
  get triangleCount() { let total = 0; for (const entry of this.entries.values()) total += entry.quads * 2; return total }
  get estimatedBytes() { let total = 0; for (const entry of this.entries.values()) total += entry.bytes; return total }
}
