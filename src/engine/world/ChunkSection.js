/** Dense section storage is allocated only for sections containing non-air voxels. */
export class ChunkSection {
  constructor(sx, sy, sz, size) {
    this.sx = sx
    this.sy = sy
    this.sz = sz
    this.size = size
    this.blocks = null
    this.revision = 0
    this.mesh = null
    this.visible = true
  }

  get index() { return this.sx * 73856093 ^ this.sy * 19349663 ^ this.sz * 83492791 }
  get empty() { return this.blocks === null }

  setLocal(x, y, z, blockId) {
    if (blockId !== 0 && !this.blocks) this.blocks = new Uint16Array(this.size ** 3)
    if (!this.blocks) return false
    const i = x + this.size * (z + this.size * y)
    if (this.blocks[i] === blockId) return false
    this.blocks[i] = blockId
    this.revision++
    return true
  }

  getLocal(x, y, z) {
    if (!this.blocks) return 0
    return this.blocks[x + this.size * (z + this.size * y)]
  }
}
