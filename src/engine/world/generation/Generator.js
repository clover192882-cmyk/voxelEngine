/** A world with no application generator is empty by definition. */
export function createEmptyBlockReader() { return () => 0 }

/** Apply authoritative world edits around an application-provided deterministic reader. */
export function makeBlockReader({ height, edits = [] }, generate = createEmptyBlockReader()) {
  const editMap = edits instanceof Map ? edits : new Map(edits.map(([x, y, z, id]) => [`${x},${y},${z}`, id]))
  return (x, y, z) => {
    const key = `${x},${y},${z}`
    if (editMap.has(key)) return editMap.get(key)
    if (y < 0 || y >= height) return 0
    return generate(x, y, z)
  }
}
