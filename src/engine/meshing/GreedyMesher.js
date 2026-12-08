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

function createBinaryMetadata(definitions) {
  let maxId = 0
  for (const id of definitions.keys()) maxId = Math.max(maxId, id)
  // Keep the per-pass material-row bitsets small for custom, sparse registries.
  if (maxId > 63) return null

  const opaqueById = new Uint8Array(maxId + 1)
  opaqueById.fill(1)
  const faceTilesById = new Uint16Array((maxId + 1) * 6)
  let maxFaceTile = 0
  for (let id = 0; id <= maxId; id++) {
    opaqueById[id] = isBlockOpaque(id, definitions) ? 1 : 0
    for (let axis = 0; axis < 3; axis++) for (let sign = 0; sign < 2; sign++) {
      const tile = faceTexture(id, axis, Boolean(sign), definitions)
      faceTilesById[id * 6 + axis * 2 + sign] = tile
      maxFaceTile = Math.max(maxFaceTile, tile)
    }
  }
  return { opaqueById, faceTilesById, rowCodeCount: Math.max(maxId, maxFaceTile) + 2 }
}

function meshPass(padded, index, dimensions, definitions, algorithm, transparentPass, binaryMetadata) {
  const [sizeX, sizeY, sizeZ] = dimensions
  const positions = [], uvs = [], tiles = [], indices = []
  const axisSize = [sizeX, sizeY, sizeZ]
  const coord = [0, 0, 0]
  const maxDimension = Math.max(...dimensions)
  const binaryBlocks = algorithm === 'binary' ? new Uint16Array(maxDimension) : null
  const binaryRowMasks = binaryMetadata
    ? new Uint16Array(binaryMetadata.rowCodeCount * maxDimension)
    : null
  const binaryRowCoverage = binaryRowMasks ? new Uint16Array(maxDimension) : null
  const paddedSizeX = sizeX + 2
  const paddedSizeZ = sizeZ + 2
  const stride = [1, paddedSizeX * paddedSizeZ, paddedSizeX]

  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3
    const v = (axis + 2) % 3
    for (let sign = 0; sign < 2; sign++) {
      const step = sign ? 1 : -1
      const positive = Boolean(sign)
      const size = axisSize[axis], widthSize = axisSize[u], heightSize = axisSize[v]
      const mask = new Uint16Array(widthSize * heightSize)
      for (let slice = 0; slice < size; slice++) {
        if (algorithm === 'binary') mask.fill(0)
        if (binaryRowMasks) binaryRowMasks.fill(0)
        if (binaryRowCoverage) binaryRowCoverage.fill(0, 0, heightSize)
        let binaryMergeCompatible = Boolean(binaryRowMasks)
        let n = 0
        for (let j = 0; j < heightSize; j++) {
          if (algorithm === 'binary' && widthSize <= 16) {
            let occupied = 0, hiddenFaces = 0
            coord[axis] = slice
            coord[u] = 0
            coord[v] = j
            const rowIndex = index(coord[0], coord[1], coord[2])
            const rowStride = stride[u]
            const neighborOffset = step * stride[axis]
            for (let i = 0; i < widthSize; i++) {
              const currentIndex = rowIndex + i * rowStride
              const block = padded[currentIndex]
              binaryBlocks[i] = block
              if (block === BLOCKS.AIR) continue
              const opaque = binaryMetadata && block < binaryMetadata.opaqueById.length
                ? binaryMetadata.opaqueById[block] !== 0
                : isBlockOpaque(block, definitions)
              if (transparentPass ? opaque : !opaque) continue
              occupied |= 1 << i
              const neighbor = padded[currentIndex + neighborOffset]
              const neighborOpaque = binaryMetadata && neighbor < binaryMetadata.opaqueById.length
                ? binaryMetadata.opaqueById[neighbor] !== 0
                : isBlockOpaque(neighbor, definitions)
              const hidden = transparentPass
                ? neighbor !== BLOCKS.AIR && (neighbor === block || neighborOpaque)
                : neighborOpaque
              if (hidden) hiddenFaces |= 1 << i
            }
            let exposed = occupied & ~hiddenFaces
            while (exposed) {
              const bit = exposed & -exposed
              const i = 31 - Math.clz32(bit)
              const block = binaryBlocks[i]
              const faceIndex = block * 6 + axis * 2 + sign
              const encodedTile = transparentPass
                ? block + 1
                : (binaryMetadata && faceIndex < binaryMetadata.faceTilesById.length
                  ? binaryMetadata.faceTilesById[faceIndex]
                  : faceTexture(block, axis, positive, definitions)) + 1
              mask[j * widthSize + i] = encodedTile
              if (binaryRowMasks && encodedTile > 0 && encodedTile < binaryMetadata.rowCodeCount) {
                const rowBit = 1 << i
                binaryRowMasks[encodedTile * maxDimension + j] |= rowBit
                binaryRowCoverage[j] |= rowBit
              } else if (binaryRowMasks && encodedTile !== 0) {
                binaryMergeCompatible = false
              }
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

        if (binaryRowMasks && binaryMergeCompatible) {
          for (let j = 0; j < heightSize; j++) {
            let remaining = binaryRowCoverage[j]
            while (remaining) {
              const firstBit = remaining & -remaining
              const i = 31 - Math.clz32(firstBit)
              const encodedTile = mask[j * widthSize + i]
              const rowStart = encodedTile * maxDimension
              const rowBits = binaryRowMasks[rowStart + j] >>> i
              const columnsLeft = widthSize - i
              const columnMask = (1 << columnsLeft) - 1
              const gapBits = (~rowBits) & columnMask
              const width = gapBits
                ? 31 - Math.clz32(gapBits & -gapBits)
                : columnsLeft
              const span = ((1 << width) - 1) << i
              const block = transparentPass ? encodedTile - 1 : BLOCKS.AIR
              const tile = transparentPass
                ? faceTexture(block, axis, positive, definitions)
                : encodedTile - 1
              let height = 1
              while (j + height < heightSize && (binaryRowMasks[rowStart + j + height] & span) === span) height++
              appendQuad(axis, u, v, positive, slice, i, j, width, height, tile, positions, uvs, tiles, indices,
                transparentPass && block === BLOCKS.WATER ? -WATER_SURFACE_PIXEL : 0)
              for (let dy = 0; dy < height; dy++) {
                binaryRowMasks[rowStart + j + dy] &= ~span
                binaryRowCoverage[j + dy] &= ~span
              }
              remaining = binaryRowCoverage[j]
            }
          }
          continue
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
  const binaryMetadata = algorithm === 'binary' ? createBinaryMetadata(definitions) : null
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

  const opaque = meshPass(padded, index, dimensions, definitions, algorithm, false, binaryMetadata)
  const transparent = hasTransparent ? meshPass(padded, index, dimensions, definitions, algorithm, true, binaryMetadata) : null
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
