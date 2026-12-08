/** Adjusts pixel ratio from GPU timings, with frame timing as a fallback. */
export class AdaptiveResolution {
  constructor(renderer, { enabled, minPixelRatio, maxPixelRatio, targetFPS, targetGpuMs }) {
    this.renderer = renderer
    this.enabled = enabled
    this.min = minPixelRatio
    this.max = maxPixelRatio
    this.targetFPS = targetFPS
    this.targetGpuMs = targetGpuMs
    this.current = renderer.pixelRatio
    this.averageGpuMs = null
    this.averageFrameMs = null
    this.timingSource = null
    this.highSamples = 0
    this.lowSamples = 0
    this.cooldown = 0
    this.adjustments = 0
    this.performanceTier = 2
    this.qualityHighSamples = 0
    this.qualityLowSamples = 0
  }

  /** Steps adaptive shader/effect quality tier down when over budget or back up when headroom returns. */
  updatePerformanceTier(overBudget, underBudget) {
    if (overBudget) {
      this.qualityHighSamples++
      this.qualityLowSamples = 0
      if (this.qualityHighSamples >= 3 && this.performanceTier > 0) {
        this.performanceTier--
        this.renderer.setAdaptivePerformanceTier?.(this.performanceTier)
        this.qualityHighSamples = 0
      }
    } else if (underBudget) {
      this.qualityLowSamples++
      this.qualityHighSamples = 0
      if (this.qualityLowSamples >= 120 && this.performanceTier < 2) {
        this.performanceTier++
        this.renderer.setAdaptivePerformanceTier?.(this.performanceTier)
        this.qualityLowSamples = 0
      }
    } else {
      this.qualityHighSamples = 0
      this.qualityLowSamples = 0
    }
  }

  /** Updates pixel ratio hysteresis and applies resolution scaling when cooldown expires. */
  stepResolution(averageMs, budgetMs, { overThreshold = 1.04, underThreshold = 0.72, upSamples = 45, upCooldown = 30 } = {}) {
    if (averageMs > budgetMs * overThreshold) {
      this.highSamples++
      this.lowSamples = 0
    } else if (averageMs < budgetMs * underThreshold) {
      this.lowSamples++
      this.highSamples = 0
    } else {
      this.highSamples = 0
      this.lowSamples = 0
    }

    if (this.cooldown > 0) return
    const heavilyOverBudget = averageMs > budgetMs * 1.6
    const downscaleSamples = heavilyOverBudget ? 2 : 5
    if (this.highSamples >= downscaleSamples && this.current > this.min + 0.005) {
      const reduction = heavilyOverBudget ? 0.82 : 0.9
      this.setRatio(Math.max(this.min, this.current * reduction), heavilyOverBudget ? 10 : 30)
      this.highSamples = 0
    } else if (this.lowSamples >= upSamples && this.current < this.max - 0.005) {
      this.setRatio(Math.min(this.max, this.current + Math.max(0.025, this.max * 0.025)), upCooldown)
      this.lowSamples = 0
    }
  }

  sample(gpuMs, cpuMs, frameIntervalMs = null) {
    if (!this.enabled) return
    if (!Number.isFinite(gpuMs) || gpuMs <= 0) {
      this.sampleFrameTime(cpuMs, frameIntervalMs)
      return
    }
    this.timingSource = 'gpu'
    this.averageGpuMs = this.averageGpuMs === null ? gpuMs : this.averageGpuMs * 0.82 + gpuMs * 0.18
    this.cooldown = Math.max(0, this.cooldown - 1)

    this.updatePerformanceTier(
      this.averageGpuMs > this.targetGpuMs * 1.3,
      this.averageGpuMs < this.targetGpuMs * 0.78,
    )

    // A slow CPU frame with a healthy GPU time is not a reason to lower resolution.
    const cpuBound = cpuMs > 1000 / this.targetFPS * 0.9 && this.averageGpuMs < this.targetGpuMs * 0.8
    if (cpuBound) { this.highSamples = 0; this.lowSamples = 0; return }

    this.stepResolution(this.averageGpuMs, this.targetGpuMs)
  }

  sampleFrameTime(cpuMs, frameIntervalMs) {
    if (!Number.isFinite(frameIntervalMs) || frameIntervalMs <= 0) return
    this.timingSource = 'frame'
    this.averageFrameMs = this.averageFrameMs === null
      ? frameIntervalMs
      : this.averageFrameMs * 0.82 + frameIntervalMs * 0.18
    this.cooldown = Math.max(0, this.cooldown - 1)

    const targetFrameMs = 1000 / this.targetFPS
    this.updatePerformanceTier(
      this.averageFrameMs > targetFrameMs * 1.3,
      this.averageFrameMs < targetFrameMs * 0.88,
    )

    // Lowering resolution cannot fix work that is already consuming the entire frame on the CPU.
    if (cpuMs >= targetFrameMs * 0.9 && this.averageFrameMs < cpuMs * 1.35) {
      this.highSamples = 0
      this.lowSamples = 0
      return
    }

    this.stepResolution(this.averageFrameMs, targetFrameMs, {
      overThreshold: 1.15,
      underThreshold: 1.05,
      upSamples: 120,
      upCooldown: 30,
    })
  }

  setRatio(ratio, cooldown = 30) {
    if (Math.abs(ratio - this.current) < 0.005) return
    this.current = ratio
    this.cooldown = cooldown
    this.adjustments++
    this.renderer.setPixelRatio(ratio)
  }

  getStats() {
    return {
      enabled: this.enabled,
      currentPixelRatio: this.current,
      minPixelRatio: this.min,
      maxPixelRatio: this.max,
      targetGpuMs: this.targetGpuMs,
      averageGpuMs: this.averageGpuMs,
      averageFrameMs: this.averageFrameMs,
      timingSource: this.timingSource,
      adjustments: this.adjustments,
      performanceTier: this.performanceTier,
    }
  }
}
