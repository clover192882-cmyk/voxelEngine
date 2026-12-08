# Public API

```js
import { VoxelEngine, BLOCKS } from './engine/index.js'
import { createBlockReader } from './sandbox/DemoGenerator.js'

const engine = new VoxelEngine({
  canvas: document.querySelector('canvas'),
  seed: 12345,
  generator: {
    id: 'my-terrain',
    version: '1',
    createBlockReader,
    createWorker: () => new Worker(new URL('./world.worker.js', import.meta.url), { type: 'module' }),
    options: {},
  },
  blocks: [
    { id: 7, name: 'basalt', texture: 3, opaque: true, collidable: true },
  ],
  world: { sectionSize: 16, height: 64, viewRadius: 3, farRadius: 14, maxEdits: 65536 },
  meshing: { algorithm: 'scalar' },
  streaming: { maxWorkers: 2, uploadBudgetMs: 2 },
  storage: { enabled: true, databaseName: 'my-world' },
})

await engine.initialize()
engine.start()
engine.world.getBlock(0, 10, 0)
engine.world.setBlock(0, 10, 0, BLOCKS.STONE)
const backup = engine.world.exportJSON()
await engine.world.importJSON(backup)
engine.diagnostics.getStats()
engine.benchmarks.start('terrain-walk')
engine.benchmarks.stop()
engine.benchmarks.exportJSON()
await engine.world.save()
await engine.storage.save()
await engine.dispose()
```

`engine.events.on(name, callback)` returns an unsubscribe function. Supported events currently include `ready`, `start`, `pause`, `dispose`, `blockchange`, `save`, `streamingcenter`, `warning`, and `error`.

`world.maxEdits` bounds in-memory and persisted voxel edits (default 65,536; configurable up to 500,000). Invalid saved coordinates and block IDs are ignored with a warning.

The adaptive renderer lowers its pixel ratio when GPU time stays over budget. The default and sandbox minimum ratio is `0.65`. With the NMC pipeline active, sustained GPU load lowers atmosphere ray-march quality and restores it slowly after load drops; cloud ray-march count and light sampling remain independent of that adaptive tier. The terrain color/depth capture is composited into the main scene so terrain is not rasterized a second time, and the shadow map updates only after a meaningful camera or sun shift.

`world.exportJSON()` creates a versioned backup containing the seed, generator identity and voxel edits. `world.importJSON(text)` validates the complete backup and generator version before replacing the active world, then writes it to IndexedDB when storage is available. The sandbox exposes these operations as Export world and Import world controls; the import UI confirms before replacing the current save.

`engine.benchmarks.start(name, metadata)` records per-frame CPU times and a 10 Hz camera/runtime path. Call `stop()` to finalize; `exportJSON()` returns the result for storage or comparison. The sandbox HUD provides Record and Export controls. Benchmark JSON includes seed, browser/device information, renderer settings, camera path, and frame-time percentiles.

The shader pipeline from [the nmc project](https://github.com/clover192882-cmyk/nmc) is integrated with the engine's batched terrain. It includes precomputed transmittance and multiple-scattering LUTs, generated 3D cloud noise, weather-driven volumetric clouds with temporal reprojection, sky irradiance/reflection for water, depth-aware screen-space water reflections and refraction, absorption, caustics, and directional shadow mapping. The shader stages are retained in `src/engine/shaders/nmc`; the terrain and water vertex shaders include the engine's batched transforms, and the block texture array is built from the engine's existing atlas textures.

The path is disabled by default for applications. The sandbox opts in with `environment: { enabled: true, clouds: true, shadows: true, dayLengthSeconds: 180, qualityProfile: 'Low', weatherPreset: 'Broken', waterQuality: 'high' }`. `cloudResolutionScale` accepts 0.25–1 and defaults to `0.25`; it scales the cloud pass from the logical viewport size, so adaptive pixel-ratio changes do not alter cloud target resolution or reset cloud history. Cloud targets are recreated only when the viewport dimensions or this explicit scale changes. `cloudSteps` is an independent, fixed cloud ray-march count (default `4`), so adaptive atmosphere quality does not change cloud shape. `cloudTemporalBlend` accepts 0–0.95. Quality profiles are `Low`, `Medium`, `High`, `Ultra`, and `Ultra (Full)`; weather presets are `Clear`, `Scattered`, `Broken`, `Dense`, and `Overcast`.

After initialization, applications can use `setAtmosphereEnabled`, `setCloudsEnabled`, `setShadowsEnabled`, `setAtmosphereQualityProfile`, `setAtmosphereWeatherPreset`, `setWaterQuality`, `setAtmosphereDebugMode`, and `setWaterDebugMode`. Atmosphere debug modes 17–23 expose shadow visibility, sun transmittance, direct/sky lighting, albedo, normal, and sun-normal views. Water debug modes 1–9 expose wave normals, Fresnel, thickness, SSR confidence, reflections, refraction, absorption, and caustics. `setAtmosphereParameters(values)` updates the physical coefficients and rebuilds LUTs when required; `getAtmosphereParameters()` returns the active values. The sandbox exposes the atmosphere and cloud toggles in the HUD.

Register custom block definitions in `blocks` before calling `initialize()`. IDs must fit `Uint16`; custom texture IDs currently use tiles 0–7. Function-valued definitions are rejected so the registry snapshot can be sent to workers.

A generator provides a deterministic `createBlockReader({ seed, height, options, blocks })` factory and a `createWorker()` factory. Import worker-safe helpers from `src/engine/worker.js` and generation primitives from `src/engine/generation.js`. Worker messages contain `{ id, key, revision, sx, sy, sz, size, lodStep, mesher, leafCoverage, world, registry }`; results return `{ id, key, revision, sx, sy, sz, lodStep, meshMs, mesh }`, transferring `positions`, `uvs`, `tiles`, and `indices` buffers. LOD steps are 1, 2, 4 and 8; `viewRadius` stays full detail and the region out to `farRadius` uses coarser steps. `meshing.algorithm` accepts `scalar` (default) or experimental `binary` (sections up to 16 voxels per axis). `meshing.leafCoverage` controls the minimum leaf density at each hierarchical 2x pooling level (default `0.375`). The default engine generator creates an empty world. The sandbox's hills and trees live under `src/sandbox` and are not imported by engine modules.

Applications can register systems before initialization with `engine.addSystem(name, { initialize, update, dispose })`. `update(dt, engine)` runs at the engine's fixed timestep. Plugins register with `engine.registerPlugin({ name, register, initialize, update, dispose })` and receive the explicit engine context. The sandbox camera, controls and HUD are application code, not part of the engine API.

`VoxelEngine`, `World`, `BlockRegistry`, `ChunkSection`, `BLOCKS`, coordinate helpers, deterministic noise helpers, `meshVoxelSection`, `voxelRaycast`, `VoxelCollider`, and `CharacterController` are exported from `src/engine/index.js`. `CharacterController` takes an application position and action values; its position is the actor's bottom center. Internal renderer classes are not public contracts.
