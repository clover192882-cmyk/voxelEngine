import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveEngineConfig } from '../../src/engine/core/EngineConfig.js'

test('default configuration has bounded world and streaming workloads', () => {
  const config = resolveEngineConfig()
  assert.equal(config.world.sectionSize, 16)
  assert.equal(config.world.farRadius, 14)
  assert.equal(config.world.maxEdits, 65536)
  assert.equal(config.streaming.maxPendingJobs, 12)
  assert.equal(config.environment.enabled, false, 'the new environment path is opt-in for existing applications')
  assert.equal(config.environment.shadows, true)
  assert.equal(config.environment.qualityProfile, 'Low')
  assert.equal(config.environment.cloudResolutionScale, 0.25)
})

test('configuration rejects invalid LOD radius and unbounded queue settings', () => {
  assert.throws(() => resolveEngineConfig({ world: { viewRadius: 4, farRadius: 3 } }), /farRadius/)
  assert.throws(() => resolveEngineConfig({ streaming: { maxPendingJobs: 1000 } }), /maxPendingJobs/)
  assert.throws(() => resolveEngineConfig({ meshing: { algorithm: 'binary' }, world: { sectionSize: 32, height: 64 } }), /binary/)
  assert.throws(() => resolveEngineConfig({ world: { sectionSize: 12, height: 48 } }), /divisible by 8/)
  assert.throws(() => resolveEngineConfig({ meshing: { leafCoverage: 1.5 } }), /leafCoverage/)
  assert.throws(() => resolveEngineConfig({ environment: { dayLengthSeconds: 2 } }), /dayLengthSeconds/)
  assert.throws(() => resolveEngineConfig({ environment: { cloudResolutionScale: 2 } }), /cloudResolutionScale/)
  assert.throws(() => resolveEngineConfig({ environment: { qualityProfile: 'invalid' } }), /qualityProfile/)
  assert.throws(() => resolveEngineConfig({ environment: { weatherPreset: 'invalid' } }), /weatherPreset/)
  assert.throws(() => resolveEngineConfig({ environment: { waterQuality: 'invalid' } }), /waterQuality/)
})
