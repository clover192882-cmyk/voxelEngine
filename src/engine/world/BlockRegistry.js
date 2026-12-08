/** Stable built-in block IDs shared by the engine worker and sandbox. */
export const BLOCKS = Object.freeze({
  AIR: 0,
  GRASS: 1,
  DIRT: 2,
  STONE: 3,
  SAND: 4,
  WOOD: 5,
  LEAVES: 6,
  WATER: 7,
})

const BUILT_INS = [
  { id: BLOCKS.AIR, name: 'air', texture: 0, opaque: false, transparent: false, collidable: false },
  { id: BLOCKS.GRASS, name: 'grass', texture: 1, opaque: true, transparent: false, collidable: true },
  { id: BLOCKS.DIRT, name: 'dirt', texture: 2, opaque: true, transparent: false, collidable: true },
  { id: BLOCKS.STONE, name: 'stone', texture: 3, opaque: true, transparent: false, collidable: true },
  { id: BLOCKS.SAND, name: 'sand', texture: 4, opaque: true, transparent: false, collidable: true },
  { id: BLOCKS.WOOD, name: 'wood', texture: 5, opaque: true, transparent: false, collidable: true },
  { id: BLOCKS.LEAVES, name: 'leaves', texture: 6, opaque: true, transparent: false, collidable: true },
  { id: BLOCKS.WATER, name: 'water', texture: 8, opaque: false, transparent: true, collidable: false },
]

/** Registry is sealed when workers start so IDs remain consistent. */
export class BlockRegistry {
  constructor() {
    this.byId = new Map()
    this.byName = new Map()
    this.sealed = false
    for (const block of BUILT_INS) this.register(block)
  }

  register(definition) {
    if (this.sealed) throw new Error('Block registry is sealed')
    const { id, name } = definition
    if (!Number.isInteger(id) || id < 0 || id > 65535) throw new RangeError('Block IDs must fit Uint16')
    const texture = definition.texture ?? id
    if (!Number.isInteger(texture) || texture < 0 || texture > 15) {
      throw new RangeError('Atlas texture IDs must be integers from 0 to 15')
    }
    try { structuredClone(definition) }
    catch { throw new TypeError('Block definitions must be serializable and cannot contain functions') }
    if (!name || this.byId.has(id) || this.byName.has(name)) throw new Error(`Duplicate or invalid block definition: ${name}`)
    const opaque = definition.opaque ?? true
    const transparent = definition.transparent ?? (id !== BLOCKS.AIR && !opaque)
    const block = Object.freeze({ opaque, transparent, collidable: true, ...definition, texture })
    this.byId.set(id, block)
    this.byName.set(name, block)
    return id
  }

  get(id) { return this.byId.get(id) ?? this.byId.get(BLOCKS.AIR) }
  id(name) { return this.byName.get(name)?.id ?? BLOCKS.AIR }
  seal() { this.sealed = true; return this.snapshot() }
  snapshot() { return [...this.byId.values()].map((block) => structuredClone(block)) }
}
