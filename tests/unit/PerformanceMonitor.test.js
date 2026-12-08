import test from 'node:test'
import assert from 'node:assert/strict'
import { PerformanceMonitor } from '../../src/engine/diagnostics/PerformanceMonitor.js'

test('CPU and asynchronous GPU statistics report averages and tail percentiles', () => {
  const monitor = new PerformanceMonitor(4)
  monitor.sample(100, 1)
  monitor.sample(116, 2)
  monitor.sampleGpu(1)
  monitor.sampleGpu(3)
  const stats = monitor.getStats()
  assert.equal(stats.fps, 62.5)
  assert.equal(stats.cpuMs, 1.5)
  assert.equal(stats.p95Ms, 2)
  assert.equal(stats.gpuMs, 2)
  assert.equal(stats.gpuP95Ms, 3)
  assert.equal(stats.gpuSampleCount, 2)
})
