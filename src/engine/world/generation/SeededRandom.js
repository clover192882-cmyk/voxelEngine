/** Small deterministic integer hash usable in workers and on the main thread. */
export function hash2(x, z, seed) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(seed | 0, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

export function hash3(x, y, z, seed) {
  return hash2(x ^ Math.imul(y, 1597334677), z ^ Math.imul(y, 3812015801), seed)
}

export class SeededRandom {
  constructor(seed = 1) { this.state = seed >>> 0 || 1 }
  next() {
    let t = this.state += 0x6D2B79F5
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
