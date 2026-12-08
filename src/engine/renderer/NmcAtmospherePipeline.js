import {
  Color,
  DataArrayTexture,
  DepthTexture,
  BackSide,
  DirectionalLight,
  DoubleSide,
  FrontSide,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  Mesh,
  NearestFilter,
  NoColorSpace,
  PlaneGeometry,
  RepeatWrapping,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  UnsignedByteType,
  UnsignedIntType,
  UniformsLib,
  UniformsUtils,
  WebGLRenderTarget,
} from './webgl/Resources.js'
import { Matrix4, Vector2, Vector3 } from './webgl/Math.js'
import atmosphereConfig from '../shaders/nmc/atmosphere.json'
import waterConfig from '../shaders/nmc/water.json'
import atmosphereTransmittanceFragment from '../shaders/nmc/atmosphere_transmittance_fragment.glsl'
import atmosphereMultiscatteringFragment from '../shaders/nmc/atmosphere_multiscattering_fragment.glsl'
import atmosphereIrradianceFragment from '../shaders/nmc/atmosphere_irradiance_fragment.glsl'
import cloudVertexShader from '../shaders/nmc/cloud_vertex.glsl'
import cloudFragmentShader from '../shaders/nmc/cloud_fragment.glsl'
import skyVertexShader from '../shaders/nmc/sky_vertex.glsl'
import skyFragmentShader from '../shaders/nmc/sky_fragment.glsl'
import skyReflectionVertex from '../shaders/nmc/sky_reflection_vertex.glsl'
import skyReflectionFragment from '../shaders/nmc/sky_reflection_fragment.glsl'
import temporalFragmentShader from '../shaders/nmc/temporal_fragment.glsl'
import terrainVertexShader from '../shaders/nmc/terrain_vertex.glsl'
import terrainFragmentShader from '../shaders/nmc/terrain_fragment.glsl'
import waterVertexShader from '../shaders/nmc/water_vertex.glsl'
import waterFragmentShader from '../shaders/nmc/water_fragment.glsl'
import sceneCompositeVertex from '../shaders/nmc/scene_composite_vertex.glsl'
import sceneCompositeFragment from '../shaders/nmc/scene_composite_fragment.glsl'
import {
  createDetailNoiseTexture,
  createShapeNoiseTexture,
  createWeatherTexture,
} from './nmcNoise.js'
import { setSunDirection } from './nmcSolarPosition.js'

const WATER_QUALITY = { low: 0, medium: 1, high: 2 }

function atmosphereTarget(width, height, filter = LinearFilter, type = HalfFloatType) {
  const target = new WebGLRenderTarget(width, height, {
    type,
    format: RGBAFormat,
    minFilter: filter,
    magFilter: filter,
    depthBuffer: false,
    stencilBuffer: false,
  })
  target.texture.colorSpace = LinearSRGBColorSpace
  target.texture.generateMipmaps = false
  return target
}

function mergeAtmosphereSettings(options) {
  const source = atmosphereConfig
  const atmosphere = { ...source.atmosphere, ...options.atmosphere }
  atmosphere.shadows = { ...source.atmosphere.shadows, ...options.shadowSettings }
  atmosphere.lutResolution = { ...source.atmosphere.lutResolution, ...options.lutResolution }
  const clouds = {
    ...source.clouds,
    ...options.cloudSettings,
    enabled: options.clouds,
    temporalBlend: options.cloudTemporalBlend ?? source.clouds.temporalBlend,
  }
  const water = { ...waterConfig, ...options.water }
  return { source, atmosphere, clouds, water }
}

/** The shader pipeline from clover192882-cmyk/nmc, adapted to the engine's batches and frame loop. */
export class NmcAtmospherePipeline {
  constructor(renderer, scene, camera, options) {
    this.renderer = renderer
    this.scene = scene
    this.camera = camera
    this.options = options
    const merged = mergeAtmosphereSettings(options)
    this.config = merged.source
    this.atmosphere = merged.atmosphere
    this.clouds = merged.clouds
    this.water = merged.water
    this.shadowConfig = this.atmosphere.shadows
    this.quality = this.config.qualityPresets[options.qualityProfile ?? this.config.defaults.qualityProfile]
    this.weather = { ...(this.config.weatherPresets[options.weatherPreset ?? this.config.defaults.weatherPreset] ?? this.config.weatherPresets.Broken) }
    this.targetWeather = { ...this.weather }
    this.weatherTransitionRate = this.atmosphere.weatherTransitionRate
    this.freezeTimeOfDay = Boolean(options.freezeTimeOfDay ?? this.config.defaults.freezeTimeOfDay)
    this.enabled = Boolean(options.enabled)
    this.cloudsEnabled = Boolean(options.clouds)
    this.shadowsEnabled = options.shadows !== false
    this.cloudResolutionScale = options.cloudResolutionScale ?? 0.25
    this.cloudSteps = options.cloudSteps ?? 4
    this.temporalBlend = this.clouds.temporalBlend
    const requestedWaterQuality = typeof options.waterQuality === 'string'
      ? WATER_QUALITY[options.waterQuality.toLowerCase()]
      : Number(options.waterQuality ?? WATER_QUALITY.high)
    this.requestedWaterQuality = Number.isFinite(requestedWaterQuality) ? requestedWaterQuality : WATER_QUALITY.high
    this.adaptiveQualityTier = WATER_QUALITY.high
    this.time = 0
    this.dayFraction = this.config.defaults.dayFraction
    this.lastSkyUpdate = -Infinity
    this.hasSkyReflection = false
    this.historyIndex = 0
    this.historyValid = false
    this.frameIndex = 0
    this.previousViewProjection = new Matrix4()
    this.currentViewProjection = new Matrix4()
    this.sunDirection = new Vector3(0.35, 0.28, -0.9).normalize()
    this.shadowFollowPosition = new Vector3()
    this.shadowTargetPosition = new Vector3()
    this.shadowSunDirection = new Vector3()
    this.shadowInitialized = false
    this.sceneTarget = null
    this.sceneCaptured = false
    this.cloudTargets = []
    this.disposed = false
  }

  initialize(blockTextureArray) {
    const { renderer, camera, options } = this
    const gl = renderer.getContext()
    const floatTargets = renderer.extensions.has('EXT_color_buffer_float')
    const targetType = floatTargets ? HalfFloatType : UnsignedByteType
    const clouds = this.config.clouds
    this.shapeNoiseTexture = createShapeNoiseTexture(clouds.noiseResolution.shape)
    this.detailNoiseTexture = createDetailNoiseTexture(clouds.noiseResolution.detail)
    this.weatherTexture = createWeatherTexture(clouds.noiseResolution.weather)
    this.blockTextureArray = blockTextureArray

    const targetUniform = { value: null }
    this.uniforms = {
      uSceneColorTex: targetUniform,
      uSceneDepthTex: { value: null },
      uTransmittanceLut: { value: null },
      uMultiScatteringLut: { value: null },
      uSkyIrradianceTex: { value: null },
      uViewToClip: { value: camera.projectionMatrix },
      uInvProjection: { value: camera.projectionMatrixInverse.clone() },
      uCameraWorldMatrix: { value: camera.matrixWorld.clone() },
      uCameraPosition: { value: camera.position.clone() },
      uCameraForward: { value: new Vector3(0, 0, -1) },
      uSunDirection: { value: this.sunDirection },
      uSolarIrradiance: { value: new Vector3(...this.atmosphere.solarIrradiance) },
      uGroundAlbedo: { value: new Vector3(...this.atmosphere.groundAlbedo) },
      uBetaRayleigh: { value: new Vector3(...this.atmosphere.betaRayleigh) },
      uBetaMieScattering: { value: new Vector3(...this.atmosphere.betaMieScattering) },
      uBetaMieExtinction: { value: new Vector3(...this.atmosphere.betaMieExtinction) },
      uBetaOzoneAbsorption: { value: new Vector3(...this.atmosphere.betaOzoneAbsorption) },
      uSunAngularRadius: { value: Math.PI / 180 * this.atmosphere.sunAngularDiameterDegrees / 2 },
      uMoonAngularRadius: { value: Math.PI / 180 * this.atmosphere.moonAngularDiameterDegrees / 2 },
      uSunIntensity: { value: this.atmosphere.sunIntensity },
      uEnvironmentPass: { value: 0 },
      uWorldToMeters: { value: this.atmosphere.worldToMeters },
      uGroundBounceStrength: { value: this.atmosphere.groundBounceStrength },
      uPlanetRadius: { value: this.atmosphere.planetRadius },
      uAtmosphereHeight: { value: this.atmosphere.atmosphereHeight },
      uRayleighScaleHeight: { value: this.atmosphere.rayleighScaleHeight },
      uMieScaleHeight: { value: this.atmosphere.mieScaleHeight },
      uOzoneCenterHeight: { value: this.atmosphere.ozoneCenterHeight },
      uOzoneHalfWidth: { value: this.atmosphere.ozoneHalfWidth },
      uRayleighDensity: { value: this.atmosphere.rayleighDensity },
      uMieDensity: { value: this.atmosphere.mieDensity },
      uMieAnisotropy: { value: this.atmosphere.mieAnisotropy },
      uOzoneDensity: { value: this.atmosphere.ozoneDensity },
      uFogDensity: { value: this.atmosphere.localFogDensity },
      uFogBaseHeight: { value: this.atmosphere.fogBaseHeight },
      uFogHeightFalloff: { value: this.atmosphere.fogHeightFalloff },
      uExposure: { value: this.atmosphere.exposure },
      uMoonIntensity: { value: this.atmosphere.moonIntensity },
      uShapeNoiseTex: { value: this.shapeNoiseTexture },
      uDetailNoiseTex: { value: this.detailNoiseTexture },
      uWeatherTex: { value: this.weatherTexture },
      uTime: { value: 0 },
      uFrameIndex: { value: 0 },
      uCloudsEnabled: { value: this.cloudsEnabled ? 1 : 0 },
      uCloudMinAltitude: { value: this.clouds.minAltitude },
      uCloudThickness: { value: this.clouds.thickness },
      uCloudCoverage: { value: this.weather.coverage },
      uCloudDensity: { value: this.weather.density },
      uCloudScale: { value: this.clouds.scale },
      uCloudShadowStrength: { value: this.clouds.shadowStrength },
      uCloudErosion: { value: this.weather.erosion },
      uWindDirection: { value: new Vector2(Math.cos(this.clouds.windAngle), Math.sin(this.clouds.windAngle)) },
      uWindSpeed: { value: this.clouds.windSpeed },
      uTurbulence: { value: this.weather.turbulence },
      uCameraNear: { value: camera.near },
      uCameraFar: { value: camera.far },
      uHasSceneDepth: { value: 0 },
      uReprojectionDist: { value: this.clouds.reprojectionDistance },
      uTemporalBlend: { value: this.temporalBlend },
      uAlphaCutoff: { value: 0.5 },
      uPrimarySteps: { value: this.quality.primarySteps },
      uCloudSteps: { value: this.cloudSteps },
      uLightSteps: { value: this.quality.lightSteps },
      uAerialSteps: { value: this.quality.aerialSteps },
      uDebugMode: { value: options.debugMode ?? this.config.defaults.debugMode },
      uWaveScale: { value: this.water.waveScale },
      uWaveStrength: { value: this.water.waveStrength },
      uWaveSpeed: { value: this.water.waveSpeed },
      uRippleStrength: { value: this.water.rippleStrength },
      uWaterRoughness: { value: this.water.roughness },
      uRefractionStrength: { value: this.water.refractionStrength },
      uCausticStrength: { value: this.water.causticStrength },
      uCausticScale: { value: this.water.causticScale },
      uFresnelF0: { value: this.water.fresnelF0 },
      uAbsorption: { value: new Vector3(...this.water.absorption) },
      uScatterColor: { value: new Vector3(...this.water.scatterColor) },
      uWaterQuality: { value: WATER_QUALITY[options.waterQuality ?? this.water.quality] ?? 2 },
      uWaterDebugMode: { value: options.waterDebugMode ?? this.water.debugMode },
    }
    this.createAtmosphereTargets(targetType)
    this.createMaterials()
    this.createShadowLight()
    this.setSceneTarget(this.sceneTarget)
    this.renderAtmosphereLuts()
    if (!floatTargets) console.warn('Atmosphere HDR render targets are unavailable; reference shader output will use 8-bit targets.')
    if (!gl) throw new Error('The atmosphere shader pipeline requires WebGL2.')
    return this
  }

  createAtmosphereTargets(targetType) {
    const { atmosphere, renderer } = this
    this.targetType = targetType
    this.transmittanceTarget = atmosphereTarget(...atmosphere.lutResolution.transmittance, LinearFilter, targetType)
    this.multiscatteringTarget = atmosphereTarget(...atmosphere.lutResolution.multipleScattering, LinearFilter, targetType)
    this.skyIrradianceTarget = atmosphereTarget(...atmosphere.lutResolution.skyIrradiance, NearestFilter, targetType)
    this.skyIrradianceTarget.texture.colorSpace = NoColorSpace
    this.skyReflectionTargets = [
      atmosphereTarget(...atmosphere.lutResolution.skyReflection, LinearFilter, targetType),
      atmosphereTarget(...atmosphere.lutResolution.skyReflection, LinearFilter, targetType),
    ]
    for (const target of this.skyReflectionTargets) target.texture.wrapS = RepeatWrapping
    this.currentSkyIndex = 0
    this.previousSkyIndex = 1
    this.uniforms.uSkyReflectionTex = { value: this.skyReflectionTargets[0].texture }
    this.uniforms.uPreviousSkyReflectionTex = { value: this.skyReflectionTargets[1].texture }
    this.uniforms.uSkyReflectionBlend = { value: 1 }
    this.renderer = renderer
  }

  createMaterials() {
    const uniforms = this.uniforms
    const noDepth = { depthTest: false, depthWrite: false, toneMapped: false }
    this.fullscreenGeometry = new PlaneGeometry(2, 2)
    const makePass = (fragmentShader, passUniforms = uniforms, vertexShader = skyReflectionVertex) => new ShaderMaterial({
      uniforms: passUniforms,
      vertexShader,
      fragmentShader,
      ...noDepth,
    })

    const atmosphereModelUniforms = {
      uPlanetRadius: uniforms.uPlanetRadius,
      uAtmosphereHeight: uniforms.uAtmosphereHeight,
      uRayleighScaleHeight: uniforms.uRayleighScaleHeight,
      uMieScaleHeight: uniforms.uMieScaleHeight,
      uOzoneCenterHeight: uniforms.uOzoneCenterHeight,
      uOzoneHalfWidth: uniforms.uOzoneHalfWidth,
      uBetaRayleigh: uniforms.uBetaRayleigh,
      uBetaMieScattering: uniforms.uBetaMieScattering,
      uBetaMieExtinction: uniforms.uBetaMieExtinction,
      uBetaOzoneAbsorption: uniforms.uBetaOzoneAbsorption,
      uRayleighDensity: uniforms.uRayleighDensity,
      uMieDensity: uniforms.uMieDensity,
      uMieAnisotropy: uniforms.uMieAnisotropy,
      uOzoneDensity: uniforms.uOzoneDensity,
    }
    this.transmittanceMaterial = makePass(atmosphereTransmittanceFragment, atmosphereModelUniforms)
    this.multiscatteringMaterial = makePass(atmosphereMultiscatteringFragment, {
      ...atmosphereModelUniforms,
      uTransmittanceLut: { value: this.transmittanceTarget.texture },
      uSolarIrradiance: uniforms.uSolarIrradiance,
      uSunIntensity: uniforms.uSunIntensity,
      uGroundAlbedo: uniforms.uGroundAlbedo,
    })
    this.skyReflectionMaterial = makePass(skyReflectionFragment, {
      ...uniforms,
      uFrameIndex: { value: 0 },
      uEnvironmentPass: { value: 1 },
    })
    this.skyIrradianceMaterial = makePass(atmosphereIrradianceFragment, {
      uSkyReflectionTex: { value: this.skyReflectionTargets[0].texture },
    })
    this.transmittanceScene = new Scene()
    this.transmittanceScene.add(this.fullscreenMesh(this.transmittanceMaterial))
    this.multiscatteringScene = new Scene()
    this.multiscatteringScene.add(this.fullscreenMesh(this.multiscatteringMaterial))
    this.skyReflectionScene = new Scene()
    this.skyReflectionScene.add(this.fullscreenMesh(this.skyReflectionMaterial))
    this.skyIrradianceScene = new Scene()
    this.skyIrradianceScene.add(this.fullscreenMesh(this.skyIrradianceMaterial))

    const initialCloud = atmosphereTarget(1, 1, LinearFilter, this.targetType)
    this.cloudRawTarget = atmosphereTarget(1, 1, LinearFilter, this.targetType)
    this.cloudTargets = [initialCloud, atmosphereTarget(1, 1, LinearFilter, this.targetType)]
    this.cloudScene = new Scene()
    this.cloudMaterial = makePass(cloudFragmentShader, {
      ...uniforms,
      uHasSceneDepth: uniforms.uHasSceneDepth,
      uCameraNear: uniforms.uCameraNear,
      uCameraFar: uniforms.uCameraFar,
    }, cloudVertexShader)
    this.cloudScene.add(this.fullscreenMesh(this.cloudMaterial))

    this.temporalScene = new Scene()
    this.temporalMaterial = makePass(temporalFragmentShader, {
      uInvProjection: uniforms.uInvProjection,
      uCameraWorldMatrix: uniforms.uCameraWorldMatrix,
      uCameraPosition: uniforms.uCameraPosition,
      uCurrentCloudTex: { value: this.cloudRawTarget.texture },
      uHistoryCloudTex: { value: this.cloudTargets[0].texture },
      uPrevViewProjection: { value: this.previousViewProjection },
      uCloudResolution: { value: new Vector2(1, 1) },
      uTemporalBlend: { value: 0 },
      uReprojectionDist: uniforms.uReprojectionDist,
    }, skyVertexShader)
    this.temporalScene.add(this.fullscreenMesh(this.temporalMaterial))

    this.skyMaterial = makePass(skyFragmentShader, {
      ...uniforms,
      uCloudTex: { value: this.cloudTargets[0].texture },
      uRawCloudTex: { value: this.cloudRawTarget.texture },
      uHistoryCloudTex: { value: this.cloudTargets[0].texture },
      uCloudTexSize: { value: new Vector2(1, 1) },
      uPrevViewProjection: { value: this.previousViewProjection },
      uReprojectionDist: uniforms.uReprojectionDist,
    }, skyVertexShader)
    this.skyMesh = this.fullscreenMesh(this.skyMaterial)
    this.skyMesh.renderOrder = -10000
    this.skyMesh.visible = this.enabled
    this.scene.add(this.skyMesh)

    this.sceneCompositeMaterial = new ShaderMaterial({
      uniforms: {
        uSceneColorTex: uniforms.uSceneColorTex,
        uSceneDepthTex: uniforms.uSceneDepthTex,
      },
      vertexShader: sceneCompositeVertex,
      fragmentShader: sceneCompositeFragment,
      transparent: true,
      depthTest: true,
      depthWrite: true,
      toneMapped: false,
    })
    this.sceneCompositeMesh = this.fullscreenMesh(this.sceneCompositeMaterial)
    this.sceneCompositeMesh.name = 'voxel-scene-capture-composite'
    this.sceneCompositeMesh.renderOrder = -9000
    this.sceneCompositeMesh.visible = false
    this.scene.add(this.sceneCompositeMesh)

    this.terrainMaterial = new ShaderMaterial({
      uniforms: {
        ...UniformsUtils.clone(UniformsLib.lights),
        ...uniforms,
        uShadowMap: { value: null },
        uShadowMatrix: { value: new Matrix4() },
        uShadowEnabled: { value: 0 },
        uBlockTextures: { value: this.blockTextureArray },
        uAlphaCutoff: { value: 0.5 },
      },
      vertexShader: terrainVertexShader,
      fragmentShader: terrainFragmentShader,
      side: FrontSide,
      shadowSide: BackSide,
      lights: true,
      toneMapped: false,
      defines: { ATMO_HAS_THREE_SHADOWS: 1 },
    })
    this.waterMaterial = new ShaderMaterial({
      uniforms: {
        ...uniforms,
        uBlockTextures: { value: this.blockTextureArray },
        uAlphaCutoff: { value: 0 },
      },
      vertexShader: waterVertexShader,
      fragmentShader: waterFragmentShader,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    })
  }

  fullscreenMesh(material) {
    const mesh = new Mesh(this.fullscreenGeometry, material)
    mesh.frustumCulled = false
    return mesh
  }

  createShadowLight() {
    const light = this.sunShadowLight = this.options.sun
    const shadow = this.shadowConfig
    light.castShadow = this.shadowsEnabled
    light.shadow.mapSize.set(shadow.mapResolution, shadow.mapResolution)
    light.shadow.camera.left = -shadow.worldExtent
    light.shadow.camera.right = shadow.worldExtent
    light.shadow.camera.top = shadow.worldExtent
    light.shadow.camera.bottom = -shadow.worldExtent
    light.shadow.camera.near = shadow.cameraNear
    light.shadow.camera.far = shadow.worldExtent * shadow.cameraFarMultiplier
    light.shadow.bias = shadow.bias
    light.shadow.normalBias = shadow.normalBias
    light.shadow.radius = shadow.filterRadius
    light.shadow.autoUpdate = false
    light.shadow.needsUpdate = true
    light.shadow.camera.updateProjectionMatrix()
  }

  createSceneTarget(width, height) {
    const depthTexture = new DepthTexture(width, height)
    depthTexture.type = UnsignedIntType
    const target = new WebGLRenderTarget(width, height, {
      depthBuffer: true,
      depthTexture,
      stencilBuffer: false,
    })
    target.texture.colorSpace = NoColorSpace
    target.texture.generateMipmaps = false
    this.setSceneTarget(target)
    return target
  }

  setSceneTarget(target) {
    this.sceneTarget = target
    if (!this.uniforms || !target) return
    this.uniforms.uSceneColorTex.value = target.texture
    this.uniforms.uSceneDepthTex.value = target.depthTexture
  }

  resize(width, height) {
    if (!this.uniforms) return
    const scale = this.cloudResolutionScale
    const cloudWidth = Math.max(1, Math.floor(width * scale))
    const cloudHeight = Math.max(1, Math.floor(height * scale))
    if (this.cloudTargetWidth === cloudWidth && this.cloudTargetHeight === cloudHeight) return
    this.cloudRawTarget.dispose()
    for (const target of this.cloudTargets) target.dispose()
    this.cloudRawTarget = atmosphereTarget(cloudWidth, cloudHeight, LinearFilter, this.targetType)
    this.cloudTargets = [
      atmosphereTarget(cloudWidth, cloudHeight, LinearFilter, this.targetType),
      atmosphereTarget(cloudWidth, cloudHeight, LinearFilter, this.targetType),
    ]
    this.cloudTargetWidth = cloudWidth
    this.cloudTargetHeight = cloudHeight
    this.historyIndex = 0
    this.historyValid = false
    this.temporalMaterial.uniforms.uCurrentCloudTex.value = this.cloudRawTarget.texture
    this.temporalMaterial.uniforms.uHistoryCloudTex.value = this.cloudTargets[0].texture
    this.temporalMaterial.uniforms.uCloudResolution.value.set(cloudWidth, cloudHeight)
    this.skyMaterial.uniforms.uCloudTex.value = this.cloudTargets[0].texture
    this.skyMaterial.uniforms.uRawCloudTex.value = this.cloudRawTarget.texture
    this.skyMaterial.uniforms.uHistoryCloudTex.value = this.cloudTargets[0].texture
    this.skyMaterial.uniforms.uCloudTexSize.value.set(cloudWidth, cloudHeight)
    this.setSceneTarget(this.sceneTarget)
  }

  setSceneTargetSize(width, height) {
    this.sceneTarget?.depthTexture?.dispose()
    this.sceneTarget?.dispose()
    this.createSceneTarget(width, height)
    this.resize(width, height)
  }

  renderAtmosphereLuts() {
    const { renderer, camera } = this
    renderer.setRenderTarget(this.transmittanceTarget)
    renderer.clear()
    renderer.render(this.transmittanceScene, camera)
    renderer.setRenderTarget(this.multiscatteringTarget)
    renderer.clear()
    renderer.render(this.multiscatteringScene, camera)
    renderer.setRenderTarget(null)
    this.uniforms.uTransmittanceLut.value = this.transmittanceTarget.texture
    this.uniforms.uMultiScatteringLut.value = this.multiscatteringTarget.texture
    this.uniforms.uSkyIrradianceTex.value = this.skyIrradianceTarget.texture
  }

  update(dt) {
    const { camera, uniforms, atmosphere, clouds } = this
    if (!uniforms) return
    this.time += Math.min(dt, 0.1)
    if (!this.freezeTimeOfDay) this.dayFraction = (this.dayFraction + dt / (this.options.dayLengthSeconds ?? atmosphere.dayLengthSeconds)) % 1
    const weatherBlend = 1 - Math.exp(-Math.max(dt, 0) * this.weatherTransitionRate)
    for (const key of ['coverage', 'density', 'erosion', 'turbulence']) {
      this.weather[key] += (this.targetWeather[key] - this.weather[key]) * weatherBlend
    }
    setSunDirection(this.sunDirection, this.dayFraction, atmosphere.latitude)
    const twilight = Math.max(0, Math.min(1, (this.sunDirection.y + 0.16) / 0.185))
    const nightFactor = 1 - twilight * twilight * (3 - 2 * twilight)
    uniforms.uExposure.value = atmosphere.exposure
      + (atmosphere.nightExposure - atmosphere.exposure) * nightFactor
    uniforms.uTime.value = this.time
    uniforms.uFrameIndex.value = this.frameIndex++
    uniforms.uCameraWorldMatrix.value.copy(camera.matrixWorld)
    uniforms.uCameraPosition.value.copy(camera.position)
    uniforms.uViewToClip.value.copy(camera.projectionMatrix)
    uniforms.uInvProjection.value.copy(camera.projectionMatrixInverse)
    camera.getWorldDirection(uniforms.uCameraForward.value)
    uniforms.uSunDirection.value.copy(this.sunDirection)
    uniforms.uCloudsEnabled.value = this.cloudsEnabled ? 1 : 0
    this.options.sun.intensity = this.enabled ? atmosphere.shadows.lightIntensity : 2.15
    if (this.shadowsEnabled && this.enabled) {
      const shadow = this.sunShadowLight.shadow
      const texelSize = (this.shadowConfig.worldExtent * 2) / this.shadowConfig.mapResolution
      this.shadowTargetPosition.copy(camera.position).set(
        Math.round(camera.position.x / texelSize) * texelSize,
        Math.round(camera.position.y / texelSize) * texelSize,
        Math.round(camera.position.z / texelSize) * texelSize,
      )
      // Re-rendering the 2048² shadow map every frame made camera movement
      // unnecessarily expensive. Keep the map stable between meaningful
      // camera shifts and sun-angle changes; the center remains texel aligned.
      const cameraShifted = !this.shadowInitialized
        || this.shadowTargetPosition.distanceToSquared(this.shadowFollowPosition) >= 1
      const sunShifted = !this.shadowInitialized
        || this.shadowSunDirection.dot(this.sunDirection) < 0.99995
      if (cameraShifted || sunShifted) {
        this.shadowFollowPosition.copy(this.shadowTargetPosition)
        this.shadowSunDirection.copy(this.sunDirection)
        this.sunShadowLight.target.position.copy(this.shadowFollowPosition)
        this.sunShadowLight.position.copy(this.shadowFollowPosition).addScaledVector(
          this.sunDirection,
          this.shadowConfig.worldExtent * this.shadowConfig.lightOffsetMultiplier,
        )
        this.sunShadowLight.target.updateMatrixWorld()
        this.sunShadowLight.updateMatrixWorld()
        shadow.needsUpdate = true
        this.shadowInitialized = true
      }
    } else {
      this.options.sun.position.copy(this.sunDirection)
    }
    return clouds
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled)
    this.skyMesh.visible = this.enabled
    if (!this.enabled) {
      this.sceneCaptured = false
      this.sceneCompositeMesh.visible = false
    }
    this.renderer.shadowMap.enabled = this.enabled && this.shadowsEnabled
    this.sunShadowLight.castShadow = this.enabled && this.shadowsEnabled
    if (!this.enabled) this.historyValid = false
  }

  setCloudsEnabled(enabled) {
    this.cloudsEnabled = Boolean(enabled)
    this.uniforms.uCloudsEnabled.value = this.cloudsEnabled ? 1 : 0
    if (!this.cloudsEnabled) this.historyValid = false
  }

  captureScene() {
    const hidden = []
    let hasOpaque = false
    this.scene.traverse((object) => {
      if (object === this.skyMesh) {
        hidden.push([object, object.visible])
        object.visible = false
        return
      }
      if (!object.visible || !object.material) return
      if (object.isBatchedMesh) {
        if (object.instanceCount > 0 && object.renderOrder === 0) hasOpaque = true
        if (object.renderOrder === 1) {
          hidden.push([object, object.visible])
          object.visible = false
        }
        return
      }
      const materials = Array.isArray(object.material) ? object.material : [object.material]
      if (materials.some((material) => material.transparent)) {
        hidden.push([object, object.visible])
        object.visible = false
      }
    })
    const prevBackground = this.scene.background
    const prevClearAlpha = this.renderer.getClearAlpha()
    try {
      this.scene.background = null
      this.renderer.setClearAlpha(0)
      this.renderer.setRenderTarget(this.sceneTarget)
      this.renderer.clear(true, true, true)
      this.renderer.render(this.scene, this.camera)
    } finally {
      this.renderer.setRenderTarget(null)
      this.renderer.setClearAlpha(prevClearAlpha)
      this.scene.background = prevBackground
      for (const [object, visible] of hidden) object.visible = visible
    }
    this.uniforms.uHasSceneDepth.value = hasOpaque ? 1 : 0
  }

  render(dt, captureOpaque) {
    if (!this.enabled) return
    this.update(dt)
    this.sceneCaptured = Boolean(captureOpaque)
    this.sceneCompositeMesh.visible = this.sceneCaptured
    if (this.sceneCaptured) this.captureScene()
    else this.uniforms.uHasSceneDepth.value = 0
    const { renderer, camera, uniforms } = this
    if (this.cloudsEnabled) {
      renderer.setRenderTarget(this.cloudRawTarget)
      renderer.clear()
      renderer.render(this.cloudScene, camera)
      const read = this.cloudTargets[this.historyIndex]
      const writeIndex = 1 - this.historyIndex
      const write = this.cloudTargets[writeIndex]
      this.temporalMaterial.uniforms.uHistoryCloudTex.value = read.texture
      this.temporalMaterial.uniforms.uTemporalBlend.value = this.historyValid ? this.temporalBlend : 0
      renderer.setRenderTarget(write)
      renderer.clear()
      renderer.render(this.temporalScene, camera)
      this.skyMaterial.uniforms.uHistoryCloudTex.value = read.texture
      this.skyMaterial.uniforms.uCloudTex.value = write.texture
      this.historyIndex = writeIndex
      this.historyValid = true
    }
    if (this.time - this.lastSkyUpdate >= this.atmosphere.skyReflectionUpdateIntervalSeconds) {
      const nextIndex = 1 - this.currentSkyIndex
      this.previousSkyIndex = this.currentSkyIndex
      this.currentSkyIndex = nextIndex
      const currentSky = this.skyReflectionTargets[this.currentSkyIndex]
      renderer.setRenderTarget(currentSky)
      renderer.clear()
      renderer.render(this.skyReflectionScene, camera)
      this.skyIrradianceMaterial.uniforms.uSkyReflectionTex.value = currentSky.texture
      renderer.setRenderTarget(this.skyIrradianceTarget)
      renderer.clear()
      renderer.render(this.skyIrradianceScene, camera)
      uniforms.uPreviousSkyReflectionTex.value = this.skyReflectionTargets[this.previousSkyIndex].texture
      uniforms.uSkyReflectionTex.value = currentSky.texture
      this.hasSkyReflection = true
      this.lastSkyUpdate = this.time
    }
    uniforms.uSkyReflectionBlend.value = Math.min(
      Math.max((this.time - this.lastSkyUpdate) / this.atmosphere.skyReflectionUpdateIntervalSeconds, 0),
      1,
    )
    this.currentViewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.previousViewProjection.copy(this.currentViewProjection)
    renderer.setRenderTarget(null)
  }

  renderMainScene() {
    if (!this.enabled || !this.sceneCaptured) {
      this.renderer.render(this.scene, this.camera)
      return
    }

    const hidden = []
    this.scene.traverse((object) => {
      if (!object.visible || !object.isBatchedMesh || object.renderOrder !== 0) return
      hidden.push(object)
      object.visible = false
    })
    try {
      this.renderer.render(this.scene, this.camera)
    } finally {
      for (const object of hidden) object.visible = true
    }
  }

  setWeatherPreset(name) {
    const preset = this.config.weatherPresets[name]
    if (!preset) throw new RangeError(`Unknown atmosphere weather preset: ${name}`)
    this.targetWeather = { ...preset }
    return true
  }

  setQualityProfile(name) {
    const preset = this.config.qualityPresets[name]
    if (!preset) throw new RangeError(`Unknown atmosphere quality profile: ${name}`)
    this.quality = preset
    this.applyAdaptiveQuality()
    return true
  }

  setWaterQuality(level) {
    const quality = typeof level === 'string' ? WATER_QUALITY[level.toLowerCase()] : Number(level)
    if (![0, 1, 2].includes(quality)) throw new RangeError('Water quality must be low, medium, high, or 0-2')
    this.requestedWaterQuality = quality
    this.uniforms.uWaterQuality.value = quality
    return quality
  }

  setAdaptiveQualityTier(level) {
    this.adaptiveQualityTier = Math.max(0, Math.min(2, Number(level) | 0))
    this.applyAdaptiveQuality()
    return this.uniforms.uWaterQuality.value
  }

  applyAdaptiveQuality() {
    const scale = [0.3, 0.7, 1][this.adaptiveQualityTier]
    this.uniforms.uPrimarySteps.value = Math.max(4, Math.floor(this.quality.primarySteps * scale))
    // Keep cloud self-shadow sampling at the selected NMC profile. Reducing
    // this below its profile value removes the light march that shades cloud
    // interiors, most noticeably when the sun is close to overhead.
    this.uniforms.uLightSteps.value = this.quality.lightSteps
    this.uniforms.uAerialSteps.value = Math.max(2, Math.floor(this.quality.aerialSteps * scale))
    this.uniforms.uWaterQuality.value = this.requestedWaterQuality
  }

  setAtmosphereDebugMode(mode) {
    const value = Number(mode) | 0
    if (value < 0 || value > 23) throw new RangeError('Atmosphere debug mode must be between 0 and 23')
    this.uniforms.uDebugMode.value = value
    return value
  }

  setWaterDebugMode(mode) {
    const value = Number(mode) | 0
    if (value < 0 || value > 9) throw new RangeError('Water debug mode must be between 0 and 9')
    this.uniforms.uWaterDebugMode.value = value
    return value
  }

  setShadowsEnabled(enabled) {
    this.shadowsEnabled = Boolean(enabled)
    this.renderer.shadowMap.enabled = this.enabled && this.shadowsEnabled
    this.sunShadowLight.castShadow = this.enabled && this.shadowsEnabled
    this.sunShadowLight.shadow.needsUpdate = true
    this.terrainMaterial.uniforms.uShadowEnabled.value = this.shadowsEnabled ? 1 : 0
    return this.shadowsEnabled
  }

  setDayFraction(value) {
    this.dayFraction = ((Number(value) % 1) + 1) % 1
    return this.dayFraction
  }

  setFrozen(value) {
    this.freezeTimeOfDay = Boolean(value)
    return this.freezeTimeOfDay
  }

  setExposure(value) {
    const exposure = Math.max(0.05, Number(value) || 1)
    this.atmosphere.exposure = exposure
    this.uniforms.uExposure.value = exposure
    this.lastSkyUpdate = -Infinity
    return exposure
  }

  setAtmosphereParameters(values = {}) {
    const scalarParameters = {
      planetRadius: ['uPlanetRadius', 0.001], atmosphereHeight: ['uAtmosphereHeight', 0.001],
      rayleighScaleHeight: ['uRayleighScaleHeight', 0.001], mieScaleHeight: ['uMieScaleHeight', 0.001],
      ozoneCenterHeight: ['uOzoneCenterHeight', 0], ozoneHalfWidth: ['uOzoneHalfWidth', 0.001],
      sunIntensity: ['uSunIntensity', 0], groundBounceStrength: ['uGroundBounceStrength', 0],
      worldToMeters: ['uWorldToMeters', 0.001], rayleighDensity: ['uRayleighDensity', 0],
      mieDensity: ['uMieDensity', 0], mieAnisotropy: ['uMieAnisotropy', 0], ozoneDensity: ['uOzoneDensity', 0],
      fogDensity: ['uFogDensity', 0], fogBaseHeight: ['uFogBaseHeight', 0],
      fogHeightFalloff: ['uFogHeightFalloff', 0], moonIntensity: ['uMoonIntensity', 0],
    }
    let lutChanged = false
    for (const [key, [uniform, minimum]] of Object.entries(scalarParameters)) {
      const value = Number(values[key])
      if (!Number.isFinite(value)) continue
      this.uniforms[uniform].value = Math.max(minimum, value)
      if (!['worldToMeters', 'fogDensity', 'fogBaseHeight', 'fogHeightFalloff', 'moonIntensity'].includes(key)) lutChanged = true
    }
    const vectorParameters = {
      solarIrradiance: 'uSolarIrradiance', groundAlbedo: 'uGroundAlbedo', betaRayleigh: 'uBetaRayleigh',
      betaMieScattering: 'uBetaMieScattering', betaMieExtinction: 'uBetaMieExtinction', betaOzoneAbsorption: 'uBetaOzoneAbsorption',
    }
    for (const [key, uniform] of Object.entries(vectorParameters)) {
      const value = values[key]
      if (!Array.isArray(value) || value.length !== 3 || !value.every((part) => Number.isFinite(Number(part)))) continue
      this.uniforms[uniform].value.set(...value.map(Number))
      lutChanged = true
    }
    if (lutChanged) this.renderAtmosphereLuts()
    this.lastSkyUpdate = -Infinity
    return true
  }

  getAtmosphereParameters() {
    const value = (key) => this.uniforms[key].value
    return {
      planetRadius: value('uPlanetRadius'), atmosphereHeight: value('uAtmosphereHeight'),
      rayleighScaleHeight: value('uRayleighScaleHeight'), mieScaleHeight: value('uMieScaleHeight'),
      ozoneCenterHeight: value('uOzoneCenterHeight'), ozoneHalfWidth: value('uOzoneHalfWidth'),
      betaRayleigh: value('uBetaRayleigh').toArray(), betaMieScattering: value('uBetaMieScattering').toArray(),
      betaMieExtinction: value('uBetaMieExtinction').toArray(), betaOzoneAbsorption: value('uBetaOzoneAbsorption').toArray(),
      solarIrradiance: value('uSolarIrradiance').toArray(), groundAlbedo: value('uGroundAlbedo').toArray(),
      sunIntensity: value('uSunIntensity'), groundBounceStrength: value('uGroundBounceStrength'),
      worldToMeters: value('uWorldToMeters'), rayleighDensity: value('uRayleighDensity'), mieDensity: value('uMieDensity'),
      mieAnisotropy: value('uMieAnisotropy'), ozoneDensity: value('uOzoneDensity'), fogDensity: value('uFogDensity'),
      fogBaseHeight: value('uFogBaseHeight'), fogHeightFalloff: value('uFogHeightFalloff'),
      exposure: value('uExposure'), moonIntensity: value('uMoonIntensity'),
    }
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    const targets = [this.transmittanceTarget, this.multiscatteringTarget, this.skyIrradianceTarget, ...this.skyReflectionTargets, this.cloudRawTarget, ...this.cloudTargets]
    for (const target of targets) target?.dispose()
    for (const texture of [this.shapeNoiseTexture, this.detailNoiseTexture, this.weatherTexture, this.blockTextureArray]) texture?.dispose()
    for (const material of [this.transmittanceMaterial, this.multiscatteringMaterial, this.skyReflectionMaterial, this.skyIrradianceMaterial, this.cloudMaterial, this.temporalMaterial, this.skyMaterial, this.sceneCompositeMaterial, this.terrainMaterial, this.waterMaterial]) material?.dispose()
    this.fullscreenGeometry?.dispose()
    this.scene.remove(this.skyMesh)
    this.scene.remove(this.sceneCompositeMesh)
  }
}
