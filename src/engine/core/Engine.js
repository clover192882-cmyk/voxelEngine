import { Clock } from './Clock.js'
import { EventBus } from './EventBus.js'
import { detectCapabilities } from './Capabilities.js'
import { resolveEngineConfig } from './EngineConfig.js'
import { PerformanceMonitor } from '../diagnostics/PerformanceMonitor.js'
import { BenchmarkRunner } from '../diagnostics/BenchmarkRunner.js'
import { Renderer } from '../renderer/Renderer.js'
import { StorageManager } from '../storage/StorageManager.js'
import { World } from '../world/World.js'
import { PluginManager } from '../plugins/PluginManager.js'
import { createEmptyBlockReader } from '../world/generation/Generator.js'

const STATES = Object.freeze({
  CREATED: 'CREATED', INITIALIZING: 'INITIALIZING', READY: 'READY', RUNNING: 'RUNNING',
  PAUSED: 'PAUSED', DISPOSING: 'DISPOSING', DISPOSED: 'DISPOSED', FAILED: 'FAILED',
})

/** @typedef {{canvas?: HTMLCanvasElement, seed?: number, blocks?: object[], generator?: {createBlockReader: Function, createWorker: Function, options?: object}, world?: object, renderer?: object, environment?: {enabled?: boolean, clouds?: boolean, shadows?: boolean, dayLengthSeconds?: number, cloudResolutionScale?: number, cloudSteps?: number, cloudTemporalBlend?: number, qualityProfile?: string, weatherPreset?: string, waterQuality?: string, atmosphere?: object, cloudSettings?: object, shadowSettings?: object, water?: object}, meshing?: object, streaming?: object, storage?: object, diagnostics?: object}} EngineOptions */

/** Coordinates the engine lifecycle and exposes stable subsystem interfaces. */
export class VoxelEngine {
  constructor(options = {}) {
    this.options = options
    this.state = STATES.CREATED
    this.systems = new Map()
    this.plugins = new PluginManager(this)
    this.initializedSystems = []
    this.events = new EventBus()
    this.clock = new Clock()
    this.performance = new PerformanceMonitor()
    this.benchmarks = new BenchmarkRunner(this)
    this.frame = 0
    this.raf = 0
    this.previousFrame = 0
    this.lastRenderTime = 0
    this.config = null
    this.capabilities = null
    this.renderer = null
    this.world = null
    this.storage = null
    this.wasRunningBeforeContextLoss = false
    this.onContextLost = (event) => {
      event.preventDefault()
      this.wasRunningBeforeContextLoss = this.state === STATES.RUNNING
      if (this.state === STATES.RUNNING) this.pause()
      this.events.emit('contextlost', event)
    }
    this.onContextRestored = () => {
      this.events.emit('contextrestored')
      if (this.wasRunningBeforeContextLoss) this.resume()
      this.wasRunningBeforeContextLoss = false
    }
  }

  async initialize() {
    if (this.state === STATES.DISPOSED) {
      this.state = STATES.CREATED
      this.events = new EventBus()
      this.clock = new Clock()
      this.performance = new PerformanceMonitor()
      this.frame = 0
      this.initializedSystems = []
    }
    if (this.state !== STATES.CREATED) throw new Error(`Cannot initialize engine from ${this.state}`)
    this.state = STATES.INITIALIZING
    try {
      const canvas = this.options.canvas ?? document.querySelector('canvas')
      if (!(canvas instanceof HTMLCanvasElement)) throw new TypeError('VoxelEngine requires a canvas element')
      this.config = resolveEngineConfig({ ...this.options, canvas })
      this.generator = this.options.generator ?? { id: 'empty', version: '1', createBlockReader: createEmptyBlockReader, options: {} }
      if (typeof this.generator.createBlockReader !== 'function') throw new TypeError('generator.createBlockReader must be a function')
      if (this.options.generator && typeof this.generator.createWorker !== 'function') {
        throw new TypeError('Application generators must provide createWorker() so generation and meshing run off the main thread')
      }
      try { structuredClone(this.generator.options ?? {}) }
      catch { throw new TypeError('generator.options must be serializable so workers receive the same world configuration') }
      this.capabilities = detectCapabilities(canvas)
      this.renderer = new Renderer(canvas, this.config)
      await this.renderer.initialize()
      this.storage = new StorageManager(this.config.storage)
      const storageReady = await this.storage.initialize()
      if (!storageReady && this.config.storage.enabled) this.events.emit('warning', 'Persistent storage is unavailable in this browser context.')
      const stored = await this.storage.load()
      let saved = null
      if (stored) {
        if (Number.isSafeInteger(stored.seed) && Array.isArray(stored.edits)) saved = { ...stored, seed: stored.seed >>> 0 }
        else this.events.emit('warning', 'The stored world record is invalid and was ignored.')
      }
      if (saved?.generatorId && (saved.generatorId !== (this.generator.id ?? 'application-generator') || saved.generatorVersion !== String(this.generator.version ?? '1'))) {
        this.events.emit('warning', `This save uses generator ${saved.generatorId} v${saved.generatorVersion}; current generator is ${this.generator.id ?? 'application-generator'} v${this.generator.version ?? '1'}.`)
      }
      this.world = new World({
        config: saved ? { ...this.config, seed: saved.seed } : this.config,
        renderer: this.renderer,
        capabilities: this.capabilities,
        storage: this.storage,
        events: this.events,
        generator: this.generator,
      })
      if (saved?.edits) this.world.loadEdits(saved.edits)
      canvas.addEventListener('webglcontextlost', this.onContextLost)
      canvas.addEventListener('webglcontextrestored', this.onContextRestored)
      await this.plugins.initialize()
      for (const system of this.systems.values()) {
        this.initializedSystems.push(system)
        await system.initialize?.(this)
      }
      this.state = STATES.READY
      this.events.emit('ready', { engine: this, capabilities: this.capabilities })
      return this
    } catch (error) {
      this.state = STATES.FAILED
      this.events.emit('error', error)
      for (const system of [...this.initializedSystems].reverse()) await system.dispose?.(this)
      this.initializedSystems.length = 0
      await this.plugins.dispose()
      await this.cleanup()
      throw error
    }
  }

  addSystem(name, system) {
    if (this.state !== STATES.CREATED) throw new Error('Systems must be registered before initialization')
    if (this.systems.has(name)) throw new Error(`System already registered: ${name}`)
    this.systems.set(name, system)
    return this
  }

  registerPlugin(plugin) {
    if (this.state !== STATES.CREATED) throw new Error('Plugins must be registered before initialization')
    this.plugins.register(plugin)
    return this
  }

  start() {
    if (this.state !== STATES.READY && this.state !== STATES.PAUSED) throw new Error(`Cannot start engine from ${this.state}`)
    this.state = STATES.RUNNING
    this.clock.reset()
    this.lastRenderTime = 0
    this.raf = requestAnimationFrame((now) => this.tick(now))
    this.events.emit('start')
  }

  tick(now) {
    if (this.state !== STATES.RUNNING) return
    const frameInterval = 1000 / this.config.renderer.targetFPS
    if (this.lastRenderTime && now - this.lastRenderTime < frameInterval - 0.5) {
      this.raf = requestAnimationFrame((time) => this.tick(time))
      return
    }
    this.lastRenderTime = now
    const frameStart = performance.now()
    let gpuMs
    let end
    try {
      this.clock.tick(now, (dt) => {
        for (const system of this.systems.values()) system.update?.(dt, this)
        this.plugins.update(dt)
      })
      this.world.update(this.renderer.camera.position)
      gpuMs = this.renderer.render()
      this.world.afterRender()
      end = performance.now()
      const frameIntervalMs = this.performance.sample(now, end - frameStart)
      this.performance.sampleGpu(gpuMs)
      this.renderer.adaptiveResolution.sample(gpuMs, end - frameStart, frameIntervalMs)
      this.benchmarks.record(now, end - frameStart, gpuMs)
      this.frame++
    } catch (error) {
      this.state = STATES.FAILED
      this.events.emit('error', error)
      return
    }
    this.raf = requestAnimationFrame((time) => this.tick(time))
  }

  pause() {
    if (this.state !== STATES.RUNNING) return
    cancelAnimationFrame(this.raf)
    this.state = STATES.PAUSED
    this.events.emit('pause')
  }

  resume() { if (this.state === STATES.PAUSED) this.start() }

  get diagnostics() {
    return {
      getStats: () => ({
        ...this.getPerformanceStats(),
        frame: this.frame,
        gpuTimer: this.renderer?.gpuTimer.getStats() ?? null,
        adaptiveResolution: this.renderer?.adaptiveResolution.getStats() ?? null,
        renderWidth: this.renderer?.renderer.domElement.width ?? 0,
        renderHeight: this.renderer?.renderer.domElement.height ?? 0,
        ...this.world?.getStats(),
        drawCalls: this.renderer?.renderer.info.render.calls ?? 0,
        renderTriangles: this.renderer?.renderer.info.render.triangles ?? 0,
        gpuGeometries: this.renderer?.renderer.info.memory?.geometries ?? null,
        gpuTextures: this.renderer?.renderer.info.memory?.textures ?? null,
        capabilities: this.capabilities,
      }),
      benchmarks: this.benchmarks,
    }
  }

  getPerformanceStats() { return this.performance.getStats() }

  setAtmosphereEnabled(enabled) {
    if (!this.renderer) return false
    return this.renderer.setEnvironmentEnabled(enabled)
  }

  setCloudsEnabled(enabled) {
    if (!this.renderer) return false
    return this.renderer.setCloudsEnabled(enabled)
  }

  setShadowsEnabled(enabled) {
    return this.renderer?.setShadowsEnabled(enabled) ?? false
  }

  setAtmosphereQualityProfile(name) {
    return this.renderer?.setQualityProfile(name) ?? false
  }

  setAtmosphereWeatherPreset(name) {
    return this.renderer?.setWeatherPreset(name) ?? false
  }

  setAtmosphereDebugMode(mode) {
    return this.renderer?.setAtmosphereDebugMode(mode) ?? false
  }

  setWaterQuality(level) {
    return this.renderer?.setWaterQuality(level) ?? false
  }

  setWaterDebugMode(mode) {
    return this.renderer?.setWaterDebugMode(mode) ?? false
  }

  setAtmosphereParameters(values) {
    return this.renderer?.setAtmosphereParameters(values) ?? false
  }

  getAtmosphereParameters() {
    return this.renderer?.getAtmosphereParameters() ?? null
  }

  setAtmosphereExposure(value) {
    return this.renderer?.setAtmosphereExposure(value) ?? false
  }

  setAtmosphereTimeFrozen(value) {
    return this.renderer?.setAtmosphereTimeFrozen(value) ?? false
  }

  setAtmosphereDayFraction(value) {
    return this.renderer?.setAtmosphereDayFraction(value) ?? false
  }

  async cleanup() {
    if (this.world) await this.world.dispose()
    this.world = null
    await this.storage?.dispose()
    this.storage = null
    this.renderer?.canvas.removeEventListener('webglcontextlost', this.onContextLost)
    this.renderer?.canvas.removeEventListener('webglcontextrestored', this.onContextRestored)
    this.renderer?.dispose()
    this.renderer = null
  }

  async dispose() {
    if (this.state === STATES.DISPOSED || this.state === STATES.DISPOSING) return
    this.state = STATES.DISPOSING
    cancelAnimationFrame(this.raf)
    for (const system of [...this.initializedSystems].reverse()) await system.dispose?.(this)
    this.initializedSystems.length = 0
    await this.plugins.dispose()
    await this.cleanup()
    this.events.emit('dispose')
    this.events.clear()
    this.state = STATES.DISPOSED
  }

  static get states() { return STATES }
}
