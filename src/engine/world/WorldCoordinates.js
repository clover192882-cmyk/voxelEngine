/** Convert world coordinates to section coordinates, including negatives. */
export const sectionOf = (value, sectionSize) => Math.floor(value / sectionSize)
export const localOf = (value, sectionSize) => ((value % sectionSize) + sectionSize) % sectionSize
export const sectionKey = (sx, sy, sz) => `${sx},${sy},${sz}`
export const voxelKey = (x, y, z) => `${x},${y},${z}`

export function worldToSection(x, y, z, sectionSize) {
  return { sx: sectionOf(x, sectionSize), sy: sectionOf(y, sectionSize), sz: sectionOf(z, sectionSize) }
}
