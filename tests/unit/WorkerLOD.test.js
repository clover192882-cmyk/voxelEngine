import test from 'node:test'
import assert from 'node:assert/strict'
import { downsampleTerrainCell, downsampleVoxelCell, meshWorldSection } from '../../src/engine/worker.js'

test('terrain LOD pools horizontally while retaining each world-space height layer', () => {
  const read = (x, y, z) => y <= 4 ? 2 : 0
  assert.equal(downsampleTerrainCell(read, -1, 4, 0, 8), 2)
  assert.equal(downsampleTerrainCell(read, -1, 5, 0, 8), 0)
  assert.equal(downsampleTerrainCell((x, y, z) => x === 0 && z === 0 && y <= 1 ? 7 : 0, 0, 0, 0, 2), 7, 'sparse water stays connected below its fixed surface level')
})

test('coarse terrain mesh keeps section dimensions in world space and vertical units unchanged', () => {
  const registry = [
    { id: 0, name: 'air', texture: 0, opaque: false },
    { id: 1, name: 'stone', texture: 3, opaque: true },
  ]
  const mesh = meshWorldSection({
    size: 16, sx: 0, sy: 0, sz: 0, lodStep: 8, registry,
    world: { seed: 1, height: 16 },
  }, () => (x, y) => y <= 4 ? 1 : 0)
  const binaryMesh = meshWorldSection({
    size: 16, sx: 0, sy: 0, sz: 0, lodStep: 8, registry, mesher: 'binary',
    world: { seed: 1, height: 16 },
  }, () => (x, y) => y <= 4 ? 1 : 0)
  assert.equal(binaryMesh.quadCount, mesh.quadCount)
  assert.deepEqual(binaryMesh.positions, mesh.positions)
  const xs = [], ys = [], zs = []
  for (let i = 0; i < mesh.positions.length; i += 3) {
    xs.push(mesh.positions[i]); ys.push(mesh.positions[i + 1]); zs.push(mesh.positions[i + 2])
  }
  assert.equal(Math.min(...xs), 0)
  assert.equal(Math.max(...xs), 16)
  assert.equal(Math.min(...zs), 0)
  assert.equal(Math.max(...zs), 16)
  assert.equal(Math.max(...ys), 5)
})

test('hierarchical LOD pooling thresholds leaves and preserves any trunk wood', () => {
  const leaves = new Set(['0,0,0', '1,0,0', '0,1,0'])
  const sparse = new Set(['0,0,0', '1,1,0'])
  const readLeaves = (set) => (x, y, z) => set.has(`${x},${y},${z}`) ? 6 : 0

  assert.equal(downsampleVoxelCell(readLeaves(leaves), 0, 0, 0, 2), 6, 'three of eight leaves pass the default 37.5% threshold')
  assert.equal(downsampleVoxelCell(readLeaves(sparse), 0, 0, 0, 2), 0, 'sparse leaf edges are removed')
  assert.equal(downsampleVoxelCell((x, y, z) => y === 0 && x < 2 && z === 0 ? 6 : 0, 0, 0, 0, 2), 6, 'a two-of-four horizontal leaf tier preserves a thin canopy layer')
  assert.equal(downsampleVoxelCell((x, y, z) => x === 0 && y === 0 && z === 0 ? 5 : 0, 0, 0, 0, 2), 5, 'one wood voxel preserves a thin trunk')
  assert.equal(downsampleVoxelCell((x, y, z) => x < 4 && y < 4 && z < 4 ? 6 : 0, 0, 0, 0, 4), 6, 'dense leaves survive multiple 2x pooling stages')
  assert.equal(downsampleVoxelCell((x, y, z) => x < 2 && y < 2 && z < 2 ? 6 : 0, 0, 0, 0, 4), 0, 'one occupied child cell does not fill an entire distant LOD cell')
})

test('negative LOD cells sample from their exact floor-aligned world corner', () => {
  const visited = []
  downsampleVoxelCell((x, y, z) => { visited.push([x, y, z]); return 0 }, -1, 0, 0, 2)
  assert.deepEqual(visited.slice(0, 8), [
    [-2, 0, 0], [-1, 0, 0], [-2, 0, 1], [-1, 0, 1],
    [-2, 1, 0], [-1, 1, 0], [-2, 1, 1], [-1, 1, 1],
  ])
})

test('coarse LOD keeps grass and foliage materials on exposed surfaces', () => {
  const registry = [
    { id: 0, name: 'air', texture: 0, opaque: false },
    { id: 1, name: 'grass', texture: 1, opaque: true },
    { id: 2, name: 'dirt', texture: 2, opaque: true },
  ]
  const data = {
    size: 16,
    sx: 0,
    sy: 0,
    sz: 0,
    lodStep: 2,
    registry,
    world: { seed: 1, height: 16 },
  }
  const mesh = meshWorldSection(data, () => (x, y, z) => {
    if (y < 0 || y > 8) return 0
    return y === 8 ? 1 : 2
  })

  assert.ok(mesh.tiles.includes(1), 'the exposed coarse terrain should use the grass top texture')
})

test('matching LOD sections cull faces against real voxel neighbors across their boundary', () => {
  const registry = [
    { id: 0, name: 'air', texture: 0, opaque: false },
    { id: 1, name: 'stone', texture: 3, opaque: true },
  ]
  const mesh = meshWorldSection({
    size: 16,
    sx: 0,
    sy: 0,
    sz: 0,
    lodStep: 1,
    registry,
    world: { seed: 1, height: 16 },
    openSectionBoundaries: { xNeg: true, xPos: false, zNeg: true, zPos: true },
  }, () => (x, y, z) => y === 0 && z === 0 && (x === 15 || x === 16) ? 1 : 0)

  assert.equal(mesh.quadCount, 5)

  const cappedMesh = meshWorldSection({
    size: 16,
    sx: 0,
    sy: 0,
    sz: 0,
    lodStep: 1,
    registry,
    world: { seed: 1, height: 16 },
    openSectionBoundaries: { xNeg: true, xPos: true, zNeg: true, zPos: true },
  }, () => (x, y, z) => y === 0 && z === 0 && (x === 15 || x === 16) ? 1 : 0)

  assert.equal(cappedMesh.quadCount, 6, 'a conservative LOD seam cap should keep the edge face')
})
