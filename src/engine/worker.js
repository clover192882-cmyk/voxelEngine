/** Public worker-safe operations used by application generation workers. */
import { BLOCKS } from './world/BlockRegistry.js'
import { meshVoxelSection } from './meshing/GreedyMesher.js'
import { createEmptyBlockReader, makeBlockReader } from './world/generation/Generator.js'

export { meshVoxelSection, createEmptyBlockReader, makeBlockReader }

/**
 * Downsample an origin-aligned LOD cell. Each 2x stage pools its eight child
 * voxels, so leaf coverage is evaluated consistently at LOD 2, 4 and 8.
 * A single wood child preserves thin trunks; leaf edges must pass the density
 * threshold at every stage and therefore taper instead of filling any touched cell.
 * A thin one-voxel canopy tier may also pass by horizontal coverage, so pooling
 * does not erase the narrow top and bottom layers of a tapered tree crown.
 */
function samplePooledCell(read, x, y, z, depth, leafCoverage, scratch) {
  if (depth === 0) return read(x, y, z)
  const counts = scratch.counts[depth]
  const surfaceCounts = scratch.surfaces[depth]
  const children = scratch.children[depth]
  counts.clear()
  surfaceCounts.clear()
  let woodCount = 0, leafCount = 0, leafY0 = 0, leafY1 = 0, nonAirCount = 0, best = BLOCKS.AIR, bestCount = 0

  let idx = 0
  for (let dy = 0; dy < 2; dy++) for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++, idx++) {
    children[idx] = samplePooledCell(read, x * 2 + dx, y * 2 + dy, z * 2 + dz, depth - 1, leafCoverage, scratch)
  }

  idx = 0
  for (let dy = 0; dy < 2; dy++) for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++, idx++) {
    const id = children[idx]
    if (id === BLOCKS.AIR) continue
    nonAirCount++
    const count = (counts.get(id) ?? 0) + 1
    counts.set(id, count)
    if (count > bestCount) { best = id; bestCount = count }
    if (id === BLOCKS.WOOD) woodCount++
    else if (id === BLOCKS.LEAVES) {
      leafCount++
      if (dy === 0) leafY0++
      else leafY1++
    } else {
      const above = dy === 0
        ? children[idx + 4]
        : depth === 1
          ? read(x * 2 + dx, y * 2 + 2, z * 2 + dz)
          : read((x * 2 + dx) << (depth - 1), (y * 2 + 2) << (depth - 1), (z * 2 + dz) << (depth - 1))
      if (above === BLOCKS.AIR) surfaceCounts.set(id, (surfaceCounts.get(id) ?? 0) + 1)
    }
  }

  if (woodCount > 0) return BLOCKS.WOOD
  const leafVolumeThreshold = Math.ceil(8 * leafCoverage)
  const leafPlaneThreshold = Math.ceil(4 * leafCoverage)
  if (leafCount >= leafVolumeThreshold || Math.max(leafY0, leafY1) >= leafPlaneThreshold) return BLOCKS.LEAVES

  if (nonAirCount >= 4) {
    let surfaceBest = BLOCKS.AIR, surfaceBestCount = 0
    for (const [id, count] of surfaceCounts) {
      if (count > surfaceBestCount) { surfaceBest = id; surfaceBestCount = count }
    }
    if (surfaceBest !== BLOCKS.AIR) return surfaceBest
  }
  return best === BLOCKS.WOOD || best === BLOCKS.LEAVES ? BLOCKS.AIR : best
}

export function downsampleVoxelCell(read, cellX, cellY, cellZ, step, { leafCoverage = 0.375, scratch = null } = {}) {
  if (![1, 2, 4, 8].includes(step)) throw new RangeError('LOD step must be 1, 2, 4 or 8')
  if (!Number.isFinite(leafCoverage) || leafCoverage <= 0 || leafCoverage > 1) throw new RangeError('leafCoverage must be greater than 0 and no greater than 1')
  const level = Math.log2(step)
  const poolingScratch = scratch ?? {
    counts: Array.from({ length: level + 1 }, () => new Map()),
    surfaces: Array.from({ length: level + 1 }, () => new Map()),
    children: Array.from({ length: level + 1 }, () => new Uint16Array(8)),
  }

  // cell coordinates are in this LOD's integer grid, whose origin is world zero.
  // Expanding each level with `coord * 2` maps negative and positive cells to
  // exact floor-aligned world-space corners with no half-voxel offset.
  return samplePooledCell(read, cellX, cellY, cellZ, level, leafCoverage, poolingScratch)
}

/** Pool only the horizontal footprint of a terrain sample; every world Y remains exact. */
export function downsampleTerrainCell(read, cellX, y, cellZ, step, { leafCoverage = 0.375 } = {}) {
  if (![1, 2, 4, 8].includes(step)) throw new RangeError('LOD step must be 1, 2, 4 or 8')
  if (!Number.isFinite(leafCoverage) || leafCoverage <= 0 || leafCoverage > 1) throw new RangeError('leafCoverage must be greater than 0 and no greater than 1')
  if (step === 1) return read(cellX, y, cellZ)
  const depth = Math.log2(step)
  const pool = (x, z, level) => {
    if (level === 0) return read(x, y, z)
    const children = [
      pool(x * 2, z * 2, level - 1), pool(x * 2 + 1, z * 2, level - 1),
      pool(x * 2, z * 2 + 1, level - 1), pool(x * 2 + 1, z * 2 + 1, level - 1),
    ]
    const counts = new Map(), surfaceCounts = new Map()
    let wood = false, leaves = 0, occupied = 0
    for (let i = 0; i < 4; i++) {
      const id = children[i]
      if (id === BLOCKS.AIR) continue
      occupied++
      counts.set(id, (counts.get(id) ?? 0) + 1)
      if (id === BLOCKS.WOOD) wood = true
      else if (id === BLOCKS.LEAVES) leaves++
      else {
        const dx = i & 1, dz = i >> 1
        if (read((x * 2 + dx) << (level - 1), y + 1, (z * 2 + dz) << (level - 1)) === BLOCKS.AIR) {
          surfaceCounts.set(id, (surfaceCounts.get(id) ?? 0) + 1)
        }
      }
    }
    if (wood) return BLOCKS.WOOD
    if (leaves >= Math.ceil(4 * leafCoverage)) return BLOCKS.LEAVES
    // Keep sparse water columns connected at the fixed world sea level.
    if (occupied < 2 && counts.has(BLOCKS.WATER)) return BLOCKS.WATER
    let best = BLOCKS.AIR, bestCount = 0
    for (const [id, count] of counts) if (count > bestCount) { best = id; bestCount = count }
    // Keep even a narrow exposed crest, while requiring a majority for interior fill.
    let surface = BLOCKS.AIR, surfaceCount = 0
    for (const [id, count] of surfaceCounts) if (count > surfaceCount) { surface = id; surfaceCount = count }
    if (surface !== BLOCKS.AIR) return surface
    return occupied >= 2 ? best : BLOCKS.AIR
  }
  return pool(cellX, cellZ, depth)
}

/** Coarse LOD meshes reduce horizontal terrain resolution while preserving world-space Y. */
export function meshWorldSection(data, createBlockReader = createEmptyBlockReader, cachedReader = null) {
  const generate = cachedReader ?? createBlockReader({ seed: data.world.seed, height: data.world.height, options: data.world.generatorOptions, blocks: data.registry })
  const read = makeBlockReader(data.world, generate)
  const step = data.lodStep ?? 1
  if (![1, 2, 4, 8].includes(step) || data.size % step !== 0) throw new RangeError('Invalid section LOD step')
  let coarseRead = read
  if (step > 1) {
    coarseRead = (x, y, z) => downsampleTerrainCell(read, x, y, z, step, { leafCoverage: data.leafCoverage ?? 0.375 })
  }
  const coarseSize = data.size / step
  if (data.openSectionBoundaries) {
    const startX = data.sx * coarseSize, startY = data.sy * data.size, startZ = data.sz * coarseSize
    const sectionRead = coarseRead
    coarseRead = (x, y, z) => {
      const open = data.openSectionBoundaries
      const outsideOpenBoundary = open === true
        ? x < startX || x >= startX + coarseSize || y < startY || y >= startY + data.size || z < startZ || z >= startZ + coarseSize
        : x < startX && open.xNeg || x >= startX + coarseSize && open.xPos || z < startZ && open.zNeg || z >= startZ + coarseSize && open.zPos
      if (outsideOpenBoundary) return BLOCKS.AIR
      return sectionRead(x, y, z)
    }
  }
  const mesh = meshVoxelSection(coarseRead, data.sx, data.sy, data.sz, [coarseSize, data.size, coarseSize], data.registry, { algorithm: data.mesher ?? 'scalar' })
  if (step > 1) {
    for (let i = 0; i < mesh.positions.length; i += 3) { mesh.positions[i] *= step; mesh.positions[i + 2] *= step }
    scaleHorizontalUVs(mesh, step)
    if (mesh.transparent) {
      for (let i = 0; i < mesh.transparent.positions.length; i += 3) { mesh.transparent.positions[i] *= step; mesh.transparent.positions[i + 2] *= step }
      scaleHorizontalUVs(mesh.transparent, step)
    }
  }
  return { ...mesh, lodStep: step }
}

function scaleHorizontalUVs(mesh, step) {
  for (let first = 0; first < mesh.positions.length / 3; first += 4) {
    const offset = first * 3
    let normalAxis = 0
    for (let axis = 0; axis < 3; axis++) {
      const value = mesh.positions[offset + axis]
      if ([1, 2, 3].every((corner) => mesh.positions[(first + corner) * 3 + axis] === value)) { normalAxis = axis; break }
    }
    for (let corner = 0; corner < 4; corner++) {
      const uv = (first + corner) * 2
      mesh.uvs[uv] *= step
      if (normalAxis === 1) mesh.uvs[uv + 1] *= step
    }
  }
}

export function collectMeshTransferBuffers(mesh) {
  const buffers = [mesh.positions.buffer, mesh.uvs.buffer, mesh.tiles.buffer, mesh.indices.buffer]
  if (mesh.transparent) {
    buffers.push(
      mesh.transparent.positions.buffer,
      mesh.transparent.uvs.buffer,
      mesh.transparent.tiles.buffer,
      mesh.transparent.indices.buffer,
    )
  }
  return buffers
}
