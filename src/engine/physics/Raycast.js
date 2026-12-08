import { BLOCKS } from '../world/BlockRegistry.js'

/** Amanatides-Woo voxel traversal. Returns the first occupied cell and its entry face. */
export function voxelRaycast(origin, direction, getBlock, maxDistance = 8) {
  const ox = origin.x, oy = origin.y, oz = origin.z
  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz)
  const sx = Math.sign(direction.x), sy = Math.sign(direction.y), sz = Math.sign(direction.z)
  const dx = direction.x === 0 ? Infinity : Math.abs(1 / direction.x)
  const dy = direction.y === 0 ? Infinity : Math.abs(1 / direction.y)
  const dz = direction.z === 0 ? Infinity : Math.abs(1 / direction.z)
  let tx = direction.x === 0 ? Infinity : ((sx > 0 ? x + 1 - ox : ox - x) * dx)
  let ty = direction.y === 0 ? Infinity : ((sy > 0 ? y + 1 - oy : oy - y) * dy)
  let tz = direction.z === 0 ? Infinity : ((sz > 0 ? z + 1 - oz : oz - z) * dz)
  let distance = 0
  let normal = { x: 0, y: 0, z: 0 }
  while (distance <= maxDistance) {
    const blockId = getBlock(x, y, z)
    if (blockId !== BLOCKS.AIR) return { x, y, z, blockId, distance, normal }
    if (tx < ty && tx < tz) { x += sx; distance = tx; tx += dx; normal = { x: -sx, y: 0, z: 0 } }
    else if (ty < tz) { y += sy; distance = ty; ty += dy; normal = { x: 0, y: -sy, z: 0 } }
    else { z += sz; distance = tz; tz += dz; normal = { x: 0, y: 0, z: -sz } }
  }
  return null
}
