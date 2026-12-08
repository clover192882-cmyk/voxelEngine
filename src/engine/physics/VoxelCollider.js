/** Axis-separated voxel AABB collision. Position is the actor's bottom-center point. */
export class VoxelCollider {
  constructor(world, { halfWidth = 0.3, height = 1.8, maxStep = 0.25, stepHeight = 1.02 } = {}) {
    this.world = world
    this.halfWidth = halfWidth
    this.height = height
    this.maxStep = maxStep
    this.stepHeight = stepHeight
  }

  overlaps(position) {
    const minX = Math.floor(position.x - this.halfWidth + 1e-6)
    const maxX = Math.floor(position.x + this.halfWidth - 1e-6)
    const minY = Math.floor(position.y + 1e-6)
    const maxY = Math.floor(position.y + this.height - 1e-6)
    const minZ = Math.floor(position.z - this.halfWidth + 1e-6)
    const maxZ = Math.floor(position.z + this.halfWidth - 1e-6)
    for (let y = minY; y <= maxY; y++) for (let z = minZ; z <= maxZ; z++) for (let x = minX; x <= maxX; x++) {
      if (y < 0) return true
      const id = this.world.getBlock(x, y, z)
      if (this.world.registry.get(id).collidable) return true
    }
    return false
  }

  move(position, displacement, canStep = false) {
    const collisions = { x: false, y: false, z: false, grounded: false }
    for (const axis of ['x', 'z', 'y']) {
      const amount = displacement[axis]
      if (!amount) continue
      const steps = Math.max(1, Math.ceil(Math.abs(amount) / this.maxStep))
      const delta = amount / steps
      for (let i = 0; i < steps; i++) {
        position[axis] += delta
        if (!this.overlaps(position)) continue
        position[axis] -= delta
        if (canStep && axis !== 'y') {
          position.y += this.stepHeight
          position[axis] += delta
          if (!this.overlaps(position)) continue
          position[axis] -= delta
          position.y -= this.stepHeight
        }
        collisions[axis] = true
        if (axis === 'y' && delta < 0) collisions.grounded = true
        break
      }
    }
    if (!collisions.grounded && displacement.y <= 0) {
      const probe = { ...position, y: position.y - 0.035 }
      collisions.grounded = this.overlaps(probe)
    }
    return collisions
  }
}
