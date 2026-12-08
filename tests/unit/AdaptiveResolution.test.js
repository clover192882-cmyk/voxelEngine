import test from 'node:test'
import assert from 'node:assert/strict'
import { AdaptiveResolution } from '../../src/engine/renderer/AdaptiveResolution.js'

function createMockRenderer(initialRatio = 1.25) {
  const tiers = []
  const ratios = []
  return {
    pixelRatio: initialRatio,
    tiers,
    ratios,
    setPixelRatio(ratio) {
      this.pixelRatio = ratio
      ratios.push(ratio)
    },
    setAdaptivePerformanceTier(tier) {
      tiers.push(tier)
    },
  }
}

test('AdaptiveResolution steps down quality tier and pixel ratio on frame-time fallback when GPU timer is unavailable', () => {
  const renderer = createMockRenderer(1.25)
  const adaptive = new AdaptiveResolution(renderer, {
    enabled: true,
    minPixelRatio: 0.5,
    maxPixelRatio: 1.25,
    targetFPS: 60,
    targetGpuMs: 11,
  })

  for (let i = 0; i < 6; i++) {
    adaptive.sample(null, 10.6, 38.5)
  }

  const stats = adaptive.getStats()
  assert.equal(stats.timingSource, 'frame')
  assert.ok(stats.performanceTier < 2, 'should step down adaptive performance tier on slow frame intervals')
  assert.ok(renderer.tiers.length >= 1)
  assert.ok(stats.currentPixelRatio < 1.25, 'should downscale pixel ratio when GPU-bound without GPU timer')
  assert.ok(renderer.ratios.length >= 1)
})

test('AdaptiveResolution skips resolution downscale when frame time is purely CPU-bound', () => {
  const renderer = createMockRenderer(1.25)
  const adaptive = new AdaptiveResolution(renderer, {
    enabled: true,
    minPixelRatio: 0.5,
    maxPixelRatio: 1.25,
    targetFPS: 60,
    targetGpuMs: 11,
  })

  for (let i = 0; i < 6; i++) {
    adaptive.sample(null, 22, 23)
  }

  assert.equal(adaptive.getStats().currentPixelRatio, 1.25)
  assert.equal(renderer.ratios.length, 0)
})
