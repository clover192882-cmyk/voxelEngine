import test from 'node:test'
import assert from 'node:assert/strict'
import { BLOCKS, BlockRegistry } from '../../src/engine/world/BlockRegistry.js'
import { createBlockReader, getTreesInSection, surfaceHeight } from '../../src/sandbox/DemoGenerator.js'
import { meshDemoSection } from '../../src/sandbox/DemoGenerator.worker.js'

test('sandbox trees match Minecraft oak proportions with a 4-layer canopy', () => {
  const seed = 731942
  const x = 14, z = -98
  const ground = surfaceHeight(x, z, seed)
  const read = createBlockReader({ seed, height: 48 })
  let trunkHeight = 0
  while (read(x, ground + 1 + trunkHeight, z) === BLOCKS.WOOD) trunkHeight++
  assert.ok(trunkHeight >= 4 && trunkHeight <= 6, 'oak trunk height should be 4-6 blocks')

  const top = ground + trunkHeight
  assert.equal(read(x + 2, top - 2, z), BLOCKS.LEAVES, 'bottom canopy layer has radius 2')
  assert.equal(read(x + 2, top - 1, z), BLOCKS.LEAVES, 'second canopy layer has radius 2')
  assert.equal(read(x + 1, top, z), BLOCKS.LEAVES, 'trunk-top layer has radius 1')
  assert.equal(read(x + 2, top, z), BLOCKS.AIR, 'trunk-top layer narrows to 3x3')
  assert.equal(read(x, top + 1, z), BLOCKS.LEAVES, 'crown cap covers the trunk top')
  assert.equal(read(x + 1, top + 1, z), BLOCKS.LEAVES, 'crown cap forms a plus cross')
  assert.equal(read(x + 1, top + 1, z + 1), BLOCKS.AIR, 'crown cap omits diagonal corners')
})

test('sandbox terrain fills low basins with water above a sand bed', () => {
  const seed = 731942
  const read = createBlockReader({ seed, height: 48 })
  let foundWater = false
  for (let z = -120; z <= 120 && !foundWater; z += 4) {
    for (let x = -120; x <= 120 && !foundWater; x += 4) {
      const ground = surfaceHeight(x, z, seed)
      if (ground < 14) {
        assert.equal(read(x, ground, z), BLOCKS.SAND)
        assert.equal(read(x, 14, z), BLOCKS.WATER)
        foundWater = true
      }
    }
  }
  assert.ok(foundWater, 'seeded terrain includes at least one water basin')
})

test('neighboring trees keep canopy separation so trunks never merge', () => {
  const seed = 731942
  const allTrees = []
  for (let sz = -6; sz <= 6; sz += 2) {
    for (let sx = -6; sx <= 6; sx += 2) {
      allTrees.push(...getTreesInSection({ sx, sy: 1, sz, size: 16, seed, height: 48 }))
    }
  }
  const unique = [...new Map(allTrees.map((t) => [`${t.x},${t.z}`, t])).values()]
  assert.ok(unique.length >= 10, 'sampled region contains multiple trees')
  for (let i = 0; i < unique.length; i++) {
    for (let j = i + 1; j < unique.length; j++) {
      const dist = Math.max(Math.abs(unique[i].x - unique[j].x), Math.abs(unique[i].z - unique[j].z))
      assert.ok(dist >= 5, `trees at (${unique[i].x},${unique[i].z}) and (${unique[j].x},${unique[j].z}) are too close`)
    }
  }
})

test('distant LOD sections keep single-voxel tree trunks without 2x2 doubling', () => {
  const seed = 731942
  const size = 16
  const sx = 0, sy = 1, sz = -7
  const trees = getTreesInSection({ sx, sy, sz, size, seed, height: 48 })
  assert.ok(trees.length > 0, 'fixture section contains at least one tree')
  const registry = new BlockRegistry().seal()

  for (const lodStep of [2, 4, 8]) {
    const mesh = meshDemoSection({
      size,
      sx,
      sy,
      sz,
      lodStep,
      registry,
      world: { seed, height: 48, generatorOptions: { trees: true }, edits: [] },
    })
    assert.equal(mesh.lodStep, lodStep)
    // Check that every wood quad has width 1 (no 2x2 or coarser doubled trunk quads).
    for (let q = 0; q < mesh.quadCount; q++) {
      const baseVertex = q * 4
      if (mesh.tiles[baseVertex] !== 5 && mesh.tiles[baseVertex] !== 0) continue
      const xs = new Set()
      const zs = new Set()
      for (let v = 0; v < 4; v++) {
        xs.add(mesh.positions[(baseVertex + v) * 3])
        zs.add(mesh.positions[(baseVertex + v) * 3 + 2])
      }
      const dx = Math.max(...xs) - Math.min(...xs)
      const dz = Math.max(...zs) - Math.min(...zs)
      assert.ok(dx <= 1 && dz <= 1, `LOD ${lodStep} trunk quad should stay 1 block wide (got ${dx}x${dz})`)
    }
  }
})
