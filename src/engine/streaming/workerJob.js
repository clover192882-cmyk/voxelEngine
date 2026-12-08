import { meshWorldSection } from '../worker.js'

export function generateSectionJob(job, cachedReader = null) {
  const start = performance.now()
  const mesh = meshWorldSection(job, job.generator.createBlockReader, cachedReader)
  return { id: job.id, revision: job.revision, key: job.key, sx: job.sx, sy: job.sy, sz: job.sz, lodStep: mesh.lodStep, boundaryKey: job.boundaryKey, meshMs: performance.now() - start, mesh }
}
