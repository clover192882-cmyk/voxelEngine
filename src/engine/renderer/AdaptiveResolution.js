/** Adjusts pixel ratio from asynchronous GPU timings with hysteresis and slow recovery. */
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
    this.highSamples = 0
    this.lowSamples = 0
    this.cooldown = 0
    this.adjustments = 0
    this.performanceTier = 2
    this.qualityHighSamples = 0
    this.qualityLowSamples = 0
  }

  sample(gpuMs, cpuMs) {
    if (!this.enabled || !Number.isFinite(gpuMs) || gpuMs <= 0) return
    this.averageGpuMs = this.averageGpuMs === null ? gpuMs : this.averageGpuMs * 0.82 + gpuMs * 0.18
    this.cooldown = Math.max(0, this.cooldown - 1)

    if (this.averageGpuMs > this.targetGpuMs * 1.3) {
      this.qualityHighSamples++
      this.qualityLowSamples = 0
      if (this.qualityHighSamples >= 3 && this.performanceTier > 0) {
        this.performanceTier--
        this.renderer.setAdaptivePerformanceTier?.(this.performanceTier)
        this.qualityHighSamples = 0
      }
    } else if (this.averageGpuMs < this.targetGpuMs * 0.78) {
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

    // A slow CPU frame with a healthy GPU time is not a reason to lower resolution.
    const cpuBound = cpuMs > 1000 / this.targetFPS * 0.9 && this.averageGpuMs < this.targetGpuMs * 0.8
    if (cpuBound) { this.highSamples = 0; this.lowSamples = 0; return }

    if (this.averageGpuMs > this.targetGpuMs * 1.04) {
      this.highSamples++
      this.lowSamples = 0
    } else if (this.averageGpuMs < this.targetGpuMs * 0.72) {
      this.lowSamples++
      this.highSamples = 0
    } else {
      this.highSamples = 0
      this.lowSamples = 0
    }

    if (this.cooldown > 0) return
    const heavilyOverBudget = this.averageGpuMs > this.targetGpuMs * 1.6
    const downscaleSamples = heavilyOverBudget ? 2 : 5
    if (this.highSamples >= downscaleSamples && this.current > this.min + 0.005) {
      const reduction = heavilyOverBudget ? 0.82 : 0.9
      this.setRatio(Math.max(this.min, this.current * reduction), heavilyOverBudget ? 10 : 30)
      this.highSamples = 0
    } else if (this.lowSamples >= 45 && this.current < this.max - 0.005) {
      this.setRatio(Math.min(this.max, this.current + Math.max(0.025, this.max * 0.025)))
      this.lowSamples = 0
    }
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
      adjustments: this.adjustments,
    }
  }
}
