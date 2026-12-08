const quantile = (values, p) => {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)]
}

/** Records repeatable frame, scene, device and camera-path data for JSON comparison. */
export class BenchmarkRunner {
  constructor(engine, { maxDurationMs = 30 * 60 * 1000 } = {}) {
    this.engine = engine
    this.maxDurationMs = maxDurationMs
    this.recording = false
    this.startedAt = 0
    this.lastPathSample = 0
    this.cpuFrameTimes = []
    this.gpuFrameTimes = []
    this.samples = []
    this.result = null
    this.name = ''
  }

  start(name = 'voxel-scene', metadata = {}) {
    if (this.recording) throw new Error('A benchmark is already running')
    const engine = this.engine
    this.name = name
    this.result = null
    this.startedAt = performance.now()
    this.lastPathSample = 0
    this.cpuFrameTimes = []
    this.gpuFrameTimes = []
    this.samples = []
    this.metadata = {
      ...metadata,
      seed: engine.world.seed,
      world: { sectionSize: engine.config.world.sectionSize, height: engine.config.world.height, viewRadius: engine.config.world.viewRadius, farRadius: engine.config.world.farRadius },
      renderer: { ...engine.config.renderer, pixelRatio: engine.renderer.renderer.getPixelRatio() },
      meshing: { ...engine.config.meshing },
      browser: navigator.userAgent,
      device: { hardwareConcurrency: engine.capabilities.hardwareConcurrency, deviceMemory: engine.capabilities.deviceMemory },
      gpu: { renderer: engine.capabilities.renderer, vendor: engine.capabilities.vendor, webgl2: engine.capabilities.webgl2 },
      resolution: { width: engine.renderer.renderer.domElement.width, height: engine.renderer.renderer.domElement.height },
    }
    this.recording = true
    engine.events.emit('benchmarkstart', { name, metadata: this.metadata })
  }

  record(now, cpuMs, gpuMs = null) {
    if (!this.recording) return
    const elapsedMs = now - this.startedAt
    this.cpuFrameTimes.push(cpuMs)
    if (Number.isFinite(gpuMs) && gpuMs > 0) this.gpuFrameTimes.push(gpuMs)
    if (now - this.lastPathSample >= 100) {
      this.lastPathSample = now
      const camera = this.engine.renderer.camera
      const world = this.engine.world.getStats()
      const performance = this.engine.performance.getStats()
      this.samples.push({
        elapsedMs: Math.round(elapsedMs),
        camera: [camera.position.x, camera.position.y, camera.position.z, camera.rotation.y, camera.rotation.x].map((n) => Number(n.toFixed(3))),
        fps: Number(performance.fps.toFixed(2)),
        cpuMs: Number(cpuMs.toFixed(3)),
        visibleSections: world.visibleSections,
        renderableSections: world.renderableSections,
        drawCalls: this.engine.renderer.renderer.info.render.calls,
        triangles: this.engine.renderer.renderer.info.render.triangles,
        workerJobs: world.activeWorkers,
        queuedJobs: world.queuedJobs,
        meshBytes: world.meshBytes,
        lodDistribution: world.lodDistribution,
        gpuMs: performance.gpuMs,
        uploadMs: world.uploadMs,
        uploadQueue: world.uploadQueue,
        meshMs: world.meshMs,
      })
    }
    if (elapsedMs >= this.maxDurationMs) this.stop()
  }

  stop() {
    if (!this.recording) return this.result
    const endedAt = performance.now()
    this.recording = false
    const sorted = [...this.cpuFrameTimes].sort((a, b) => a - b)
    const gpuSorted = [...this.gpuFrameTimes].sort((a, b) => a - b)
    this.result = {
      schemaVersion: 1,
      name: this.name,
      startedAt: new Date(Date.now() - (endedAt - this.startedAt)).toISOString(),
      durationMs: Math.round(endedAt - this.startedAt),
      frameCount: sorted.length,
      frameTimeMs: {
        average: sorted.length ? sorted.reduce((sum, value) => sum + value, 0) / sorted.length : 0,
        p95: quantile(sorted, 0.95),
        p99: quantile(sorted, 0.99),
      },
      gpuFrameTimeMs: {
        samples: gpuSorted.length,
        average: gpuSorted.length ? gpuSorted.reduce((sum, value) => sum + value, 0) / gpuSorted.length : null,
        p95: gpuSorted.length ? quantile(gpuSorted, 0.95) : null,
        p99: gpuSorted.length ? quantile(gpuSorted, 0.99) : null,
      },
      configuration: this.metadata,
      cameraAndRuntimeSamples: this.samples,
    }
    this.engine.events.emit('benchmarkend', this.result)
    return this.result
  }

  exportJSON() {
    if (this.recording) this.stop()
    if (!this.result) throw new Error('No benchmark result is available to export')
    return JSON.stringify(this.result, null, 2)
  }
}
