import * as THREE from 'three'

export function hash2D(x, z, seed = 0) {
  let n = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(seed, 1442695041)) | 0
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

export function valueNoise2D(x, z, seed = 0) {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const fx = x - ix
  const fz = z - iz

  const u = fx * fx * (3 - 2 * fx)
  const v = fz * fz * (3 - 2 * fz)

  const a = hash2D(ix, iz, seed)
  const b = hash2D(ix + 1, iz, seed)
  const c = hash2D(ix, iz + 1, seed)
  const d = hash2D(ix + 1, iz + 1, seed)

  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
}

export function fbm2D(x, z, octaves, seed) {
  let sum = 0
  let amp = 0.5
  let freq = 1
  let norm = 0
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2D(x * freq, z * freq, seed + i * 31)
    norm += amp
    amp *= 0.5
    freq *= 2.03
  }
  return sum / norm
}

function createSeededRandom(seed) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10)
}

function lerp(a, b, t) {
  return a + (b - a) * t
}

function wrapMod(n, period) {
  const m = n % period
  return m < 0 ? m + period : m
}

function buildWorleyTable(period, seed) {
  const rand = createSeededRandom(seed)
  const total = period * period * period
  const points = new Float32Array(total * 3)
  for (let i = 0; i < total * 3; i++) {
    points[i] = rand()
  }
  return points
}

function sampleTileableWorley(x, y, z, period, points) {
  const px = x * period
  const py = y * period
  const pz = z * period

  const ix = Math.floor(px)
  const iy = Math.floor(py)
  const iz = Math.floor(pz)

  const fx = px - ix
  const fy = py - iy
  const fz = pz - iz

  let minDistSq = 10.0

  for (let dz = -1; dz <= 1; dz++) {
    const cz = wrapMod(iz + dz, period)
    const zBase = cz * period * period
    for (let dy = -1; dy <= 1; dy++) {
      const cy = wrapMod(iy + dy, period)
      const yBase = zBase + cy * period
      for (let dx = -1; dx <= 1; dx++) {
        const cx = wrapMod(ix + dx, period)
        const idx = (yBase + cx) * 3

        const ox = dx + points[idx] - fx
        const oy = dy + points[idx + 1] - fy
        const oz = dz + points[idx + 2] - fz
        const distSq = ox * ox + oy * oy + oz * oz
        if (distSq < minDistSq) {
          minDistSq = distSq
        }
      }
    }
  }

  return Math.max(0.0, 1.0 - Math.sqrt(minDistSq))
}

function buildPerlinGradients(period, seed) {
  const rand = createSeededRandom(seed)
  const total = period * period * period
  const grads = new Float32Array(total * 3)
  for (let i = 0; i < total; i++) {
    const theta = rand() * Math.PI * 2.0
    const u = rand() * 2.0 - 1.0
    const s = Math.sqrt(1.0 - u * u)
    grads[i * 3] = s * Math.cos(theta)
    grads[i * 3 + 1] = s * Math.sin(theta)
    grads[i * 3 + 2] = u
  }
  return grads
}

function dotGrad(grads, period, gx, gy, gz, dx, dy, dz) {
  const cx = wrapMod(gx, period)
  const cy = wrapMod(gy, period)
  const cz = wrapMod(gz, period)
  const idx = ((cz * period + cy) * period + cx) * 3
  return grads[idx] * dx + grads[idx + 1] * dy + grads[idx + 2] * dz
}

function sampleTileablePerlin(x, y, z, period, grads) {
  const px = x * period
  const py = y * period
  const pz = z * period

  const x0 = Math.floor(px)
  const y0 = Math.floor(py)
  const z0 = Math.floor(pz)

  const fx = px - x0
  const fy = py - y0
  const fz = pz - z0

  const u = fade(fx)
  const v = fade(fy)
  const w = fade(fz)

  const n000 = dotGrad(grads, period, x0, y0, z0, fx, fy, fz)
  const n100 = dotGrad(grads, period, x0 + 1, y0, z0, fx - 1, fy, fz)
  const n010 = dotGrad(grads, period, x0, y0 + 1, z0, fx, fy - 1, fz)
  const n110 = dotGrad(grads, period, x0 + 1, y0 + 1, z0, fx - 1, fy - 1, fz)
  const n001 = dotGrad(grads, period, x0, y0, z0 + 1, fx, fy, fz - 1)
  const n101 = dotGrad(grads, period, x0 + 1, y0, z0 + 1, fx - 1, fy, fz - 1)
  const n011 = dotGrad(grads, period, x0, y0 + 1, z0 + 1, fx, fy - 1, fz - 1)
  const n111 = dotGrad(grads, period, x0 + 1, y0 + 1, z0 + 1, fx - 1, fy - 1, fz - 1)

  const nx00 = lerp(n000, n100, u)
  const nx10 = lerp(n010, n110, u)
  const nx01 = lerp(n001, n101, u)
  const nx11 = lerp(n011, n111, u)

  const nxy0 = lerp(nx00, nx10, v)
  const nxy1 = lerp(nx01, nx11, v)

  return lerp(nxy0, nxy1, w) * 0.5 + 0.5
}

function remap(value, low1, high1, low2, high2) {
  const t = (value - low1) / (high1 - low1)
  return low2 + Math.min(Math.max(t, 0.0), 1.0) * (high2 - low2)
}

function worleyFbm3D(x, y, z, basePeriod, tables) {
  let sum = 0.0
  let amp = 0.625
  let norm = 0.0
  let period = basePeriod

  for (let i = 0; i < 3; i++) {
    sum += amp * sampleTileableWorley(x, y, z, period, tables[i])
    norm += amp
    amp *= 0.5
    period *= 2
  }

  return sum / norm
}

function perlinFbm3D(x, y, z, basePeriod, gradTables) {
  let sum = 0.0
  let amp = 0.5
  let norm = 0.0
  let period = basePeriod

  for (let i = 0; i < gradTables.length; i++) {
    sum += amp * sampleTileablePerlin(x, y, z, period, gradTables[i])
    norm += amp
    amp *= 0.5
    period *= 2
  }

  return sum / norm
}

export function createShapeNoiseTexture(size = 64) {
  const data = new Uint8Array(size * size * size * 4)

  const perlinTables = [
    buildPerlinGradients(4, 101),
    buildPerlinGradients(8, 202),
    buildPerlinGradients(16, 303),
    buildPerlinGradients(32, 404),
  ]

  const worleyTablesA = [
    buildWorleyTable(4, 505),
    buildWorleyTable(8, 606),
    buildWorleyTable(16, 707),
  ]
  const worleyTablesB = [
    buildWorleyTable(8, 808),
    buildWorleyTable(16, 909),
    buildWorleyTable(32, 1010),
  ]
  const worleyTablesC = [
    buildWorleyTable(12, 1111),
    buildWorleyTable(24, 1212),
    buildWorleyTable(48, 1313),
  ]

  let offset = 0
  for (let z = 0; z < size; z++) {
    const nz = z / size
    for (let y = 0; y < size; y++) {
      const ny = y / size
      for (let x = 0; x < size; x++) {
        const nx = x / size

        const perlin = perlinFbm3D(nx, ny, nz, 4, perlinTables)
        const worley0 = worleyFbm3D(nx, ny, nz, 4, worleyTablesA)
        const worley1 = worleyFbm3D(nx, ny, nz, 8, worleyTablesB)
        const worley2 = worleyFbm3D(nx, ny, nz, 12, worleyTablesC)

        // Perlin-Worley hybrid: dilate Perlin FBM using multi-octave Worley billows
        const perlinWorley = remap(perlin, worley0 * 0.45 - 0.15, 1.0, 0.0, 1.0)

        data[offset] = Math.round(perlinWorley * 255)
        data[offset + 1] = Math.round(worley0 * 255)
        data[offset + 2] = Math.round(worley1 * 255)
        data[offset + 3] = Math.round(worley2 * 255)
        offset += 4
      }
    }
  }

  const texture = new THREE.Data3DTexture(data, size, size, size)
  texture.format = THREE.RGBAFormat
  texture.type = THREE.UnsignedByteType
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.wrapR = THREE.RepeatWrapping
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.unpackAlignment = 1
  texture.needsUpdate = true
  return texture
}

export function createDetailNoiseTexture(size = 32) {
  const data = new Uint8Array(size * size * size * 4)

  const tables0 = [
    buildWorleyTable(4, 2101),
    buildWorleyTable(8, 2202),
    buildWorleyTable(16, 2303),
  ]
  const tables1 = [
    buildWorleyTable(8, 2404),
    buildWorleyTable(16, 2505),
    buildWorleyTable(32, 2606),
  ]
  const tables2 = [
    buildWorleyTable(10, 2707),
    buildWorleyTable(20, 2808),
    buildWorleyTable(40, 2909),
  ]

  let offset = 0
  for (let z = 0; z < size; z++) {
    const nz = z / size
    for (let y = 0; y < size; y++) {
      const ny = y / size
      for (let x = 0; x < size; x++) {
        const nx = x / size

        const w0 = worleyFbm3D(nx, ny, nz, 4, tables0)
        const w1 = worleyFbm3D(nx, ny, nz, 8, tables1)
        const w2 = worleyFbm3D(nx, ny, nz, 10, tables2)

        data[offset] = Math.round(w0 * 255)
        data[offset + 1] = Math.round(w1 * 255)
        data[offset + 2] = Math.round(w2 * 255)
        data[offset + 3] = 255
        offset += 4
      }
    }
  }

  const texture = new THREE.Data3DTexture(data, size, size, size)
  texture.format = THREE.RGBAFormat
  texture.type = THREE.UnsignedByteType
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.wrapR = THREE.RepeatWrapping
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.unpackAlignment = 1
  texture.needsUpdate = true
  return texture
}

export function createWeatherTexture(size = 256) {
  const data = new Uint8Array(size * size * 4)

  const covGrads = [
    buildPerlinGradients(3, 3101),
    buildPerlinGradients(6, 3202),
    buildPerlinGradients(12, 3303),
  ]
  const typeGrads = [
    buildPerlinGradients(4, 3404),
    buildPerlinGradients(8, 3505),
    buildPerlinGradients(16, 3606),
  ]
  const warpGrads = [
    buildPerlinGradients(3, 3707),
    buildPerlinGradients(6, 3808),
  ]
  const worleyMacro = buildWorleyTable(5, 3909)

  let offset = 0
  for (let y = 0; y < size; y++) {
    const ny = y / size
    for (let x = 0; x < size; x++) {
      const nx = x / size

      const wx = (perlinFbm3D(nx, ny, 0.17, 3, warpGrads) - 0.5) * 0.14
      const wy = (perlinFbm3D(nx, ny, 0.63, 3, warpGrads) - 0.5) * 0.14

      const u = nx + wx
      const v = ny + wy

      const perlinMacro = perlinFbm3D(u, v, 0.25, 3, covGrads)
      const worleyCell = sampleTileableWorley(u, v, 0.5, 5, worleyMacro)
      const coverage = Math.min(Math.max(perlinMacro * 0.72 + worleyCell * 0.38 - 0.05, 0.0), 1.0)
      const cloudType = perlinFbm3D(u + 0.31, v + 0.19, 0.75, 4, typeGrads)
      const densityVar = perlinFbm3D(nx, ny, 0.41, 4, typeGrads)
      const turbulence = perlinFbm3D(nx, ny, 0.88, 3, warpGrads)

      data[offset] = Math.round(coverage * 255)
      data[offset + 1] = Math.round(cloudType * 255)
      data[offset + 2] = Math.round(densityVar * 255)
      data[offset + 3] = Math.round(turbulence * 255)
      offset += 4
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.unpackAlignment = 1
  texture.needsUpdate = true
  return texture
}
