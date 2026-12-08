import { collectMeshTransferBuffers, meshWorldSection } from '../engine/worker.js'
import { BLOCKS } from '../engine/world/BlockRegistry.js'
import { createBlockReader, getTreesInSection, treeBlockAt } from './DemoGenerator.js'

let readerKey = ''
let cachedReader = null

/** Add one 1x1-trunk foliage/trunk mesh to the section result at any coarse terrain LOD. */
function appendTreeMesh(mesh, data, trees) {
  if (!trees.length) return mesh

  // Modified cells are rendered by the terrain LOD mesh only, avoiding a
  // second tree surface where an application edit replaced a natural block.
  const edited = (data.world.edits ?? []).length
    ? new Set(data.world.edits.map(([x, y, z]) => `${x},${y},${z}`))
    : null
  const seed = data.world.seed
  const height = data.world.height
  const treeOnlyReader = (x, y, z) => {
    if (y < 0 || y >= height) return BLOCKS.AIR
    if (edited?.has(`${x},${y},${z}`)) return BLOCKS.AIR
    return treeBlockAt(x, y, z, trees, seed, { includeGroundRoot: true })
  }
  const treeData = {
    ...data,
    lodStep: 1,
    world: { ...data.world, edits: [] },
  }
  const treeMesh = meshWorldSection(treeData, () => treeOnlyReader, treeOnlyReader)
  if (!treeMesh.indices.length) return mesh

  const vertexOffset = mesh.positions.length / 3
  const vertexCount = vertexOffset + treeMesh.positions.length / 3
  const IndexArray = vertexCount > 65535 ? Uint32Array : Uint16Array
  const indices = new IndexArray(mesh.indices.length + treeMesh.indices.length)
  indices.set(mesh.indices)
  for (let i = 0; i < treeMesh.indices.length; i++) indices[mesh.indices.length + i] = treeMesh.indices[i] + vertexOffset
  const positions = new Float32Array(mesh.positions.length + treeMesh.positions.length)
  const uvs = new Float32Array(mesh.uvs.length + treeMesh.uvs.length)
  const tiles = new Float32Array(mesh.tiles.length + treeMesh.tiles.length)
  positions.set(mesh.positions); positions.set(treeMesh.positions, mesh.positions.length)
  uvs.set(mesh.uvs); uvs.set(treeMesh.uvs, mesh.uvs.length)
  tiles.set(mesh.tiles); tiles.set(treeMesh.tiles, mesh.tiles.length)
  mesh.positions = positions
  mesh.uvs = uvs
  mesh.tiles = tiles
  mesh.indices = indices
  mesh.quadCount += treeMesh.quadCount
  return mesh
}

export function meshDemoSection(data) {
  if (data.sy * data.size >= 32 && !(data.world.edits ?? []).length) {
    return {
      positions: new Float32Array(0),
      uvs: new Float32Array(0),
      tiles: new Float32Array(0),
      indices: new Uint16Array(0),
      quadCount: 0,
      transparent: null,
      isSolid: false,
      lodStep: data.lodStep ?? 1,
    }
  }
  const keepTreeDetail = data.lodStep === 1
  const readerOptions = { ...(data.world.generatorOptions ?? {}), trees: keepTreeDetail && data.world.generatorOptions?.trees !== false }
  const nextKey = `${data.world.seed}:${data.world.height}:${JSON.stringify(readerOptions)}`
  if (nextKey !== readerKey) {
    readerKey = nextKey
    cachedReader = createBlockReader({ seed: data.world.seed, height: data.world.height, options: readerOptions, blocks: data.registry })
  }
  const mesh = meshWorldSection(data, createBlockReader, cachedReader)
  if (!keepTreeDetail && data.world.generatorOptions?.trees !== false) {
    const trees = getTreesInSection({ sx: data.sx, sy: data.sy, sz: data.sz, size: data.size, seed: data.world.seed, height: data.world.height, margin: 1 })
    appendTreeMesh(mesh, data, trees)
  }
  return mesh
}

if (typeof self !== 'undefined') {
  self.onmessage = ({ data }) => {
    const start = performance.now()
    try {
      const mesh = meshDemoSection(data)
      const transfer = collectMeshTransferBuffers(mesh)
      self.postMessage({ id: data.id, revision: data.revision, key: data.key, sx: data.sx, sy: data.sy, sz: data.sz, lodStep: mesh.lodStep, boundaryKey: data.boundaryKey, meshMs: performance.now() - start, mesh }, transfer)
    } catch (error) {
      self.postMessage({ id: data.id, key: data.key, error: error instanceof Error ? error.message : String(error) })
    }
  }
}
