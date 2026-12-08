import { Box3, Frustum, Matrix4, Vector3 } from '../renderer/webgl/Math.js'
import { sectionKey } from '../world/WorldCoordinates.js'

/**
 * Evaluates section visibility using hierarchical column frustum culling
 * followed by conservative solid-neighbor occlusion culling.
 */
export class VisibilityManager {
  constructor(sectionSize, worldHeight) {
    this.sectionSize = sectionSize
    this.worldHeight = worldHeight
    this.frustum = new Frustum()
    this.frustumMatrix = new Matrix4()
    this.columnBox = new Box3()
    this.sectionBox = new Box3()
    this.min = new Vector3()
    this.max = new Vector3()
    this.columnCacheVersion = -1
    this.columnCache = new Map()
    this.stats = {
      visibleSections: 0,
      visibleTransparentSections: 0,
      frustumCulledSections: 0,
      occlusionCulledSections: 0,
      parentColumnsTested: 0,
      parentColumnsRejected: 0,
    }
  }

  evaluate(camera, batches) {
    camera.updateMatrixWorld()
    this.frustumMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.frustumMatrix)

    if (this.columnCacheVersion !== batches.entriesVersion) {
      this.columnCache.clear()
      for (const [key, entry] of batches.entries) {
        if (!entry.opaque && !entry.transparent) continue
        const colKey = `${entry.sx},${entry.sz}`
        let column = this.columnCache.get(colKey)
        if (!column) {
          column = { sx: entry.sx, sz: entry.sz, entries: [] }
          this.columnCache.set(colKey, column)
        }
        column.entries.push([key, entry])
      }
      this.columnCacheVersion = batches.entriesVersion
    }

    let visibleSections = 0
    let visibleTransparentSections = 0
    let frustumCulledSections = 0
    let occlusionCulledSections = 0
    let parentColumnsTested = 0
    let parentColumnsRejected = 0

    const size = this.sectionSize
    const cam = camera.position

    for (const { sx, sz, entries } of this.columnCache.values()) {
      parentColumnsTested++
      const x0 = sx * size, z0 = sz * size
      this.min.set(x0, 0, z0)
      this.max.set(x0 + size, this.worldHeight, z0 + size)
      this.columnBox.set(this.min, this.max)

      if (!this.frustum.intersectsBox(this.columnBox)) {
        parentColumnsRejected++
        for (const [key] of entries) {
          batches.setVisible(key, false)
          frustumCulledSections++
        }
        continue
      }

      for (const [key, entry] of entries) {
        const y0 = entry.sy * size
        this.min.set(x0, y0, z0)
        this.max.set(x0 + size, y0 + size, z0 + size)
        this.sectionBox.set(this.min, this.max)
        if (!this.frustum.intersectsBox(this.sectionBox)) {
          batches.setVisible(key, false)
          frustumCulledSections++
          continue
        }

        if (this.isConservativelyOccluded(entry, cam, batches.entries)) {
          batches.setVisible(key, false)
          occlusionCulledSections++
          continue
        }

        batches.setVisible(key, true)
        visibleSections++
        if (entry.transparent) visibleTransparentSections++
      }
    }

    this.stats = {
      visibleSections,
      visibleTransparentSections,
      frustumCulledSections,
      occlusionCulledSections,
      parentColumnsTested,
      parentColumnsRejected,
    }
    return this.stats
  }

  isConservativelyOccluded(entry, cam, entries) {
    const size = this.sectionSize
    const minX = entry.sx * size, maxX = minX + size
    const minY = entry.sy * size, maxY = minY + size
    const minZ = entry.sz * size, maxZ = minZ + size

    if (cam.x >= minX - 1 && cam.x <= maxX + 1 && cam.y >= minY - 1 && cam.y <= maxY + 1 && cam.z >= minZ - 1 && cam.z <= maxZ + 1) {
      return false
    }

    let checked = 0
    const isSolidNeighbor = (nx, ny, nz) => {
      checked++
      const neighbor = entries.get(sectionKey(nx, ny, nz))
      return Boolean(neighbor?.isSolid && neighbor.lodStep <= entry.lodStep)
    }

    if (cam.x < minX && !isSolidNeighbor(entry.sx - 1, entry.sy, entry.sz)) return false
    if (cam.x > maxX && !isSolidNeighbor(entry.sx + 1, entry.sy, entry.sz)) return false
    if (cam.y < minY && !isSolidNeighbor(entry.sx, entry.sy - 1, entry.sz)) return false
    if (cam.y > maxY && !isSolidNeighbor(entry.sx, entry.sy + 1, entry.sz)) return false
    if (cam.z < minZ && !isSolidNeighbor(entry.sx, entry.sy, entry.sz - 1)) return false
    if (cam.z > maxZ && !isSolidNeighbor(entry.sx, entry.sy, entry.sz + 1)) return false

    return checked > 0
  }
}
