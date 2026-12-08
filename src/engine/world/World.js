import { BatchManager } from '../renderer/BatchManager.js'
import { PriorityQueue } from '../streaming/PriorityQueue.js'
import { WorkerPool } from '../streaming/WorkerPool.js'
import { VisibilityManager } from '../visibility/VisibilityManager.js'
import { makeBlockReader } from './generation/Generator.js'
import { BLOCKS, BlockRegistry } from './BlockRegistry.js'
import { sectionKey, voxelKey, localOf } from './WorldCoordinates.js'

export class World {
  constructor({ config, renderer, capabilities, storage, events, generator }) {
    this.config = config
    this.size = config.world.sectionSize
    this.seed = config.seed >>> 0
    this.height = config.world.height
    this.radius = config.world.viewRadius
    this.farRadius = config.world.farRadius
    this.maxEdits = config.world.maxEdits
    this.registry = new BlockRegistry()
    for (const definition of config.blocks) this.registry.register(definition)
    this.blockSnapshot = this.registry.seal()
    this.generator = generator
    this.generatorId = generator.id ?? 'application-generator'
    this.generatorVersion = String(generator.version ?? '1')
    this.baseBlockReader = generator.createBlockReader({
      seed: this.seed,
      height: this.height,
      options: generator.options ?? {},
      blocks: this.blockSnapshot,
    })
    this.storage = storage
    this.storage.attachWorld(this)
    this.events = events
    this.renderer = renderer
    this.edits = new Map()
    this.editsBySection = new Map()
    this.revisions = new Map()
    this.requested = new Map()
    this.loaded = new Map()
    this.completed = []
    this.desired = new Set()
    this.desiredLevels = new Map()
    this.desiredBoundaryKeys = new Map()
    this.lastCenter = null
    this.jobQueue = new PriorityQueue()
    const workerLimit = Math.max(1, Math.min(config.streaming.maxWorkers, Math.max(1, capabilities.hardwareConcurrency - 1)))
    this.workers = new WorkerPool({
      size: workerLimit,
      generator,
      onResult: (result) => this.acceptResult(result),
      onError: (error) => events.emit('error', error),
    })
    const maxInstances = (2 * (this.farRadius + 1) + 1) ** 2 * (this.height / this.size)
    this.batches = new BatchManager(renderer.scene, renderer.material, {
      maxInstances: Math.max(1024, maxInstances),
      transparentMaterial: renderer.transparentMaterial,
    })
    renderer.applyEnvironmentMaterials()
    this.visibility = new VisibilityManager(this.size, this.height)
    this.uploadBudgetMs = config.streaming.uploadBudgetMs
    this.maxPendingJobs = config.streaming.maxPendingJobs
    this.saveTimer = 0
    this.lastSave = 0
    this.lastError = null
    this.frameTimes = []
    this.visibleSectionCount = 0
    this.lastInstallMs = 0
    this.maxInstallMs = 0
    this.meshTimes = new Float32Array(120)
    this.meshTimeCount = 0
    this.meshTimeIndex = 0
    this.editLimitWarningSent = false
  }

  loadEdits(edits = []) {
    this.edits.clear()
    this.editsBySection.clear()
    let rejected = 0
    for (const [x, y, z, id] of edits) {
      if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || !Number.isSafeInteger(z) || y < 0 || y >= this.height || !this.registry.byId.has(id)) { rejected++; continue }
      const key = voxelKey(x, y, z)
      if (!this.edits.has(key) && this.edits.size >= this.maxEdits) { rejected++; continue }
      this.edits.set(key, id)
      const sx = Math.floor(x / this.size), sy = Math.floor(y / this.size), sz = Math.floor(z / this.size)
      const section = sectionKey(sx, sy, sz)
      let sectionEdits = this.editsBySection.get(section)
      if (!sectionEdits) this.editsBySection.set(section, sectionEdits = new Map())
      sectionEdits.set(key, id)
      this.revisions.set(section, 1)
    }
    if (rejected) this.events.emit('warning', `${rejected} invalid or over-limit saved voxel edits were ignored.`)
  }

  setEditRecord(x, y, z, blockId) {
    const key = voxelKey(x, y, z)
    const section = sectionKey(Math.floor(x / this.size), Math.floor(y / this.size), Math.floor(z / this.size))
    if (blockId === null) {
      this.edits.delete(key)
      const sectionEdits = this.editsBySection.get(section)
      sectionEdits?.delete(key)
      if (sectionEdits?.size === 0) this.editsBySection.delete(section)
      return
    }
    this.edits.set(key, blockId)
    let sectionEdits = this.editsBySection.get(section)
    if (!sectionEdits) this.editsBySection.set(section, sectionEdits = new Map())
    sectionEdits.set(key, blockId)
  }

  getWorkerEdits(sx, sy, sz, lodStep = 1) {
    // Meshing reads a padded shell around each section. Include edits from
    // neighboring sections in that shell or boundary faces can stay hidden.
    const minX = sx * this.size - lodStep
    const maxX = (sx + 1) * this.size + lodStep - 1
    const minY = Math.max(0, sy * this.size - 1)
    const maxY = Math.min(this.height - 1, (sy + 1) * this.size + 1)
    const minZ = sz * this.size - lodStep
    const maxZ = (sz + 1) * this.size + lodStep - 1
    const edits = []
    for (let editSx = Math.floor(minX / this.size); editSx <= Math.floor(maxX / this.size); editSx++) {
      for (let editSy = Math.floor(minY / this.size); editSy <= Math.floor(maxY / this.size); editSy++) {
        for (let editSz = Math.floor(minZ / this.size); editSz <= Math.floor(maxZ / this.size); editSz++) {
          const sectionEdits = this.editsBySection.get(sectionKey(editSx, editSy, editSz))
          if (!sectionEdits) continue
          for (const [key, id] of sectionEdits) {
            const [x, y, z] = key.split(',').map(Number)
            if (x >= minX && x <= maxX && y >= minY && y <= maxY && z >= minZ && z <= maxZ) {
              edits.push([x, y, z, id])
            }
          }
        }
      }
    }
    return edits
  }

  lodForRing(ring, previousStep = null) {
    if (previousStep === 1 && ring <= this.radius + 1) return 1
    if (previousStep === 2 && ring >= this.radius && ring <= this.radius + 4) return 2
    if (previousStep === 4 && ring >= this.radius + 3 && ring <= this.radius + 8) return 4
    if (previousStep === 8 && ring >= this.radius + 7) return 8
    return ring <= this.radius ? 1 : ring <= this.radius + 3 ? 2 : ring <= this.radius + 7 ? 4 : 8
  }

  sectionBoundaryFlags(sx, sy, sz) {
    const currentStep = this.desiredLevels.get(sectionKey(sx, sy, sz)) ?? 1
    const shouldOpen = (nx, nz) => {
      const neighborKey = sectionKey(nx, sy, nz)
      if (!this.desired.has(neighborKey)) return true
      return this.desiredLevels.get(neighborKey) !== currentStep
    }
    return {
      xNeg: shouldOpen(sx - 1, sz),
      xPos: shouldOpen(sx + 1, sz),
      zNeg: shouldOpen(sx, sz - 1),
      zPos: shouldOpen(sx, sz + 1),
    }
  }

  getBlock(x, y, z) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return BLOCKS.AIR
    const key = voxelKey(Math.floor(x), Math.floor(y), Math.floor(z))
    if (this.edits.has(key)) return this.edits.get(key)
    if (y < 0 || y >= this.height) return BLOCKS.AIR
    return this.baseBlockReader(Math.floor(x), Math.floor(y), Math.floor(z))
  }

  setBlock(x, y, z, blockId) {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z)
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || !Number.isSafeInteger(z) || y < 0 || y >= this.height) return false
    if (!this.registry.byId.has(blockId) || blockId === BLOCKS.AIR && this.getBlock(x, y, z) === BLOCKS.AIR) return false
    const key = voxelKey(x, y, z)
    if (this.getBlock(x, y, z) === blockId) return false
    const natural = this.baseBlockReader(x, y, z)
    if (blockId !== natural && !this.edits.has(key) && this.edits.size >= this.maxEdits) {
      if (!this.editLimitWarningSent) {
        this.events.emit('warning', `The world edit limit (${this.maxEdits}) has been reached.`)
        this.editLimitWarningSent = true
      }
      return false
    }
    if (blockId === natural) this.setEditRecord(x, y, z, null)
    else this.setEditRecord(x, y, z, blockId)
    if (this.edits.size < this.maxEdits) this.editLimitWarningSent = false
    const sx = Math.floor(x / this.size), sy = Math.floor(y / this.size), sz = Math.floor(z / this.size)
    this.invalidate(sx, sy, sz)
    const lx = localOf(x, this.size), ly = localOf(y, this.size), lz = localOf(z, this.size)
    if (lx === 0) this.invalidate(sx - 1, sy, sz)
    if (lx === this.size - 1) this.invalidate(sx + 1, sy, sz)
    if (ly === 0 && sy > 0) this.invalidate(sx, sy - 1, sz)
    if (ly === this.size - 1 && sy < this.height / this.size - 1) this.invalidate(sx, sy + 1, sz)
    if (lz === 0) this.invalidate(sx, sy, sz - 1)
    if (lz === this.size - 1) this.invalidate(sx, sy, sz + 1)
    this.scheduleSave()
    this.events.emit('blockchange', { x, y, z, blockId })
    return true
  }

  invalidate(sx, sy, sz) {
    const key = sectionKey(sx, sy, sz)
    const revision = (this.revisions.get(key) ?? 0) + 1
    this.revisions.set(key, revision)
    const requestId = this.requested.get(key)
    if (requestId !== undefined) this.workers.cancelQueued(requestId)
    this.requested.delete(key)
    if (this.desired.has(key)) {
      // Keep the current mesh visible while its replacement is built. Removing
      // it here exposes the entire section as air until the worker finishes.
      this.batches.discardPending(key)
      const lodStep = this.desiredLevels.get(key) ?? 1
      const openSectionBoundaries = this.sectionBoundaryFlags(sx, sy, sz)
      const boundaryKey = JSON.stringify(openSectionBoundaries)
      this.desiredBoundaryKeys.set(key, boundaryKey)
      this.jobQueue.push({ sx, sy, sz, key, lodStep, priority: 0, openSectionBoundaries, boundaryKey })
    } else {
      this.loaded.delete(key)
      this.batches.remove(key)
    }
  }

  scheduleSave() {
    clearTimeout(this.saveTimer)
    this.saveTimer = window.setTimeout(() => this.save(), 900)
  }

  async save() {
    clearTimeout(this.saveTimer)
    const edits = this.editSnapshot()
    const saved = await this.storage.save(this.seed, edits, this.generatorId, this.generatorVersion)
    this.lastSave = Date.now()
    this.lastError = saved ? null : this.storage.lastError
    this.events.emit('save', { saved, error: this.lastError })
    return saved
  }

  editSnapshot() {
    return [...this.edits].map(([key, id]) => [...key.split(',').map(Number), id])
  }

  exportJSON() {
    return JSON.stringify({
      format: 'voxel-engine-world',
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      seed: this.seed,
      generator: { id: this.generatorId, version: this.generatorVersion },
      edits: this.editSnapshot(),
    }, null, 2)
  }

  async importJSON(input) {
    let snapshot
    try { snapshot = typeof input === 'string' ? JSON.parse(input) : input }
    catch { throw new TypeError('World backup is not valid JSON') }
    if (snapshot?.format !== 'voxel-engine-world' || snapshot.schemaVersion !== 1) throw new TypeError('Unsupported world backup format or schema version')
    if (!Number.isSafeInteger(snapshot.seed) || !Array.isArray(snapshot.edits) || snapshot.edits.length > this.maxEdits) {
      throw new RangeError(`World backup must have an integer seed and at most ${this.maxEdits} edits`)
    }
    if (snapshot.generator?.id !== this.generatorId || String(snapshot.generator?.version) !== this.generatorVersion) {
      throw new Error('World backup generator ID or version does not match this application')
    }
    for (const edit of snapshot.edits) {
      if (!Array.isArray(edit) || edit.length !== 4) throw new TypeError('World backup contains an invalid edit record')
      const [x, y, z, id] = edit
      if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || !Number.isSafeInteger(z) || y < 0 || y >= this.height || !this.registry.byId.has(id)) {
        throw new RangeError('World backup contains an out-of-range coordinate or unknown block ID')
      }
    }

    clearTimeout(this.saveTimer)
    this.seed = snapshot.seed >>> 0
    this.baseBlockReader = this.generator.createBlockReader({ seed: this.seed, height: this.height, options: this.generator.options ?? {}, blocks: this.blockSnapshot })
    for (const id of this.requested.values()) this.workers.cancelQueued(id)
    for (const key of new Set([...this.loaded.keys(), ...this.batches.pendingEntries.keys()])) this.batches.remove(key)
    this.loaded.clear()
    this.requested.clear()
    this.completed.length = 0
    this.jobQueue.clear()
    this.desired.clear()
    this.desiredLevels.clear()
    this.desiredBoundaryKeys.clear()
    this.revisions.clear()
    this.loadEdits(snapshot.edits)
    this.lastCenter = null
    this.reconcile(this.renderer.camera.position)
    this.events.emit('worldimport', { seed: this.seed, editCount: this.edits.size })
    const saved = await this.save()
    return { seed: this.seed, editCount: this.edits.size, saved }
  }

  reconcile(cameraPosition) {
    const cx = Math.floor(cameraPosition.x / this.size)
    const cz = Math.floor(cameraPosition.z / this.size)
    const center = `${cx},${cz}`
    if (center === this.lastCenter) return
    this.lastCenter = center
    this.jobQueue.clear()
    this.desired.clear()
    this.desiredLevels.clear()
    this.desiredBoundaryKeys.clear()
    for (const [key] of this.loaded) {
      const [sx, , sz] = key.split(',').map(Number)
      if (Math.abs(sx - cx) > this.farRadius || Math.abs(sz - cz) > this.farRadius) {
        this.loaded.delete(key)
        this.batches.remove(key)
      }
    }
    const sectionRows = this.height / this.size
    for (let sx = cx - this.farRadius; sx <= cx + this.farRadius; sx++) {
      for (let sz = cz - this.farRadius; sz <= cz + this.farRadius; sz++) {
        const ring = Math.max(Math.abs(sx - cx), Math.abs(sz - cz))
        for (let sy = 0; sy < sectionRows; sy++) {
          const key = sectionKey(sx, sy, sz)
          this.desired.add(key)
          const previousStep = this.loaded.get(key)?.lodStep ?? null
          this.desiredLevels.set(key, this.lodForRing(ring, previousStep))
        }
      }
    }
    for (let sx = cx - this.farRadius; sx <= cx + this.farRadius; sx++) {
      for (let sz = cz - this.farRadius; sz <= cz + this.farRadius; sz++) {
        const horizontal = (sx - cx) ** 2 + (sz - cz) ** 2
        for (let sy = 0; sy < sectionRows; sy++) {
          const key = sectionKey(sx, sy, sz)
          const lodStep = this.desiredLevels.get(key)
          const openSectionBoundaries = this.sectionBoundaryFlags(sx, sy, sz)
          const boundaryKey = JSON.stringify(openSectionBoundaries)
          this.desiredBoundaryKeys.set(key, boundaryKey)
          const loaded = this.loaded.get(key)
          if (loaded && loaded.revision === (this.revisions.get(key) ?? 0) && loaded.lodStep === lodStep && loaded.boundaryKey === boundaryKey) continue
          if (this.batches.hasPending(key, lodStep, boundaryKey, this.revisions.get(key) ?? 0)) continue
          if (this.requested.has(key)) {
            const pending = this.workers.pending.get(this.requested.get(key))?.__job
            const queued = this.workers.queue.find((job) => job.id === this.requested.get(key))
            const active = pending ?? queued
            if (active?.lodStep === lodStep && active.boundaryKey === boundaryKey) continue
            this.workers.cancelQueued(this.requested.get(key))
            this.requested.delete(key)
          }
          const priority = horizontal * 4 + Math.abs(sy - 1) * 2
          this.jobQueue.push({
            sx, sy, sz, key, lodStep, priority,
            openSectionBoundaries,
            boundaryKey,
          })
        }
      }
    }
    for (const [key, id] of this.requested) {
      const job = this.workers.pending.get(id)?.__job ?? this.workers.queue.find((candidate) => candidate.id === id)
      if (this.desired.has(key) && job?.lodStep === this.desiredLevels.get(key) && job?.boundaryKey === this.desiredBoundaryKeys.get(key)) continue
      this.workers.cancelQueued(id)
      this.requested.delete(key)
    }
    this.completed = this.completed.filter((result) => this.desired.has(result.key) && result.lodStep === this.desiredLevels.get(result.key) && result.boundaryKey === this.desiredBoundaryKeys.get(result.key) && result.revision === (this.revisions.get(result.key) ?? 0))
    this.events.emit('streamingcenter', { cx, cz })
  }

  pumpJobs() {
    while (this.jobQueue.size && this.workers.activeCount + this.completed.length < this.maxPendingJobs) {
      const job = this.jobQueue.pop()
      if (!job || !this.desired.has(job.key) || this.requested.has(job.key) || job.lodStep !== this.desiredLevels.get(job.key)) continue
      const revision = this.revisions.get(job.key) ?? 0
      const id = this.workers.submit({
        ...job,
        revision,
        size: this.size,
        lodStep: job.lodStep,
        openSectionBoundaries: job.openSectionBoundaries,
        boundaryKey: job.boundaryKey,
        mesher: this.config.meshing.algorithm,
        leafCoverage: this.config.meshing.leafCoverage,
        registry: this.blockSnapshot,
        world: {
          seed: this.seed,
          height: this.height,
          generatorOptions: this.generator.options ?? {},
          edits: this.getWorkerEdits(job.sx, job.sy, job.sz, job.lodStep),
        },
      })
      this.requested.set(job.key, id)
    }
  }

  acceptResult(result) {
    if (this.requested.get(result.key) !== result.id) return
    this.requested.delete(result.key)
    if (result.error) { this.events.emit('error', new Error(result.error)); return }
    if (!this.desired.has(result.key) || result.lodStep !== this.desiredLevels.get(result.key) || result.boundaryKey !== this.desiredBoundaryKeys.get(result.key) || result.revision !== (this.revisions.get(result.key) ?? 0)) return
    if (Number.isFinite(result.meshMs) && result.meshMs >= 0) {
      this.meshTimes[this.meshTimeIndex] = result.meshMs
      this.meshTimeIndex = (this.meshTimeIndex + 1) % this.meshTimes.length
      this.meshTimeCount = Math.min(this.meshTimeCount + 1, this.meshTimes.length)
    }
    this.completed.push(result)
  }

  installCompleted() {
    const start = performance.now()
    let installed = 0
    while (this.completed.length) {
      const result = this.completed.shift()
      if (!this.desired.has(result.key) || result.lodStep !== this.desiredLevels.get(result.key) || result.boundaryKey !== this.desiredBoundaryKeys.get(result.key) || result.revision !== (this.revisions.get(result.key) ?? 0)) continue
      this.batches.stageInstall(result.key, result.sx, result.sy, result.sz, this.size, result.mesh, result.revision, result.lodStep, result.boundaryKey)
      installed++
      if (installed > 0 && performance.now() - start >= this.uploadBudgetMs) break
    }
    this.lastInstallMs = performance.now() - start
    this.maxInstallMs = Math.max(this.maxInstallMs, this.lastInstallMs)
  }

  update(cameraPosition) {
    this.reconcile(cameraPosition)
    this.pumpJobs()
    this.installCompleted()
    const visibility = this.visibility.evaluate(this.renderer.camera, this.batches)
    this.renderer.setSceneColorCaptureEnabled(visibility.visibleTransparentSections > 0)
  }

  /** Commit hidden mesh replacements only after the renderer submitted their buffers. */
  afterRender() {
    for (const [key, entry] of this.batches.commitAfterRender()) {
      if (!this.desired.has(key) || entry.lodStep !== this.desiredLevels.get(key) || entry.boundaryKey !== this.desiredBoundaryKeys.get(key) || entry.revision !== (this.revisions.get(key) ?? 0)) {
        this.batches.remove(key)
        continue
      }
      this.loaded.set(key, { revision: entry.revision, lodStep: entry.lodStep, boundaryKey: entry.boundaryKey })
    }
  }

  getStats() {
    const columns = new Set()
    for (const key of this.loaded.keys()) {
      const [sx, , sz] = key.split(',')
      columns.add(`${sx},${sz}`)
    }
    const vis = this.visibility.stats
    return {
      loadedColumns: columns.size,
      loadedSections: this.loaded.size,
      visibleSections: vis.visibleSections,
      visibleWaterSections: vis.visibleTransparentSections,
      frustumCulledSections: vis.frustumCulledSections,
      occlusionCulledSections: vis.occlusionCulledSections,
      culledSections: vis.frustumCulledSections + vis.occlusionCulledSections,
      parentColumnsRejected: vis.parentColumnsRejected,
      renderableSections: [...this.batches.entries.values()].filter((entry) => (entry.opaque || entry.transparent) && entry.visible).length,
      queuedJobs: this.jobQueue.size + this.workers.queue.length,
      activeWorkers: this.workers.pending.size,
      workerCount: this.workers.workerCount,
      triangles: this.batches.triangleCount,
      meshBytes: this.batches.estimatedBytes,
      uploadQueue: this.completed.length,
      uploadMs: this.lastInstallMs,
      maxUploadMs: this.maxInstallMs,
      meshMs: this.meshTimeCount ? this.meshTimes.subarray(0, this.meshTimeCount).reduce((sum, value) => sum + value, 0) / this.meshTimeCount : 0,
      meshedSectionSamples: this.meshTimeCount,
      lodDistribution: [...this.loaded.values()].reduce((counts, item) => {
        const level = Math.log2(item.lodStep)
        counts[level]++
        return counts
      }, [0, 0, 0, 0]),
      edits: this.edits.size,
    }
  }

  async dispose() {
    clearTimeout(this.saveTimer)
    if (this.edits.size) await this.save()
    this.workers.dispose()
    this.batches.dispose()
    this.completed.length = 0
    this.loaded.clear()
    this.edits.clear()
    this.editsBySection.clear()
    this.requested.clear()
    this.desired.clear()
    this.desiredLevels.clear()
    this.desiredBoundaryKeys.clear()
  }
}
