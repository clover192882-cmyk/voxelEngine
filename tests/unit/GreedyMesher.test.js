import test from 'node:test'
import assert from 'node:assert/strict'
import { meshVoxelSection } from '../../src/engine/meshing/GreedyMesher.js'

const registry = [{ id: 1, name: 'stone', texture: 3, opaque: true }]

test('a single voxel emits six exterior quads', () => {
  const mesh = meshVoxelSection((x, y, z) => x === 0 && y === 0 && z === 0 ? 1 : 0, 0, 0, 0, 8, registry)
  assert.equal(mesh.quadCount, 6)
  assert.equal(mesh.positions.length, 24 * 3)
  assert.equal(mesh.indices.length, 36)
})

test('greedy meshing hides the shared face and merges the remaining coplanar faces', () => {
  const read = (x, y, z) => y === 0 && z === 0 && (x === 0 || x === 1) ? 1 : 0
  const mesh = meshVoxelSection(read, 0, 0, 0, 8, registry)
  assert.equal(mesh.quadCount, 6)
  assert.equal(mesh.indices.length, 36)
})

test('binary face extraction matches scalar reference geometry', () => {
  const read = (x, y, z) => {
    if (y < 0 || y >= 16) return 0
    return (Math.abs(x * 3 + y * 5 + z * 7) % 11) < 6 ? 1 : 0
  }
  const scalar = meshVoxelSection(read, 0, 0, 0, 16, registry, { algorithm: 'scalar' })
  const binary = meshVoxelSection(read, 0, 0, 0, 16, registry, { algorithm: 'binary' })
  assert.equal(binary.quadCount, scalar.quadCount)
  for (const attribute of ['positions', 'uvs', 'tiles', 'indices']) assert.deepEqual(binary[attribute], scalar[attribute])
})

test('atlas tile zero is a valid visible texture', () => {
  const customRegistry = [{ id: 9, name: 'charcoal', texture: 0, opaque: true }]
  const mesh = meshVoxelSection((x, y, z) => x === 0 && y === 0 && z === 0 ? 9 : 0, 0, 0, 0, 8, customRegistry)
  assert.equal(mesh.quadCount, 6)
  assert.deepEqual([...new Set(mesh.tiles)], [0])
})

test('all six voxel face windings point outward', () => {
  const mesh = meshVoxelSection((x, y, z) => x === 0 && y === 0 && z === 0 ? 1 : 0, 0, 0, 0, 8, registry)
  const normals = new Set()
  for (let face = 0; face < mesh.indices.length; face += 6) {
    const [ia, ib, ic] = mesh.indices.slice(face, face + 3)
    const point = (index) => mesh.positions.slice(index * 3, index * 3 + 3)
    const a = point(ia), b = point(ib), c = point(ic)
    const ab = b.map((n, i) => n - a[i]), ac = c.map((n, i) => n - a[i])
    const normal = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]]
    const axis = normal.findIndex((n) => Math.abs(n) > 0)
    normals.add(`${axis}:${Math.sign(normal[axis])}`)
  }
  assert.deepEqual([...normals].sort(), ['0:-1', '0:1', '1:-1', '1:1', '2:-1', '2:1'])
})

test('vertical face UVs keep texture height aligned with world Y', () => {
  const mesh = meshVoxelSection((x, y, z) => x === 0 && y === 0 && z === 0 ? 1 : 0, 0, 0, 0, 8, registry)
  for (let face = 0; face < 6; face++) {
    const firstVertex = face * 4
    const vertices = Array.from({ length: 4 }, (_, n) => {
      const i = firstVertex + n
      return { y: mesh.positions[i * 3 + 1], v: mesh.uvs[i * 2 + 1] }
    })
    const ys = new Set(vertices.map((vertex) => vertex.y))
    if (ys.size === 1) continue
    assert.ok(vertices.filter((vertex) => vertex.y === 0).every((vertex) => vertex.v === 0))
    assert.ok(vertices.filter((vertex) => vertex.y === 1).every((vertex) => vertex.v === 1))
  }
})

test('transparent blocks emit separate mesh geometry without hiding opaque neighbors', () => {
  const mixedRegistry = [
    { id: 0, name: 'air', texture: 0, opaque: false, transparent: false },
    { id: 4, name: 'sand', texture: 4, opaque: true, transparent: false },
    { id: 7, name: 'water', texture: 8, opaque: false, transparent: true },
  ]
  const read = (x, y, z) => {
    if (x < 0 || x > 1 || z !== 0) return 0
    if (y === 0) return 4
    if (y === 1) return 7
    return 0
  }
  const scalar = meshVoxelSection(read, 0, 0, 0, 8, mixedRegistry, { algorithm: 'scalar' })
  const binary = meshVoxelSection(read, 0, 0, 0, 8, mixedRegistry, { algorithm: 'binary' })

  assert.equal(scalar.isSolid, false)
  assert.equal(scalar.quadCount, 6, 'sand emits all 6 exterior faces including the top under water')
  assert.ok(scalar.transparent, 'water emits separate transparent geometry')
  assert.equal(scalar.transparent.quadCount, 5, 'water culls its bottom face against sand and merges adjacent water faces')
  assert.equal(binary.transparent.quadCount, scalar.transparent.quadCount)
  for (const attr of ['positions', 'uvs', 'tiles', 'indices']) {
    assert.deepEqual(binary.transparent[attr], scalar.transparent[attr])
  }
})

test('isSolid is true only when every voxel in the section is opaque', () => {
  const solid = meshVoxelSection(() => 1, 0, 0, 0, 8, registry)
  assert.equal(solid.isSolid, true)
  const partial = meshVoxelSection((x, y, z) => x === 0 && y === 0 && z === 0 ? 0 : 1, 0, 0, 0, 8, registry)
  assert.equal(partial.isSolid, false)
})
