import { hash2 } from './SeededRandom.js'

const smooth = (t) => t * t * (3 - 2 * t)

export function valueNoise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z)
  const fx = smooth(x - ix), fz = smooth(z - iz)
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed)
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed)
  const top = a + (b - a) * fx
  const bottom = c + (d - c) * fx
  return top + (bottom - top) * fz
}

/** Fractal Brownian motion in [0, 1); independent of chunk request order. */
export function fbm(x, z, seed, octaves = 4) {
  let sum = 0, weight = 0, amplitude = 1, frequency = 1
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * frequency, z * frequency, seed + i * 101) * amplitude
    weight += amplitude
    amplitude *= 0.5
    frequency *= 2
  }
  return sum / weight
}
