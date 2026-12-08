import { BLOCKS, fbm, hash2, hash3 } from '../engine/generation.js'

const SEA_LEVEL = 14

/** Deterministic terrain generator owned by the reference sandbox application. */
export function surfaceHeight(x, z, seed) {
  return 10 + Math.floor(fbm(x / 52, z / 52, seed, 4) * 11) + Math.floor(fbm(x / 17, z / 17, seed + 9047, 2) * 3)
}

function treeInCell(cellX, cellZ, seed) {
  const cellSize = 7
  if (hash2(cellX, cellZ, seed + 433) < 0.88) return null
  const x = cellX * cellSize + Math.floor(hash2(cellX, cellZ, seed + 31) * cellSize)
  const z = cellZ * cellSize + Math.floor(hash2(cellX, cellZ, seed + 67) * cellSize)
  const y = surfaceHeight(x, z, seed)
  if (y < SEA_LEVEL) return null
  return { x, z, y, trunk: 4 + Math.floor(hash2(cellX, cellZ, seed + 82) * 3) }
}

/**
 * Resolve nearby candidates once from their deterministic cell coordinates.
 * Trees whose trunks would occupy the same small visual area compete by a
 * stable hash priority, so loading order and section boundaries cannot create
 * overlapping/doubled trunks.
 */
function createTreeLookup(seed) {
  const cache = new Map()
  return (cellX, cellZ) => {
    const key = `${cellX},${cellZ}`
    if (cache.has(key)) return cache.get(key)
    const tree = treeInCell(cellX, cellZ, seed)
    if (!tree) { cache.set(key, null); return null }
    const priority = hash2(cellX, cellZ, seed + 1907)
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dz === 0) continue
      const otherX = cellX + dx, otherZ = cellZ + dz
      const other = treeInCell(otherX, otherZ, seed)
      if (!other) continue
      const x = tree.x - other.x, z = tree.z - other.z
      if (Math.max(Math.abs(x), Math.abs(z)) >= 5) continue
      const otherPriority = hash2(otherX, otherZ, seed + 1907)
      const otherWins = otherPriority > priority || (otherPriority === priority && (otherX < cellX || (otherX === cellX && otherZ < cellZ)))
      if (otherWins) { cache.set(key, null); return null }
    }
    cache.set(key, tree)
    return tree
  }
}

/** Evaluate wood/leaf placement for a list of trees at world coordinate (x, y, z). */
export function treeBlockAt(x, y, z, trees, seed, { includeGroundRoot = false } = {}) {
  for (const tree of trees) {
    if (x === tree.x && z === tree.z && y <= tree.y + tree.trunk) {
      if (includeGroundRoot ? y >= tree.y : y > tree.y) return BLOCKS.WOOD
    }
  }
  for (const tree of trees) {
    const dx = x - tree.x, dz = z - tree.z, dy = y - tree.y
    const layer = dy - (tree.trunk - 2)
    let insideCanopy = false
    if (layer === 0 || layer === 1) {
      insideCanopy = Math.abs(dx) <= 2 && Math.abs(dz) <= 2 && (Math.abs(dx) < 2 || Math.abs(dz) < 2 || hash3(x, y, z, seed + 503) >= 0.5)
    } else if (layer === 2) {
      insideCanopy = Math.abs(dx) <= 1 && Math.abs(dz) <= 1 && (Math.abs(dx) < 1 || Math.abs(dz) < 1 || hash3(x, y, z, seed + 503) >= 0.5)
    } else if (layer === 3) {
      insideCanopy = Math.abs(dx) + Math.abs(dz) <= 1
    }
    if (insideCanopy) return BLOCKS.LEAVES
  }
  return BLOCKS.AIR
}

function generateColumn(x, z, seed, height, includeTrees, getTree) {
  const blocks = new Uint16Array(height)
  const ground = surfaceHeight(x, z, seed)
  for (let y = 0; y <= Math.min(ground, height - 1); y++) {
    if (y < ground - 3) blocks[y] = BLOCKS.STONE
    else if (y < ground) blocks[y] = ground <= SEA_LEVEL ? BLOCKS.SAND : BLOCKS.DIRT
    else blocks[y] = ground <= SEA_LEVEL ? BLOCKS.SAND : BLOCKS.GRASS
  }
  for (let y = ground + 1; y <= Math.min(SEA_LEVEL, height - 1); y++) {
    blocks[y] = BLOCKS.WATER
  }
  if (!includeTrees) return blocks
  const trees = []
  const cellX = Math.floor(x / 7), cellZ = Math.floor(z / 7)
  for (let cz = cellZ - 1; cz <= cellZ + 1; cz++) for (let cx = cellX - 1; cx <= cellX + 1; cx++) {
    const tree = getTree(cx, cz)
    if (tree && Math.abs(tree.x - x) <= 2 && Math.abs(tree.z - z) <= 2) trees.push(tree)
  }
  if (!trees.length) return blocks
  for (let y = ground + 1; y < height; y++) {
    const id = treeBlockAt(x, y, z, trees, seed)
    if (id !== BLOCKS.AIR) blocks[y] = id
  }
  return blocks
}

/** Generator interface: create a deterministic block reader for an engine world. */
export function createBlockReader({ seed, height, options = {} }) {
  const includeTrees = options.trees !== false
  const columns = new Map()
  const getTree = createTreeLookup(seed)
  return (x, y, z) => {
    if (y < 0 || y >= height) return BLOCKS.AIR
    const key = x >= -32768 && x <= 32767 && z >= -32768 && z <= 32767
      ? (x & 0xffff) | ((z & 0xffff) << 16)
      : `${x},${z}`
    let column = columns.get(key)
    if (!column) {
      column = generateColumn(x, z, seed, height, includeTrees, getTree)
      columns.set(key, column)
      if (columns.size > 8192) columns.delete(columns.keys().next().value)
    }
    return column[y]
  }
}

/** Return generated trees whose trunks or crowns overlap a section (plus optional padding margin). */
export function getTreesInSection({ sx, sy, sz, size, seed, height, margin = 0 }) {
  const minX = sx * size - margin, maxX = sx * size + size + margin
  const minY = sy * size - margin, maxY = sy * size + size + margin
  const minZ = sz * size - margin, maxZ = sz * size + size + margin
  const cellMinX = Math.floor((minX - 2) / 7), cellMaxX = Math.floor((maxX + 1) / 7)
  const cellMinZ = Math.floor((minZ - 2) / 7), cellMaxZ = Math.floor((maxZ + 1) / 7)
  const getTree = createTreeLookup(seed)
  const trees = []
  for (let cellZ = cellMinZ; cellZ <= cellMaxZ; cellZ++) for (let cellX = cellMinX; cellX <= cellMaxX; cellX++) {
    const tree = getTree(cellX, cellZ)
    if (!tree || tree.y >= height || tree.x + 2 < minX || tree.x - 2 >= maxX || tree.z + 2 < minZ || tree.z - 2 >= maxZ) continue
    if (tree.y + tree.trunk + 1 < minY || tree.y >= maxY) continue
    trees.push(tree)
  }
  return trees
}


