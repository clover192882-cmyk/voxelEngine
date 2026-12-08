import { Vector3 } from 'three'
import { BLOCKS } from '../engine/world/BlockRegistry.js'
import { voxelRaycast } from '../engine/physics/Raycast.js'
import { CharacterController } from '../engine/physics/CharacterController.js'

const MOVE_CODES = new Map([
  ['forward', 'KeyW'], ['back', 'KeyS'], ['left', 'KeyA'], ['right', 'KeyD'],
])
const KEY_CODES = new Map([['w', 'KeyW'], ['a', 'KeyA'], ['s', 'KeyS'], ['d', 'KeyD']])
const movementCode = (event) => MOVE_CODES.has(event.code) ? event.code : KEY_CODES.get(event.key?.toLowerCase())

/** Example application controls. Gameplay controls live in the sandbox, never in the engine. */
export class Sandbox {
  constructor(engine) {
    this.engine = engine
    this.canvas = engine.config.canvas
    this.keys = new Set()
    this.pointerLocked = false
    this.yaw = 0
    this.pitch = -0.24
    this.jumpQueued = false
    this.eyeHeight = 1.62
    this.lastHud = 0
    this.lodColorDebug = false
    this.wireframe = false
    this.speed = 11
    this.disposers = []
    const camera = engine.renderer.camera
    camera.position.set(8, 23, 34)
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ')
    this.player = new CharacterController(engine.world, {
      x: camera.position.x,
      y: camera.position.y - this.eyeHeight,
      z: camera.position.z,
    }, { speed: 11, gravity: 24, jumpSpeed: 9, halfWidth: 0.3, height: 1.8, maxStep: 0.25, stepHeight: 1.02 })
    this.bind()
  }

  listen(target, event, handler, options) {
    target.addEventListener(event, handler, options)
    this.disposers.push(() => target.removeEventListener(event, handler, options))
  }

  bind() {
    const profilerEnable = document.querySelector('#profiler-enable')
    const statsElement = document.querySelector('#stats')
    if (profilerEnable && statsElement) this.listen(profilerEnable, 'change', () => {
      statsElement.hidden = !profilerEnable.checked
    })
    const toggleLodDebug = () => {
      this.lodColorDebug = !this.lodColorDebug
      this.engine.renderer.setLODColorDebug(this.lodColorDebug)
    }
    const toggleWireframe = () => {
      this.wireframe = !this.wireframe
      this.engine.renderer.setWireframe(this.wireframe)
    }
    this.listen(window, 'keydown', (event) => {
      if (event.code === 'KeyL' && !event.repeat) { toggleLodDebug(); return }
      if (event.code === 'KeyV' && !event.repeat) { toggleWireframe(); return }
      if (event.code === 'Space') {
        event.preventDefault()
        if (!event.repeat) this.jumpQueued = true
        return
      }
      const code = movementCode(event)
      if (code) {
        event.preventDefault()
        this.keys.add(code)
      }
    })
    this.listen(window, 'keyup', (event) => {
      const code = movementCode(event)
      if (code) this.keys.delete(code)
    })
    this.listen(window, 'blur', () => { this.keys.clear(); this.jumpQueued = false })
    this.listen(document, 'pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas
      if (this.pointerLocked && !locked) this.keys.clear()
      this.pointerLocked = locked
    })
    this.listen(window, 'mousemove', (event) => {
      if (document.pointerLockElement !== this.canvas) return
      this.rotate(event.movementX, event.movementY)
    })
    this.listen(this.canvas, 'pointerdown', (event) => {
      if (event.pointerType !== 'touch' && event.button === 0) {
        if (!document.pointerLockElement) this.canvas.requestPointerLock?.()
        this.edit('remove')
      }
    })
    this.listen(this.canvas, 'contextmenu', (event) => { event.preventDefault(); this.edit('place') })
    this.listen(this.canvas, 'auxclick', (event) => { if (event.button === 2) event.preventDefault() })
  }

  rotate(dx, dy) {
    this.yaw -= dx * 0.0022
    this.pitch = Math.max(-1.52, Math.min(1.52, this.pitch - dy * 0.0022))
  }

  update(dt) {
    const camera = this.engine.renderer.camera
    const pad = navigator.getGamepads?.().find((gamepad) => gamepad?.connected)
    const forward = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0) - (pad?.axes[1] ?? 0)
    const right = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0) + (pad?.axes[0] ?? 0)
    const jump = this.jumpQueued || Boolean(pad?.buttons[0]?.pressed)
    this.jumpQueued = false
    if (pad) {
      this.yaw -= (pad.axes[2] ?? 0) * dt * 1.8
      this.pitch = Math.max(-1.52, Math.min(1.52, this.pitch - (pad.axes[3] ?? 0) * dt * 1.5))
    }
    this.player.speed = this.speed * (this.keys.has('ControlLeft') ? 2 : 1)
    this.player.update(Math.min(dt, 0.05), { forward, right, jump }, this.yaw)
    camera.position.set(this.player.position.x, this.player.position.y + this.eyeHeight, this.player.position.z)
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ')
    this.updateHud()
  }

  edit(action) {
    const camera = this.engine.renderer.camera
    camera.updateMatrixWorld()
    const direction = camera.getWorldDirection(new Vector3())
    const hit = voxelRaycast(camera.position, direction, (x, y, z) => {
      const id = this.engine.world.getBlock(x, y, z)
      return id === BLOCKS.WATER ? BLOCKS.AIR : id
    }, 7)
    if (!hit) return
    if (action === 'remove') this.engine.world.setBlock(hit.x, hit.y, hit.z, BLOCKS.AIR)
    else this.engine.world.setBlock(hit.x + hit.normal.x, hit.y + hit.normal.y, hit.z + hit.normal.z, BLOCKS.DIRT)
  }

  updateHud() {
    const now = performance.now()
    if (now - this.lastHud < 250) return
    this.lastHud = now
    const stats = this.engine.diagnostics.getStats()
    const gpu = stats.gpuMs === null ? 'unavailable' : `${stats.gpuMs.toFixed(1)} ms`
    const details = [
      `FPS ${stats.fps.toFixed(0)}    CPU ${stats.cpuMs.toFixed(1)} ms    GPU ${gpu}`,
      `CPU P95/P99 ${stats.p95Ms.toFixed(1)} / ${stats.p99Ms.toFixed(1)} ms`,
      `GPU P95/P99 ${stats.gpuP95Ms === null ? 'unavailable' : `${stats.gpuP95Ms.toFixed(1)} / ${stats.gpuP99Ms.toFixed(1)} ms`}`,
      `Resolution ${stats.renderWidth} x ${stats.renderHeight}`,
      `Pixel ratio ${(stats.adaptiveResolution?.currentPixelRatio ?? 1).toFixed(2)}    Adaptive tier ${stats.adaptiveResolution?.performanceTier ?? 2}    Timing ${stats.adaptiveResolution?.timingSource ?? 'waiting'}${stats.adaptiveResolution?.timingSource === 'frame' && stats.adaptiveResolution.averageFrameMs !== null ? ` (${stats.adaptiveResolution.averageFrameMs.toFixed(1)} ms)` : ''}`,
      `GPU queries ${stats.gpuTimer?.pendingQueries ?? 0} pending, ${stats.gpuTimer?.droppedQueries ?? 0} dropped`,
      `Columns ${stats.loadedColumns ?? 0} (${stats.parentColumnsRejected ?? 0} culled)    Sections ${stats.loadedSections ?? 0}`,
      `Visible ${stats.visibleSections ?? 0}    Culled ${stats.culledSections ?? 0} (${stats.frustumCulledSections ?? 0} frustum, ${stats.occlusionCulledSections ?? 0} occluded)`,
      `Draw calls ${stats.drawCalls ?? 0}    Render triangles ${(stats.renderTriangles ?? 0).toLocaleString()}`,
      `LOD 0/1/2/3 ${stats.lodDistribution?.map((count) => count.toLocaleString()).join(' / ') ?? '0 / 0 / 0 / 0'}`,
      `Workers ${stats.workerCount ?? 0} (${stats.activeWorkers ?? 0} active)    Queue ${stats.queuedJobs ?? 0}`,
      `Worker meshing avg ${stats.meshMs?.toFixed(2) ?? '0.00'} ms (${stats.meshedSectionSamples ?? 0} recent results)`,
      `Upload queue ${stats.uploadQueue ?? 0}    Last/max ${stats.uploadMs?.toFixed(2) ?? '0.00'} / ${stats.maxUploadMs?.toFixed(2) ?? '0.00'} ms`,
      `Mesh data ${((stats.meshBytes ?? 0) / 1048576).toFixed(1)} MiB    GPU geometries/textures ${stats.gpuGeometries ?? 0} / ${stats.gpuTextures ?? 0}`,
      `Edits ${stats.edits ?? 0}    Seed ${this.engine.world.seed}`,
      `WebGL 2    ${stats.capabilities?.renderer ?? 'GPU info unavailable'}`,
    ]
    const statsElement = document.querySelector('#stats')
    if (statsElement) statsElement.textContent = details.join('\n')
  }

  dispose() {
    for (const dispose of this.disposers.splice(0)) dispose()
    this.keys.clear()
    this.jumpQueued = false
  }
}
