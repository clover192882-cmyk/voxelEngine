const percentile = (sorted, p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)] : 0

export class PerformanceMonitor {
  constructor(limit = 240) {
    this.limit = limit
    this.frames = new Float32Array(limit)
    this.count = 0
    this.index = 0
    this.lastTime = 0
    this.fps = 0
    this.gpuFrames = new Float32Array(120)
    this.gpuCount = 0
    this.gpuIndex = 0
  }

  sample(now, cpuMs) {
    let frameIntervalMs = null
    this.frames[this.index] = cpuMs
    this.index = (this.index + 1) % this.limit
    this.count = Math.min(this.count + 1, this.limit)
    if (this.lastTime && now > this.lastTime) {
      frameIntervalMs = now - this.lastTime
      const instantFps = 1000 / frameIntervalMs
      this.fps = this.fps ? this.fps * 0.85 + instantFps * 0.15 : instantFps
    }
    this.lastTime = now
    return frameIntervalMs
  }

  sampleGpu(gpuMs) {
    if (!Number.isFinite(gpuMs) || gpuMs <= 0) return
    this.gpuFrames[this.gpuIndex] = gpuMs
    this.gpuIndex = (this.gpuIndex + 1) % this.gpuFrames.length
    this.gpuCount = Math.min(this.gpuCount + 1, this.gpuFrames.length)
  }

  getStats() {
    const sorted = Array.from(this.frames.subarray(0, this.count)).sort((a, b) => a - b)
    const mean = sorted.length ? sorted.reduce((sum, value) => sum + value, 0) / sorted.length : 0
    const gpuSorted = Array.from(this.gpuFrames.subarray(0, this.gpuCount)).sort((a, b) => a - b)
    const gpuMs = gpuSorted.length ? gpuSorted.reduce((sum, value) => sum + value, 0) / gpuSorted.length : null
    return {
      fps: this.fps,
      cpuMs: mean,
      p95Ms: percentile(sorted, 0.95),
      p99Ms: percentile(sorted, 0.99),
      gpuMs,
      gpuP95Ms: gpuSorted.length ? percentile(gpuSorted, 0.95) : null,
      gpuP99Ms: gpuSorted.length ? percentile(gpuSorted, 0.99) : null,
      gpuSampleCount: this.gpuCount,
    }
  }

  getGpuSamples() { return Array.from(this.gpuFrames.subarray(0, this.gpuCount)) }
}
