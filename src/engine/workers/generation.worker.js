import { collectMeshTransferBuffers, meshWorldSection } from '../worker.js'

self.onmessage = ({ data }) => {
  const start = performance.now()
  try {
    const mesh = meshWorldSection(data)
    const transfer = collectMeshTransferBuffers(mesh)
    self.postMessage({ id: data.id, revision: data.revision, key: data.key, sx: data.sx, sy: data.sy, sz: data.sz, lodStep: mesh.lodStep, boundaryKey: data.boundaryKey, meshMs: performance.now() - start, mesh }, transfer)
  } catch (error) {
    self.postMessage({ id: data.id, key: data.key, error: error instanceof Error ? error.message : String(error) })
  }
}
