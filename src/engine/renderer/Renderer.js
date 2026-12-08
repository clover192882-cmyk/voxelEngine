import {
  Color,
  DirectionalLight,
  DepthTexture,
  Fog,
  HemisphereLight,
  LinearFilter,
  NoColorSpace,
  PCFShadowMap,
  PerspectiveCamera,
  UnsignedIntType,
  Scene,
  ShaderMaterial,
  WebGLRenderTarget,
} from './webgl/Resources.js'
import { Vector2 } from './webgl/Math.js'
import { WebGLRenderer } from './webgl/WebGLRenderer.js'
import vertexShader from '../shaders/voxelVertex.glsl'
import fragmentShader from '../shaders/voxelFragment.glsl'
import { createBlockTextureArray } from './TextureAtlas.js'
import { NmcAtmospherePipeline } from './NmcAtmospherePipeline.js'
import { GPUTimer } from '../diagnostics/GPUTimer.js'
import { AdaptiveResolution } from './AdaptiveResolution.js'

const SKY = new Color('#9bc3c3')

export class Renderer {
  constructor(canvas, config) {
    this.canvas = canvas
    this.config = config
    this.renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' })
    this.renderer.shadowMap.enabled = config.environment.enabled && config.environment.shadows
    this.renderer.shadowMap.type = PCFShadowMap
    this.pixelRatio = Math.max(config.renderer.minPixelRatio, Math.min(window.devicePixelRatio || 1, config.renderer.maxPixelRatio))
    this.renderer.setPixelRatio(this.pixelRatio)
    const farBlocks = config.world.farRadius * config.world.sectionSize
    const fogNear = Math.max(40, Math.round(farBlocks * 0.45))
    const fogFar = Math.max(96, Math.round(farBlocks * 0.98))
    this.scene = new Scene()
    this.scene.background = SKY
    this.scene.fog = new Fog(SKY, fogNear, fogFar)
    this.camera = new PerspectiveCamera(70, 1, 0.1, Math.max(256, Math.round(farBlocks * 1.25)))
    this.camera.rotation.order = 'YXZ'

    const sun = new DirectionalLight(0xfff2d8, 2.15)
    sun.position.set(-0.4, 0.85, 0.25)
    this.scene.add(sun)
    this.scene.add(new HemisphereLight(0xd5eeed, 0x6e765d, 1.25))
    this.sun = sun

    this.blockTextureArray = null
    this.sharedUniforms = {
      atlas: { value: null },
      // Texture LOD starts at four blocks and finishes fading at twelve.
      // Geometry LOD is selected separately per streamed section.
      uTextureLodRange: { value: new Vector2(4, 8) },
      lodDebug: { value: 0 },
      sunDirection: { value: sun.position.clone().normalize() },
      fogColor: { value: SKY },
      fogNear: { value: fogNear },
      fogFar: { value: fogFar },
      environmentEnabled: { value: config.environment.enabled ? 1 : 0 },
      environmentTime: { value: 0 },
      ambientIntensity: { value: 0.56 },
      directIntensity: { value: 0.44 },
      sceneColorTex: { value: null },
      sceneDepthTex: { value: null },
      inverseProjection: { value: this.camera.projectionMatrixInverse },
      screenSize: { value: new Vector2(1, 1) },
    }
    this.material = new ShaderMaterial({
      uniforms: this.sharedUniforms,
      vertexShader,
      fragmentShader,
    })
    this.transparentMaterial = new ShaderMaterial({
      uniforms: this.sharedUniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
    })
    this.environment = {
      enabled: config.environment.enabled,
      clouds: config.environment.clouds,
      shadows: config.environment.shadows,
      dayLengthSeconds: config.environment.dayLengthSeconds,
      cloudResolutionScale: config.environment.cloudResolutionScale,
      cloudTemporalBlend: config.environment.cloudTemporalBlend,
      qualityProfile: config.environment.qualityProfile,
      weatherPreset: config.environment.weatherPreset,
      waterQuality: config.environment.waterQuality,
      elapsed: 0,
      lastRenderTime: null,
    }
    this.sceneColorTarget = null
    this.atmospherePipeline = null
    this.adaptivePerformanceTier = 2
    this.sceneColorCaptureEnabled = false
    this.gpuTimer = new GPUTimer(this.renderer.getContext())
    this.adaptiveResolution = new AdaptiveResolution(this, {
      enabled: config.renderer.adaptiveResolution,
      minPixelRatio: config.renderer.minPixelRatio,
      maxPixelRatio: Math.max(config.renderer.minPixelRatio, Math.min(window.devicePixelRatio || 1, config.renderer.maxPixelRatio)),
      targetFPS: config.renderer.targetFPS,
      targetGpuMs: config.renderer.targetGpuMs,
    })
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(canvas.parentElement)
    this.resize()
  }

  async initialize() {
    this.blockTextureArray = await createBlockTextureArray(this.renderer.capabilities.getMaxAnisotropy())
    this.sharedUniforms.atlas.value = this.blockTextureArray
    if (this.environment.enabled) this.ensureAtmospherePipeline()
    this.applyEnvironmentMaterials()
    return this
  }

  ensureAtmospherePipeline() {
    if (this.atmospherePipeline || !this.blockTextureArray) return this.atmospherePipeline
    this.atmospherePipeline = new NmcAtmospherePipeline(this.renderer, this.scene, this.camera, {
      ...this.config.environment,
      ...this.environment,
      sun: this.sun,
      textureLodRange: this.sharedUniforms.uTextureLodRange,
    }).initialize(this.blockTextureArray)
    const size = this.renderer.getSize(new Vector2())
    this.atmospherePipeline.resize(size.x, size.y)
    this.atmospherePipeline.setEnabled(this.environment.enabled)
    return this.atmospherePipeline
  }

  resize() {
    const width = Math.max(1, this.canvas.clientWidth || window.innerWidth)
    const height = Math.max(1, this.canvas.clientHeight || window.innerHeight)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.renderer.setPixelRatio(this.pixelRatio)
    this.renderer.setSize(width, height, false)
    if (this.environment?.enabled) {
      this.rebuildSceneColorTarget()
      const size = this.renderer.getSize(new Vector2())
      this.atmospherePipeline?.resize(size.x, size.y)
    }
  }

  setPixelRatio(ratio) {
    this.pixelRatio = Math.max(this.config.renderer.minPixelRatio, Math.min(ratio, this.config.renderer.maxPixelRatio))
    this.renderer.setPixelRatio(this.pixelRatio)
    this.resize()
  }

  setLODColorDebug(enabled) {
    this.sharedUniforms.lodDebug.value = enabled ? 1 : 0
    return Boolean(enabled)
  }

  setWireframe(enabled) {
    const wireframe = Boolean(enabled)
    this.material.wireframe = wireframe
    this.transparentMaterial.wireframe = wireframe
    return wireframe
  }

  setEnvironmentEnabled(enabled) {
    this.environment.enabled = Boolean(enabled)
    this.sharedUniforms.environmentEnabled.value = this.environment.enabled ? 1 : 0
    if (this.environment.enabled) this.ensureAtmospherePipeline()
    this.renderer.shadowMap.enabled = this.environment.enabled && this.environment.shadows
    this.atmospherePipeline?.setEnabled(this.environment.enabled)
    if (this.environment.enabled) {
      this.rebuildSceneColorTarget()
      const size = this.renderer.getSize(new Vector2())
      this.atmospherePipeline?.resize(size.x, size.y)
    } else {
      this.disposeSceneColorTarget()
    }
    this.applyEnvironmentMaterials()
    return this.environment.enabled
  }

  rebuildSceneColorTarget() {
    const size = this.renderer.getDrawingBufferSize(new Vector2())
    this.disposeSceneColorTarget()
    this.sceneColorTarget = new WebGLRenderTarget(size.x, size.y, {
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    })
    this.sceneColorTarget.depthTexture = new DepthTexture(size.x, size.y)
    this.sceneColorTarget.depthTexture.type = UnsignedIntType
    this.sceneColorTarget.texture.colorSpace = NoColorSpace
    this.sceneColorTarget.texture.generateMipmaps = false
    this.sharedUniforms.sceneColorTex.value = this.sceneColorTarget.texture
    this.sharedUniforms.sceneDepthTex.value = this.sceneColorTarget.depthTexture
    this.sharedUniforms.screenSize.value.set(size.x, size.y)
    this.atmospherePipeline?.setSceneTarget(this.sceneColorTarget)
  }

  disposeSceneColorTarget() {
    this.sceneColorTarget?.depthTexture?.dispose()
    this.sceneColorTarget?.dispose()
    this.sceneColorTarget = null
    this.sharedUniforms.sceneColorTex.value = null
    this.sharedUniforms.sceneDepthTex.value = null
  }

  applyEnvironmentMaterials() {
    if (!this.atmospherePipeline) return
    this.scene.traverse((object) => {
      if (!object.isBatchedMesh) return
      const opaque = object.renderOrder === 0
      const water = object.renderOrder === 1
      if (opaque) object.material = this.environment.enabled ? this.atmospherePipeline.terrainMaterial : this.material
      else if (water) object.material = this.environment.enabled ? this.atmospherePipeline.waterMaterial : this.transparentMaterial
      object.castShadow = this.environment.enabled && this.environment.shadows && opaque
      object.receiveShadow = this.environment.enabled && this.environment.shadows && opaque
    })
  }

  setCloudsEnabled(enabled) {
    this.environment.clouds = Boolean(enabled)
    this.atmospherePipeline?.setCloudsEnabled(this.environment.clouds)
    return this.environment.clouds
  }

  setShadowsEnabled(enabled) {
    this.environment.shadows = Boolean(enabled)
    this.atmospherePipeline?.setShadowsEnabled(this.environment.shadows)
    this.applyEnvironmentMaterials()
    return this.environment.shadows
  }

  setQualityProfile(name) {
    this.atmospherePipeline?.setQualityProfile(name)
    this.environment.qualityProfile = name
    return name
  }

  setWeatherPreset(name) {
    this.atmospherePipeline?.setWeatherPreset(name)
    this.environment.weatherPreset = name
    return name
  }

  setWaterQuality(level) {
    this.environment.waterQuality = level
    return this.atmospherePipeline?.setWaterQuality(level) ?? level
  }

  setAdaptivePerformanceTier(tier) {
    this.adaptivePerformanceTier = Math.max(0, Math.min(2, Number(tier) | 0))
    return this.atmospherePipeline?.setAdaptiveQualityTier(this.adaptivePerformanceTier) ?? this.adaptivePerformanceTier
  }

  setAtmosphereDebugMode(mode) {
    return this.atmospherePipeline?.setAtmosphereDebugMode(mode) ?? false
  }

  setWaterDebugMode(mode) {
    return this.atmospherePipeline?.setWaterDebugMode(mode) ?? false
  }

  setAtmosphereParameters(values) {
    return this.atmospherePipeline?.setAtmosphereParameters(values) ?? false
  }

  getAtmosphereParameters() {
    return this.atmospherePipeline?.getAtmosphereParameters() ?? null
  }

  setAtmosphereExposure(value) {
    return this.atmospherePipeline?.setExposure(value) ?? false
  }

  setAtmosphereTimeFrozen(value) {
    return this.atmospherePipeline?.setFrozen(value) ?? false
  }

  setAtmosphereDayFraction(value) {
    return this.atmospherePipeline?.setDayFraction(value) ?? false
  }

  setSceneColorCaptureEnabled(enabled) {
    this.sceneColorCaptureEnabled = Boolean(enabled)
  }

  updateEnvironment() {
    const now = performance.now() * 0.001
    const delta = this.environment.lastRenderTime === null ? 0 : Math.min(now - this.environment.lastRenderTime, 0.1)
    this.environment.lastRenderTime = now
    if (!this.environment.enabled) return delta
    this.environment.elapsed += delta
    const phase = this.environment.elapsed * Math.PI * 2 / this.environment.dayLengthSeconds + Math.PI * 0.1
    const sunDirection = this.sharedUniforms.sunDirection.value
    sunDirection.set(Math.cos(phase) * 0.72, Math.sin(phase), Math.sin(phase) * 0.69).normalize()
    if (!this.atmospherePipeline) this.sun.position.copy(sunDirection)
    const daylight = Math.max(0, Math.min(1, (sunDirection.y + 0.12) / 0.4))
    const sunset = (1 - Math.max(0, Math.min(1, (Math.abs(sunDirection.y) - 0.04) / 0.28))) * daylight
    this.sharedUniforms.environmentTime.value = this.environment.elapsed
    this.sharedUniforms.ambientIntensity.value = 0.08 + daylight * 0.48
    this.sharedUniforms.directIntensity.value = daylight * 0.52
    this.sun.intensity = 0.15 + daylight * 2.0
    this.sharedUniforms.fogColor.value.setRGB(
      0.015 + daylight * (0.48 - sunset * 0.12) + sunset * 0.32,
      0.02 + daylight * (0.62 - sunset * 0.34) + sunset * 0.12,
      0.045 + daylight * (0.68 - sunset * 0.50) + sunset * 0.045,
    )
    this.scene.background.copy(this.sharedUniforms.fogColor.value)
    return delta
  }

  render() {
    const delta = this.updateEnvironment()
    if (this.environment.enabled) {
      this.camera.updateMatrixWorld()
      this.sharedUniforms.inverseProjection.value.copy(this.camera.projectionMatrixInverse)
    }
    const gpuMs = this.gpuTimer.poll()
    this.gpuTimer.begin()
    if (this.environment.enabled) {
      this.atmospherePipeline?.render(delta, this.sceneColorCaptureEnabled)
      if (this.atmospherePipeline) this.sharedUniforms.sunDirection.value.copy(this.atmospherePipeline.sunDirection)
    }
    if (this.environment.enabled && this.atmospherePipeline) this.atmospherePipeline.renderMainScene()
    else this.renderer.render(this.scene, this.camera)
    this.gpuTimer.end()
    return gpuMs
  }

  dispose() {
    this.resizeObserver.disconnect()
    if (this.atmospherePipeline) this.atmospherePipeline.dispose()
    else this.blockTextureArray?.dispose()
    this.scene.clear()
    this.material.dispose()
    this.transparentMaterial.dispose()
    this.disposeSceneColorTarget()
    this.gpuTimer.dispose()
    this.renderer.dispose()
  }
}
