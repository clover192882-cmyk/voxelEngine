# VOXEL ENGINE

## Greenfield Engine Architecture & Project Template Specification

**Version:** 0.1.0  
**Project type:** Standalone voxel game engine  
**Platform:** Web browser  
**Language:** JavaScript ES Modules  
**Rendering backend:** Three.js / WebGL 2  
**Development approach:** Renderer-first, mobile-first, modular architecture  
**Reference hardware:** Vivo Y39 5G

---

## 1. Executive Summary

Voxel Engine shall be a lightweight, general-purpose game engine specialized in rendering, generating and managing large procedural voxel environments.

The engine shall be developed as a clean, independent project rather than as a modification of an existing game.

It shall incorporate proven optimization techniques from Dead Signal alongside improved architecture, advanced visibility systems, geometry level of detail, intelligent streaming and modular rendering.

The engine must not contain hardcoded gameplay mechanics, characters, maps, stories or game-specific user interfaces.

All games shall be implemented as applications built on top of the engine's public API.

The initial project shall provide a functional engine sandbox, reference implementation and reproducible performance benchmark suite.

---

## 2. Design Philosophy

The engine shall follow these principles:

1. Performance by architecture rather than late-stage optimization.
2. Data-oriented design for performance-critical systems.
3. Strict separation between engine and application.
4. Deterministic procedural generation.
5. Asynchronous world generation and meshing.
6. Bounded CPU, GPU and memory workloads.
7. Configurable rendering quality.
8. Explicit resource ownership and disposal.
9. Minimal dependencies.
10. Measurable performance improvements.

The engine should perform work only when necessary and avoid processing data that cannot influence the current simulation or rendered scene.

---

## 3. Technology Stack

### Runtime dependencies

| Dependency | Responsibility |
| --- | --- |
| three | Rendering, cameras, geometry, materials and GPU resource abstraction |
| dexie | IndexedDB database abstraction and persistent world storage |

### Development dependencies

| Dependency | Responsibility |
| --- | --- |
| vite | Development server, module bundling and production builds |
| vite-plugin-glsl | Shader importing, preprocessing and modular shader includes |

### Native browser technologies

- WebGL 2
- Web Workers
- Transferable ArrayBuffers
- Typed Arrays
- IndexedDB
- Web Audio API
- Pointer Events
- Pointer Lock API
- Gamepad API
- Performance API
- RequestAnimationFrame

No additional runtime dependencies shall be introduced without explicit justification.

Use modern JavaScript ES Modules with JSDoc type annotations for public interfaces and critical data structures.

Commit the package lockfile and select mutually compatible dependency versions during project initialization.

---

## 4. Project Directory Structure

```text
voxel-engine/
├── .github/
│   └── workflows/
│       ├── ci.yml
│       └── deploy.yml
├── public/
│   └── assets/
├── src/
│   ├── engine/
│   │   ├── index.js
│   │   ├── core/
│   │   │   ├── Engine.js
│   │   │   ├── EngineConfig.js
│   │   │   ├── Clock.js
│   │   │   ├── Scheduler.js
│   │   │   ├── EventBus.js
│   │   │   └── Capabilities.js
│   │   ├── renderer/
│   │   │   ├── Renderer.js
│   │   │   ├── RenderPipeline.js
│   │   │   ├── RenderPass.js
│   │   │   ├── Camera.js
│   │   │   ├── MaterialRegistry.js
│   │   │   ├── TextureAtlas.js
│   │   │   ├── BatchManager.js
│   │   │   ├── InstanceManager.js
│   │   │   ├── GeometryPool.js
│   │   │   ├── FramePacer.js
│   │   │   ├── AdaptiveResolution.js
│   │   │   ├── QualityManager.js
│   │   │   ├── lighting/
│   │   │   ├── atmosphere/
│   │   │   └── passes/
│   │   ├── world/
│   │   │   ├── World.js
│   │   │   ├── WorldConfig.js
│   │   │   ├── Chunk.js
│   │   │   ├── ChunkSection.js
│   │   │   ├── ChunkManager.js
│   │   │   ├── BlockRegistry.js
│   │   │   ├── VoxelStorage.js
│   │   │   ├── WorldCoordinates.js
│   │   │   └── generation/
│   │   │       ├── Generator.js
│   │   │       ├── Noise.js
│   │   │       └── SeededRandom.js
│   │   ├── meshing/
│   │   │   ├── Mesher.js
│   │   │   ├── FaceCulling.js
│   │   │   ├── GreedyMesher.js
│   │   │   ├── BinaryGreedyMesher.js
│   │   │   ├── MeshBuffer.js
│   │   │   └── LODMesher.js
│   │   ├── visibility/
│   │   │   ├── FrustumCuller.js
│   │   │   ├── OcclusionCuller.js
│   │   │   ├── SpatialHierarchy.js
│   │   │   └── VisibilityManager.js
│   │   ├── streaming/
│   │   │   ├── StreamingManager.js
│   │   │   ├── ChunkScheduler.js
│   │   │   ├── PriorityQueue.js
│   │   │   ├── UploadQueue.js
│   │   │   └── LODManager.js
│   │   ├── workers/
│   │   │   ├── WorkerPool.js
│   │   │   ├── WorkerProtocol.js
│   │   │   └── generation.worker.js
│   │   ├── physics/
│   │   │   ├── PhysicsWorld.js
│   │   │   ├── VoxelCollider.js
│   │   │   ├── CharacterController.js
│   │   │   └── Raycast.js
│   │   ├── entities/
│   │   ├── input/
│   │   ├── audio/
│   │   ├── storage/
│   │   │   ├── Database.js
│   │   │   ├── SaveManager.js
│   │   │   ├── ChunkRepository.js
│   │   │   └── WorldRepository.js
│   │   ├── resources/
│   │   │   ├── ResourceManager.js
│   │   │   └── BufferPool.js
│   │   ├── diagnostics/
│   │   │   ├── Profiler.js
│   │   │   ├── GPUTimer.js
│   │   │   ├── PerformanceMonitor.js
│   │   │   └── BenchmarkRunner.js
│   │   ├── plugins/
│   │   │   └── PluginManager.js
│   │   └── shaders/
│   │       ├── common/
│   │       ├── voxel/
│   │       ├── water/
│   │       ├── atmosphere/
│   │       └── postprocessing/
│   ├── sandbox/
│   │   ├── main.js
│   │   ├── Sandbox.js
│   │   ├── DemoGenerator.js
│   │   ├── DemoBlocks.js
│   │   └── DebugHUD.js
│   └── styles/
│       └── sandbox.css
├── tests/
│   ├── unit/
│   ├── integration/
│   └── benchmarks/
├── docs/
│   ├── ARCHITECTURE.md
│   ├── API.md
│   ├── RENDERER.md
│   ├── WORLD_GENERATION.md
│   ├── OPTIMIZATION.md
│   └── CONTRIBUTING.md
├── index.html
├── vite.config.js
├── package.json
├── package-lock.json
├── README.md
├── CHANGELOG.md
└── LICENSE
```

This directory structure represents the intended architecture. Modules shall be created when implemented rather than generating dozens of empty placeholder files.

---

## 5. Architectural Boundaries

The engine shall expose its supported public interfaces through `src/engine/index.js`.

Dependency rules:

- Application code may import engine modules through the public API.
- Engine modules must never import application or sandbox code.
- Core modules must not depend on gameplay content.
- World data must remain independent of Three.js rendering objects.
- Meshing and generation modules must be executable inside Web Workers.
- Storage modules must not directly manipulate renderer objects.
- Rendering modules must not modify authoritative gameplay state.
- Circular dependencies are prohibited.
- Shared data contracts shall be explicitly documented.

Avoid unnecessary inheritance, global singleton objects and excessive architectural abstraction.

Use composition and explicit dependency injection where appropriate.

---

## 6. Engine Core

The Engine class shall coordinate the complete application lifecycle.

Primary responsibilities:

- Initialization.
- Capability detection.
- Subsystem registration.
- Fixed-timestep simulation.
- Variable-rate rendering.
- Frame scheduling.
- Configuration management.
- Plugin lifecycle.
- Pause and resume.
- Resource disposal.
- WebGL context-loss handling.

Required lifecycle states:

```text
CREATED
INITIALIZING
READY
RUNNING
PAUSED
DISPOSING
DISPOSED
FAILED
```

Subsystems shall provide appropriate initialization, update and disposal interfaces.

The engine shall support clean shutdown and subsequent initialization without leaking workers, event listeners, GPU resources or database connections.

### Simulation loop

Use a fixed simulation timestep, with rendering scheduled separately.

Default simulation rate: 60 Hz.

Clamp excessive elapsed time and limit simulation catch-up iterations to prevent a spiral of death.

Rendering shall support interpolation between simulation states when required.

---

## 7. World Architecture

### 7.1 Coordinate system

- Right-handed coordinate system.
- Y-axis represents vertical height.
- One voxel equals one world unit by default.
- Integer voxel coordinates.
- Chunk-local rendering coordinates.
- Floating-origin support for large worlds.

### 7.2 Chunk structure

Default section dimensions:

```text
16 × 16 × 16 voxels
```

A logical chunk column contains independently managed vertical sections.

World height shall be configurable.

Empty sections shall not allocate dense voxel arrays or rendering geometry unless required.

### 7.3 Voxel representation

Use compact typed arrays and optional palette-based storage.

Initial implementation:

- Uint16Array block identifiers.
- Reserved air identifier.
- Independent block metadata where required.
- Occupancy masks for face elimination.
- Section revision identifiers.
- Dirty-state tracking.

Support sparse storage for empty or uniform sections.

Do not represent each voxel as an individual JavaScript object or Three.js mesh.

### 7.4 Block registry

Block definitions shall support:

- Stable identifier and name.
- Texture identifiers.
- Material category.
- Opacity.
- Occlusion behavior.
- Collision behavior.
- Geometry shape.
- Light emission.
- Custom metadata.

The registry shall be finalized before worker generation begins.

Workers shall receive a serializable block registry snapshot.

### 7.5 Procedural generation

World generation shall be supplied through a configurable generator interface.

The engine shall not assume a specific terrain style.

Applications may implement:

- Natural terrain.
- Infinite cities.
- Floating islands.
- Caves.
- Custom procedural structures.
- Fully authored environments.

Identical world seeds, generator versions and configurations must produce identical base terrain.

Generation must not depend on chunk loading order.

---

## 8. Rendering Architecture

The renderer shall be the central performance-focused subsystem.

Three.js shall provide low-level rendering abstraction while Voxel Engine manages world geometry, visibility, batching, materials and workload scheduling.

### 8.1 Render pipeline

```text
Camera and world state
         |
Visibility evaluation
         |
LOD selection
         |
Visible batch preparation
         |
Atmosphere / sky
         |
Opaque geometry
         |
Cutout geometry
         |
Transparent geometry
         |
Optional post-processing
         |
Final presentation
```

Render passes shall be configurable.

Additional passes must not introduce unnecessary render targets, draw submissions or GPU synchronization.

### 8.2 Material system

Provide separate material categories for:

- Opaque voxels.
- Alpha-cutout voxels.
- Vegetation.
- Transparent blocks.
- Water and liquids.
- Custom geometry.

Use shared materials and texture atlases whenever practical.

Texture sampling shall support repeated textures across greedily merged faces without texture-atlas bleeding.

Transparent geometry shall use appropriate depth handling and sorting.

### 8.3 Shader architecture

Keep shader source files separate from JavaScript.

Use vite-plugin-glsl for shader imports and reusable shader modules.

Shared shader functions may include:

- Coordinate transformations.
- Texture sampling.
- Fog.
- Ambient lighting.
- Atmospheric scattering.
- Color conversion.
- Noise.
- Material decoding.

Provide quality variants only when they demonstrate a measurable benefit.

Support compile-time shader definitions and controlled shader caching.

### 8.4 Lighting

Initial lighting features:

- Directional sunlight.
- Ambient lighting.
- Voxel ambient occlusion.
- Configurable fog.
- Emissive materials.
- Day and night parameters.

Future optional features:

- Atmospheric lookup textures.
- Voxel light propagation.
- Dynamic shadows.
- Screen-space effects.

Expensive lighting features must remain configurable.

---

## 9. Mandatory Optimization Systems

### OPT-01 — Hidden-Face Elimination

Eliminate faces between compatible occluding voxels before generating geometry.

Use neighboring section data to avoid unnecessary faces at chunk boundaries.

Handle opaque, cutout and transparent materials correctly.

### OPT-02 — Binary Greedy Meshing

Implement a reference scalar greedy mesher first.

Introduce binary occupancy masks and bitwise face detection as an optimized alternative.

Requirements:

- Compatible face merging.
- Reusable temporary buffers.
- Chunk-boundary padding.
- Material-aware meshing.
- Texture repetition.
- Deterministic geometry generation.

Benchmark both meshers and retain the simpler implementation as a correctness reference.

### OPT-03 — Vertical Render Sections

Treat vertical sections as independently meshable and renderable units.

Each section shall maintain bounds, occupancy, revision state and mesh handles.

Block modifications shall invalidate only affected sections and neighboring boundaries.

### OPT-04 — Geometry Level of Detail

Support multiple representations of distant world geometry.

| Level | Representation |
| --- | --- |
| LOD 0 | Full voxel geometry |
| LOD 1 | Simplified geometry |
| LOD 2 | Coarse terrain and structural shells |
| LOD 3 | Distant terrain and silhouettes |

LOD transitions shall preserve major visual features and prevent visible cracks.

Use distance hysteresis to reduce excessive mesh replacement.

Rendering LOD must remain independent from authoritative collision and gameplay data.

### OPT-05 — Hierarchical Frustum Culling

Organize renderable sections into spatial regions.

Reject invisible parent regions before evaluating their descendants.

Integrate visibility results with geometry batches.

Avoid performing redundant culling at multiple layers unless profiling demonstrates a benefit.

### OPT-06 — Conservative Occlusion Culling

Provide optional occlusion strategies suitable for terrain, interiors and dense cities.

Initial implementation may use:

- Solid-section visibility.
- Section connectivity.
- Cached visibility information.

Advanced implementations may investigate asynchronous GPU occlusion queries.

Unknown visibility must default to visible.

The system must never incorrectly hide potentially visible geometry merely because an approximate test suggests occlusion.

### OPT-07 — Spatial Geometry Batching

Use Three.js BatchedMesh or an equivalent compatible batching strategy for voxel geometry.

Use InstancedMesh for repeated objects.

Requirements:

- Material-based batching.
- Configurable spatial partitioning.
- Independent geometry visibility.
- Geometry slot reuse.
- Bounded buffer growth.
- Fragmentation monitoring.
- Incremental maintenance.

Detect multi-draw capabilities and measure fallback performance.

### OPT-08 — Worker-Based Generation

Move procedural generation, occupancy processing and meshing away from the main thread.

Use transferable buffers instead of unnecessary copying.

Worker count shall be configurable according to device capability.

Jobs must carry identifiers, priorities and revision numbers.

Stale results must be discarded safely.

### OPT-09 — Intelligent Chunk Streaming

Prioritize:

1. Nearby collision data.
2. Visible nearby geometry.
3. Predicted movement direction.
4. Surrounding world data.
5. Distant LOD geometry.

Limit concurrent work and outstanding mesh results.

Apply backpressure when the main thread cannot install completed geometry quickly enough.

### OPT-10 — Frame-Budgeted Mesh Installation

Separate completed worker results from GPU mesh installation.

Use a configurable per-frame installation budget.

Initial target: 1–2 ms of main-thread installation work per frame.

Track actual installation costs and adjust scheduling accordingly.

Avoid large synchronous buffer rebuilds during active gameplay.

### OPT-11 — Compact Geometry

Investigate:

- Quantized chunk-local coordinates.
- Compact texture identifiers.
- Packed UV attributes.
- Compact material metadata.
- Smaller index types where compatible.
- Reusable geometry buffers.

Packing shall preserve precision and remain compatible with the selected Three.js rendering path.

### OPT-12 — Adaptive Resolution

Use asynchronous GPU timing where supported.

Dynamically adjust render resolution according to GPU workload.

Requirements:

- Configurable target frame rate.
- Minimum and maximum resolution.
- Hysteresis.
- Quality recovery.
- Stable resizing.
- CPU-bound detection where possible.

Avoid unnecessary resolution reductions when the bottleneck is unrelated to pixel processing.

### OPT-13 — Multi-Resolution Effects

Allow eligible visual effects to operate at independent resolutions.

Keep application UI independent of world rendering resolution.

Introduce lower-resolution effects only when the additional render passes and compositing costs are justified.

### OPT-14 — GPU Frame Pacing

Provide an optional synchronization fence-based GPU backpressure system.

Monitor outstanding GPU work without blocking the main thread.

Benchmark different queue limits.

Prioritize frame consistency and input responsiveness.

### OPT-15 — Memory Management

Every allocated resource shall have an explicit owner.

Implement:

- Typed-array pooling.
- Bounded caches.
- Geometry reuse.
- Texture reference management.
- Worker buffer lifecycle tracking.
- Incremental cache eviction.
- Explicit GPU resource disposal.

Memory consumption must remain bounded during extended world traversal.

---

## 10. Performance Manager

A centralized PerformanceManager shall coordinate adaptive workload management.

Required metrics:

- CPU frame time.
- GPU execution time where supported.
- Average FPS.
- P95 and P99 frame times.
- Frame submission count.
- Draw calls.
- Triangle count.
- Visible sections.
- Rejected sections.
- Worker queue depth.
- Meshing duration.
- GPU upload workload.
- Estimated resource memory.
- Active render resolution.
- Outstanding GPU work.

When GPU-bound, reduce eligible graphical workloads.

When CPU-bound, reduce nonessential processing and streaming pressure.

When memory-bound, evict lower-priority cached resources and reduce distant data residency.

Quality adjustments must remain within application-defined limits.

---

## 11. Physics and Collision

The initial physics system shall be specialized for voxel environments.

Required functionality:

- Axis-aligned bounding-box collision.
- Character movement.
- Gravity.
- Ground detection.
- Collision queries against voxel data.
- Voxel raycasting using grid traversal.

Collision shall operate on authoritative voxel data rather than render meshes.

This allows geometry LOD, mesh rebuilding and visibility changes to occur without changing physical behavior.

General-purpose rigid-body simulation is outside the initial engine scope.

---

## 12. Entity and Input Systems

Provide a lightweight entity and component architecture.

Basic components may include:

- Transform.
- Renderable.
- Collider.
- Velocity.
- Custom application components.

Avoid introducing a complex ECS framework before it is justified.

Input shall support configurable actions rather than hardcoded gameplay controls.

Supported devices:

- Keyboard.
- Mouse.
- Touchscreen.
- Gamepad.

The sandbox may provide a camera controller and basic movement demonstration.

Applications shall define their own gameplay controls and behavior.

---

## 13. Persistence Architecture

Dexie shall provide the IndexedDB storage implementation.

Suggested initial database tables:

| Table | Purpose |
| --- | --- |
| worlds | World identity, seed and generator version |
| chunkEdits | Modified voxel data |
| entitySnapshots | Application-defined persistent entity state |
| settings | Engine and application settings |
| metadata | Save format and schema information |

Use a versioned database schema.

Procedurally generated unmodified terrain should be regenerated rather than permanently stored unless caching demonstrates a measurable benefit.

Store voxel modifications using stable chunk and section coordinates.

Requirements:

- Transactional saves.
- Batched asynchronous writes.
- Dirty-state tracking.
- Configurable autosave.
- Save schema migrations.
- Error reporting.
- World export and import.
- Storage quota handling.

IndexedDB persistence must not be treated as a substitute for user-controlled backups.

Application-specific save information must remain separate from engine data.

---

## 14. Public Engine API

The following illustrates the intended API design, not an already implemented interface.

```javascript
import { VoxelEngine } from "./engine/index.js";
import { DemoGenerator } from "./sandbox/DemoGenerator.js";

const engine = new VoxelEngine({
  canvas: document.querySelector("canvas"),

  world: {
    seed: 12345,
    sectionSize: 16,
    height: 128,
    generator: new DemoGenerator()
  },

  renderer: {
    backend: "webgl2",
    targetFPS: 60,
    adaptiveResolution: true,
    minPixelRatio: 0.6,
    maxPixelRatio: 1.5
  },

  streaming: {
    nearRadius: 4,
    farRadius: 14,
    maxWorkers: 3,
    uploadBudgetMs: 2
  },

  storage: {
    enabled: true,
    databaseName: "voxel-engine-demo"
  },

  diagnostics: {
    enabled: true
  }
});

await engine.initialize();
engine.start();
```

Additional proposed interfaces:

```javascript
engine.pause();
engine.resume();

engine.world.getBlock(x, y, z);
engine.world.setBlock(x, y, z, blockId);

engine.renderer.setQuality("low");

engine.diagnostics.getStats();

await engine.storage.save();
await engine.dispose();
```

The public API shall remain small, predictable and documented.

Internal renderer implementation details must not become permanent public API requirements.

---

## 15. Plugin Architecture

Provide an optional lightweight plugin system.

Plugins may register:

- World generators.
- Block definitions.
- Render passes.
- Entity systems.
- Input adapters.
- Storage adapters.
- Diagnostic panels.

Plugins shall receive an explicit engine context.

Plugin lifecycle:

```text
register → initialize → update → dispose
```

Plugins shall not depend on undocumented internal state.

The initial implementation shall prioritize simple extension interfaces rather than a complex plugin marketplace or dependency resolver.

---

## 16. Engine Sandbox

The template shall include a minimal functional demonstration application.

The sandbox shall demonstrate:

- Seeded voxel terrain.
- Basic block textures.
- Chunk streaming.
- Free camera or character movement.
- Block placement and removal.
- Basic lighting and fog.
- Multiple LOD levels when implemented.
- Persistent world modifications.
- Desktop and mobile input.
- Live performance diagnostics.

The sandbox must not contain game-specific content from Dead Signal.

Its purpose is to validate engine functionality, provide API examples and expose performance characteristics.

---

## 17. Developer Diagnostics

Include an optional debug HUD displaying:

```text
VOXEL ENGINE v0.1.0

FPS
CPU / GPU frame time
P95 / P99 frame time
Render resolution
Loaded chunk columns
Loaded render sections
Visible sections
Culled sections
LOD distribution
Triangles
Draw calls
Worker jobs
Upload queue
Estimated mesh memory
GPU capabilities
```

Add configurable visualization modes:

- Chunk boundaries.
- Section bounding boxes.
- Wireframe.
- LOD coloring.
- Visibility coloring.
- Streaming priorities.
- Occupancy visualization.

Diagnostics shall be disabled or reduced in production builds where they introduce measurable overhead.

---

## 18. Testing Strategy

Use native Node.js testing facilities for pure JavaScript modules where practical.

Test:

- Coordinate conversion, including negative coordinates.
- Chunk and section addressing.
- Deterministic generation.
- Block registration.
- Hidden-face elimination.
- Greedy meshing correctness.
- Neighboring section boundaries.
- Dirty-state propagation.
- LOD transitions.
- Job cancellation and stale results.
- Save serialization.
- Collision and raycasting.

Browser integration tests shall validate:

- WebGL initialization.
- Shader compilation.
- Worker execution.
- Chunk loading and unloading.
- Save and reload.
- Context-loss recovery.
- Engine disposal.
- Mobile resizing and controls.

Any additional automated browser testing dependency shall be justified separately.

---

## 19. Benchmark Suite

Provide reproducible scenes for:

1. Open terrain.
2. Dense procedural architecture.
3. Interior environments.
4. Vegetation-heavy terrain.
5. Large transparent surfaces.
6. Rapid chunk traversal.
7. Repeated voxel modification.
8. Extended memory and thermal testing.

Every benchmark must record:

- World seed.
- Camera path.
- Renderer settings.
- Device information.
- Browser capabilities.
- Resolution.
- Frame-time distribution.
- CPU and GPU timings where available.
- Geometry and memory statistics.

Support export of benchmark results as JSON.

Optimization comparisons shall use identical scenes and settings.

The engine must distinguish rendering submission metrics from independently measured GPU execution time.

---

## 20. Performance Targets

Initial reference device: Vivo Y39 5G.

| Metric | Engineering objective |
| --- | --- |
| Target rendering rate | 60 FPS |
| Frame interval | 16.67 ms |
| GPU time target | 10–12 ms |
| P99 frame time | Below 20 ms |
| Near-detail radius | Configurable |
| Extended world coverage | Up to 841 columns, including simplified LOD |
| Distant geometry reduction | Up to 90% versus equivalent full-detail geometry |
| Meshing time improvement | 50–80% against scalar reference where feasible |
| Geometry memory reduction | 30–60% where feasible |
| Thermal stability | 30-minute continuous test |
| Memory behavior | Bounded during traversal |

These are validation targets rather than guaranteed performance results.

The engine shall prioritize stable frame times, low latency and predictable memory consumption over maximum instantaneous FPS.

---

## 21. Build and Deployment

Use Vite for development and production builds.

Suggested configuration:

```javascript
import { defineConfig } from "vite";
import glsl from "vite-plugin-glsl";

export default defineConfig({
  base: "./",
  plugins: [glsl()],

  worker: {
    format: "es"
  }
});
```

Required package scripts:

```text
npm run dev
npm run build
npm run preview
npm run test
```

Production output shall be static and deployable to GitHub Pages or equivalent static hosting.

The engine must not require a backend server for its standard sandbox functionality.

Offline application loading may be introduced later using a dedicated service worker.

IndexedDB world persistence alone does not provide offline asset loading.

Future releases may support a separate Vite library build for distributing the engine as an npm package.

---

## 22. Development Roadmap

### Phase 0 — Clean Project Foundation

- Initialize Vite.
- Install the four selected dependencies.
- Establish directory boundaries.
- Define engine configuration.
- Create lifecycle management.
- Initialize a basic Three.js renderer.
- Establish tests and CI.

### Phase 1 — Functional Voxel Core

- Block registry.
- Chunk sections.
- Deterministic world generation.
- Voxel storage.
- Hidden-face elimination.
- Reference greedy meshing.
- Basic camera and rendering.
- Texture atlas.

### Phase 2 — High-Performance Streaming

- Worker pool.
- Transferable buffers.
- Chunk scheduling.
- Frame-budgeted mesh installation.
- Geometry batching.
- Frustum culling.
- Resource disposal.

### Phase 3 — Advanced Renderer

- Binary greedy meshing.
- Geometry LOD.
- Spatial hierarchy.
- Conservative occlusion culling.
- Packed geometry.
- Adaptive resolution.
- GPU frame pacing.
- Performance manager.

### Phase 4 — Engine Services

- Collision and raycasting.
- Character controller.
- Input abstraction.
- Basic entity systems.
- Dexie persistence.
- Plugin interfaces.
- Audio and resource management.

### Phase 5 — Production Readiness

- Complete sandbox.
- Reproducible benchmarks.
- Documentation.
- Cross-device testing.
- Thermal and memory testing.
- Static deployment.
- Public API stabilization.

### Phase 6 — Future Expansion

- Visual world editor.
- Advanced lighting.
- Procedural architecture toolkit.
- Optional WebGPU backend.
- npm package distribution.
- Larger example applications.

---

## 23. Explicit Non-Goals

The initial engine shall not include:

- Multiplayer networking.
- Game-specific NPC behavior.
- Inventory or crafting mechanics.
- Story systems.
- A complete visual game editor.
- A general-purpose rigid-body physics engine.
- Mandatory cloud infrastructure.
- A custom replacement for Three.js.
- A mandatory WebGPU backend.
- External UI frameworks.

These features may be introduced through applications, plugins or later engine releases.

---

## 24. Implementation Rules

1. Implement one functional subsystem at a time.
2. Never create a placeholder and report it as completed.
3. Benchmark performance-critical changes.
4. Preserve a working production build after each milestone.
5. Document public APIs and data ownership.
6. Avoid circular dependencies.
7. Keep engine and sandbox code strictly separated.
8. Avoid per-voxel rendering objects.
9. Avoid unnecessary allocations inside hot loops.
10. Avoid synchronous GPU readbacks.
11. Never allow unbounded worker queues or caches.
12. Dispose of all unused GPU resources.
13. Keep optimization systems configurable.
14. Prefer correctness before aggressive optimization.
15. Commit each independently testable milestone separately.

---

## 25. Definition of Done

Voxel Engine v0.1.0 shall be considered complete when:

- A new developer can clone, install and run the repository.
- The sandbox generates and renders an editable voxel world.
- World generation is deterministic.
- Chunk generation and meshing use workers.
- Streaming remains responsive during movement.
- Geometry is efficiently batched.
- Invisible geometry is rejected.
- World modifications persist after reloading.
- Desktop and mobile controls function correctly.
- Performance metrics are available.
- Resource consumption remains bounded during extended use.
- The production build deploys successfully.
- Public engine APIs are documented.
- The engine contains no application-specific gameplay logic.

Advanced optimizations that have not passed benchmarks shall be marked experimental rather than represented as stable features.

---

## 26. Project Identity

**Name:** Voxel Engine

**Description:** A lightweight, high-performance, web-native voxel engine designed for massive procedural worlds and mobile hardware.

**Core philosophy:** Generate less. Process less. Render smarter.

**Long-term objective:** Enable developers to build large, visually expressive voxel games without requiring a traditional heavyweight game engine.
