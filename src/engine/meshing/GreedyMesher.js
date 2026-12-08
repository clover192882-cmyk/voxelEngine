import { BLOCKS } from '../world/BlockRegistry.js'

const WATER_SURFACE_PIXEL = 1 / 16

const faceTexture = (block, axis, positive, definitions) => {
  const definition = definitions.get(block)
  if (definition?.name === 'grass') {
    if (axis === 1 && positive) return 1
    if (axis === 1 && !positive) return 2
    return 7
  }
  if (definition?.name === 'wood' && axis === 1) return 0
  return definition?.texture ?? block
}

const isBlockOpaque = (id, definitions) => {
  if (id === BLOCKS.AIR) return false
  return definitions.get(id)?.opaque ?? true
}

function meshPass(padded, index, dimensions, definitions, algorithm, transparentPass) {
  const [sizeX, sizeY, sizeZ] = dimensions
  const positions = [], uvs = [], tiles = [], indices = []
  const axisSize = [sizeX, sizeY, sizeZ]
  const coord = [0, 0, 0]
  const binaryBlocks = algorithm === 'binary' ? new Uint16Array(Math.max(...dimensions)) : null

  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3
    const v = (axis + 2) % 3
    for (let sign = 0; sign < 2; sign++) {
      const step = sign ? 1 : -1
      const positive = Boolean(sign)
      const size = axisSize[axis], widthSize = axisSize[u], heightSize = axisSize[v]
      const mask = new Uint16Array(widthSize * heightSize)
      for (let slice = 0; slice < size; slice++) {
        let n = 0
        for (let j = 0; j < heightSize; j++) {
          if (algorithm === 'binary' && widthSize <= 16) {
            let occupied = 0, hiddenFaces = 0
            for (let i = 0; i < widthSize; i++) {
              coord[axis] = slice; coord[u] = i; coord[v] = j
              const block = padded[index(coord[0], coord[1], coord[2])]
              binaryBlocks[i] = block
              if (block === BLOCKS.AIR) continue
              const opaque = isBlockOpaque(block, definitions)
              if (transparentPass ? opaque : !opaque) continue
              occupied |= 1 << i
              coord[axis] = slice + step
              const neighbor = padded[index(coord[0], coord[1], coord[2])]
              const neighborOpaque = isBlockOpaque(neighbor, definitions)
              const hidden = transparentPass
                ? neighbor !== BLOCKS.AIR && (neighbor === block || neighborOpaque)
                : neighborOpaque
              if (hidden) hiddenFaces |= 1 << i
            }
            let exposed = occupied & ~hiddenFaces
            while (exposed) {
              const bit = exposed & -exposed
              const i = 31 - Math.clz32(bit)
              mask[j * widthSize + i] = transparentPass
                ? binaryBlocks[i] + 1
                : faceTexture(binaryBlocks[i], axis, positive, definitions) + 1
              exposed &= exposed - 1
            }
            n += widthSize
            continue
          }
          for (let i = 0; i < widthSize; i++, n++) {
            coord[axis] = slice
            coord[u] = i
            coord[v] = j
            const block = padded[index(coord[0], coord[1], coord[2])]
            if (block === BLOCKS.AIR) { mask[n] = 0; continue }
            const opaque = isBlockOpaque(block, definitions)
            if (transparentPass ? opaque : !opaque) { mask[n] = 0; continue }
            coord[axis] = slice + step
            const neighbor = padded[index(coord[0], coord[1], coord[2])]
            const neighborOpaque = isBlockOpaque(neighbor, definitions)
            const hidden = transparentPass
              ? neighbor !== BLOCKS.AIR && (neighbor === block || neighborOpaque)
              : neighborOpaque
            mask[n] = hidden ? 0 : transparentPass
              ? block + 1
              : faceTexture(block, axis, positive, definitions) + 1
          }
        }

        n = 0
        for (let j = 0; j < heightSize; j++) for (let i = 0; i < widthSize;) {
          const encodedTile = mask[n]
          if (encodedTile === 0) { i++; n++; continue }
          const block = transparentPass ? encodedTile - 1 : BLOCKS.AIR
          const tile = transparentPass
            ? faceTexture(block, axis, positive, definitions)
            : encodedTile - 1
          let width = 1
          while (i + width < widthSize && mask[n + width] === encodedTile) width++
          let height = 1
          outer: while (j + height < heightSize) {
            for (let k = 0; k < width; k++) if (mask[n + k + height * widthSize] !== encodedTile) break outer
            height++
          }
          appendQuad(axis, u, v, positive, slice, i, j, width, height, tile, positions, uvs, tiles, indices,
            transparentPass && block === BLOCKS.WATER ? -WATER_SURFACE_PIXEL : 0)
          for (let dy = 0; dy < height; dy++) for (let dx = 0; dx < width; dx++) mask[n + dx + dy * widthSize] = 0
          i += width
          n += width
        }
      }
    }
  }

  const IndexArray = positions.length / 3 > 65535 ? Uint32Array : Uint16Array
  return {
    positions: new Float32Array(positions),
    uvs: new Float32Array(uvs),
    tiles: new Float32Array(tiles),
    indices: new IndexArray(indices),
    quadCount: indices.length / 6,
  }
}

/** Scalar greedy mesher used as the correctness reference and worker implementation. */
export function meshVoxelSection(read, sx, sy, sz, size, registry = [], { algorithm = 'scalar' } = {}) {
  const dimensions = Array.isArray(size) ? size : [size, size, size]
  const [sizeX, sizeY, sizeZ] = dimensions
  if (algorithm !== 'scalar' && algorithm !== 'binary') throw new RangeError(`Unknown meshing algorithm: ${algorithm}`)
  if (![sizeX, sizeY, sizeZ].every((n) => Number.isInteger(n) && n > 0)) throw new RangeError('Mesh dimensions must be positive integers')
  if (algorithm === 'binary' && Math.max(...dimensions) > 16) throw new RangeError('Binary meshing currently supports sections up to 16 voxels per axis')
  const definitions = new Map(registry.map((block) => [block.id, block]))
  const [sideX, sideY, sideZ] = dimensions.map((n) => n + 2)
  const padded = new Uint16Array(sideX * sideY * sideZ)
  const index = (x, y, z) => (x + 1) + sideX * ((z + 1) + sideZ * (y + 1))
  let solidCount = 0
  let hasTransparent = false
  for (let y = -1; y <= sizeY; y++) for (let z = -1; z <= sizeZ; z++) for (let x = -1; x <= sizeX; x++) {
    const id = read(sx * sizeX + x, sy * sizeY + y, sz * sizeZ + z)
    padded[index(x, y, z)] = id
    if (x >= 0 && x < sizeX && y >= 0 && y < sizeY && z >= 0 && z < sizeZ && id !== BLOCKS.AIR) {
      if (isBlockOpaque(id, definitions)) solidCount++
      else hasTransparent = true
    }
  }

  const opaque = meshPass(padded, index, dimensions, definitions, algorithm, false)
  const transparent = hasTransparent ? meshPass(padded, index, dimensions, definitions, algorithm, true) : null
  return {
    ...opaque,
    transparent: transparent && transparent.quadCount > 0 ? transparent : null,
    isSolid: solidCount === sizeX * sizeY * sizeZ,
  }
}

function appendQuad(axis, u, v, positive, slice, i, j, width, height, tile, positions, uvs, tiles, indices, verticalOffset = 0) {
  const base = positions.length / 3
  const origin = [0, 0, 0], edgeU = [0, 0, 0], edgeV = [0, 0, 0]
  origin[axis] = slice + (positive ? 1 : 0)
  origin[u] = i
  origin[v] = j
  edgeU[u] = width
  edgeV[v] = height
  const corners = positive
    ? [[0, 0], [1, 0], [1, 1], [0, 1]]
    : [[0, 0], [0, 1], [1, 1], [1, 0]]
  for (const [a, b] of corners) {
    positions.push(
      origin[0] + edgeU[0] * a + edgeV[0] * b,
      origin[1] + edgeU[1] * a + edgeV[1] * b + verticalOffset,
      origin[2] + edgeU[2] * a + edgeV[2] * b,
    )
    // Keep the atlas orientation consistent with world X/Y/Z. On X-normal
    // faces the greedy axes put world Y first; on horizontal faces their X/Z
    // order differs from the atlas order, so those UV pairs must be swapped.
    if (axis === 2) uvs.push(width * a, height * b)
    else uvs.push(height * b, width * a)
    tiles.push(tile)
  }
  // Corner order already flips for negative faces; reversing indices again
  // would turn those faces inward and make WebGL back-face culling hide them.
  indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
}
