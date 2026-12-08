/** @typedef {import('./Engine.js').EngineOptions} EngineOptions */

const DEFAULTS = {
  canvas: null,
  seed: 731942,
  blocks: [],
  world: { sectionSize: 16, height: 48, viewRadius: 3, farRadius: 14, maxEdits: 65536 },
  renderer: { targetFPS: 60, minPixelRatio: 0.65, maxPixelRatio: 1.25, adaptiveResolution: true, targetGpuMs: 11 },
  environment: {
    enabled: false,
    clouds: true,
    shadows: true,
    dayLengthSeconds: 180,
    cloudResolutionScale: 0.25,
    cloudSteps: 4,
    cloudTemporalBlend: 0.88,
    qualityProfile: 'Low',
    weatherPreset: 'Broken',
    waterQuality: 'high',
  },
  meshing: { algorithm: 'scalar', leafCoverage: 0.375 },
  streaming: { maxWorkers: 3, uploadBudgetMs: 2, maxPendingJobs: 12 },
  storage: { enabled: true, databaseName: 'voxel-engine-v0.1.0' },
  diagnostics: { enabled: true },
}

/** @param {EngineOptions} input */
export function resolveEngineConfig(input = {}) {
  const config = {
    ...DEFAULTS,
    ...input,
    blocks: input.blocks ?? DEFAULTS.blocks,
    world: { ...DEFAULTS.world, ...input.world },
    renderer: { ...DEFAULTS.renderer, ...input.renderer },
    environment: { ...DEFAULTS.environment, ...input.environment },
    meshing: { ...DEFAULTS.meshing, ...input.meshing },
    streaming: { ...DEFAULTS.streaming, ...input.streaming },
    storage: { ...DEFAULTS.storage, ...input.storage },
    diagnostics: { ...DEFAULTS.diagnostics, ...input.diagnostics },
  }
  if (!Number.isInteger(config.world.sectionSize) || config.world.sectionSize < 8 || config.world.sectionSize > 32) {
    throw new RangeError('world.sectionSize must be an integer from 8 to 32')
  }
  if (config.world.sectionSize % 8 !== 0) {
    throw new RangeError('world.sectionSize must be divisible by 8 so all LOD grids share section boundaries')
  }
  if (config.world.height < config.world.sectionSize || config.world.height > 256 || config.world.height % config.world.sectionSize !== 0) {
    throw new RangeError('world.height must be a multiple of world.sectionSize from sectionSize to 256')
  }
  if (!Number.isInteger(config.world.viewRadius) || config.world.viewRadius < 1 || config.world.viewRadius > 14) {
    throw new RangeError('world.viewRadius must be an integer from 1 to 14')
  }
  if (!Number.isInteger(config.world.farRadius) || config.world.farRadius < config.world.viewRadius || config.world.farRadius > 14) {
    throw new RangeError('world.farRadius must be an integer at least viewRadius and at most 14')
  }
  if (!Number.isInteger(config.world.maxEdits) || config.world.maxEdits < 1 || config.world.maxEdits > 500000) {
    throw new RangeError('world.maxEdits must be an integer from 1 to 500000')
  }
  if (!Number.isInteger(config.streaming.maxWorkers) || config.streaming.maxWorkers < 1 || config.streaming.maxWorkers > 8) {
    throw new RangeError('streaming.maxWorkers must be an integer from 1 to 8')
  }
  if (!Number.isFinite(config.streaming.uploadBudgetMs) || config.streaming.uploadBudgetMs <= 0 || config.streaming.uploadBudgetMs > 8) {
    throw new RangeError('streaming.uploadBudgetMs must be positive and no greater than 8 ms')
  }
  if (!Number.isInteger(config.streaming.maxPendingJobs) || config.streaming.maxPendingJobs < 1 || config.streaming.maxPendingJobs > 64) {
    throw new RangeError('streaming.maxPendingJobs must be an integer from 1 to 64')
  }
  if (!Number.isFinite(config.renderer.targetFPS) || config.renderer.targetFPS < 1 || config.renderer.targetFPS > 120) {
    throw new RangeError('renderer.targetFPS must be between 1 and 120')
  }
  if (!Number.isFinite(config.renderer.minPixelRatio) || !Number.isFinite(config.renderer.maxPixelRatio) ||
      config.renderer.minPixelRatio <= 0 || config.renderer.minPixelRatio > config.renderer.maxPixelRatio) {
    throw new RangeError('renderer pixel ratio limits must be positive and minPixelRatio must not exceed maxPixelRatio')
  }
  if (!Number.isFinite(config.renderer.targetGpuMs) || config.renderer.targetGpuMs <= 0) {
    throw new RangeError('renderer.targetGpuMs must be positive')
  }
  if (typeof config.environment.enabled !== 'boolean' || typeof config.environment.clouds !== 'boolean' || typeof config.environment.shadows !== 'boolean') {
    throw new TypeError('environment.enabled, environment.clouds, and environment.shadows must be boolean')
  }
  if (!Number.isFinite(config.environment.dayLengthSeconds) || config.environment.dayLengthSeconds < 30) {
    throw new RangeError('environment.dayLengthSeconds must be at least 30')
  }
  if (!Number.isFinite(config.environment.cloudResolutionScale) || config.environment.cloudResolutionScale < 0.25 || config.environment.cloudResolutionScale > 1) {
    throw new RangeError('environment.cloudResolutionScale must be between 0.25 and 1')
  }
  if (!Number.isFinite(config.environment.cloudTemporalBlend) || config.environment.cloudTemporalBlend < 0 || config.environment.cloudTemporalBlend > 0.95) {
    throw new RangeError('environment.cloudTemporalBlend must be between 0 and 0.95')
  }
  if (!Number.isInteger(config.environment.cloudSteps) || config.environment.cloudSteps < 4 || config.environment.cloudSteps > 128) {
    throw new RangeError('environment.cloudSteps must be an integer between 4 and 128')
  }
  if (!['Low', 'Medium', 'High', 'Ultra', 'Ultra (Full)'].includes(config.environment.qualityProfile)) {
    throw new RangeError('environment.qualityProfile must be Low, Medium, High, Ultra, or Ultra (Full)')
  }
  if (!['Clear', 'Scattered', 'Broken', 'Dense', 'Overcast'].includes(config.environment.weatherPreset)) {
    throw new RangeError('environment.weatherPreset must be Clear, Scattered, Broken, Dense, or Overcast')
  }
  if (!['low', 'medium', 'high'].includes(config.environment.waterQuality)) {
    throw new RangeError('environment.waterQuality must be low, medium, or high')
  }
  if (!['scalar', 'binary'].includes(config.meshing.algorithm)) {
    throw new RangeError("meshing.algorithm must be 'scalar' or 'binary'")
  }
  if (!Number.isFinite(config.meshing.leafCoverage) || config.meshing.leafCoverage <= 0 || config.meshing.leafCoverage > 1) {
    throw new RangeError('meshing.leafCoverage must be greater than 0 and no greater than 1')
  }
  if (config.meshing.algorithm === 'binary' && config.world.sectionSize > 16) {
    throw new RangeError('meshing.algorithm binary supports world.sectionSize up to 16')
  }
  return Object.freeze(config)
}
