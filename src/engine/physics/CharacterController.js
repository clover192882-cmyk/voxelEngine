import { VoxelCollider } from './VoxelCollider.js'

/** Lightweight voxel character movement; applications provide action values and camera yaw. */
export class CharacterController {
  constructor(world, position = { x: 0, y: 20, z: 0 }, options = {}) {
    this.position = { ...position }
    this.velocity = { x: 0, y: 0, z: 0 }
    this.speed = options.speed ?? 5.5
    this.gravity = options.gravity ?? 22
    this.jumpSpeed = options.jumpSpeed ?? 8
    this.grounded = false
    this.collider = new VoxelCollider(world, options)
  }

  update(dt, input = {}, yaw = 0) {
    const forward = Math.max(-1, Math.min(1, input.forward ?? 0))
    const right = Math.max(-1, Math.min(1, input.right ?? 0))
    const length = Math.hypot(forward, right) || 1
    this.velocity.x = (-Math.sin(yaw) * forward + Math.cos(yaw) * right) * this.speed / length
    this.velocity.z = (-Math.cos(yaw) * forward - Math.sin(yaw) * right) * this.speed / length
    if (this.grounded && input.jump) this.velocity.y = this.jumpSpeed
    this.velocity.y -= this.gravity * dt
    const collisions = this.collider.move(this.position, {
      x: this.velocity.x * dt,
      y: this.velocity.y * dt,
      z: this.velocity.z * dt,
    }, this.grounded)
    if (collisions.x) this.velocity.x = 0
    if (collisions.y) this.velocity.y = 0
    if (collisions.z) this.velocity.z = 0
    this.grounded = collisions.grounded
    return { position: this.position, velocity: this.velocity, grounded: this.grounded, collisions }
  }
}
