# Architecture

## Boundaries

- `src/engine/index.js` exports the supported engine API.
- `src/engine/core` owns configuration, lifecycle, timing, events and capabilities.
- `src/engine/world` owns block IDs, world coordinates, section data and the generator interface. It does not prescribe terrain.
- `src/engine/meshing` contains worker-safe scalar greedy meshing and an experimental bitmask face-extraction path.
- `src/engine/streaming` prioritizes and bounds generation jobs and worker work.
- `src/engine/renderer` owns Three.js rendering resources and section mesh installation.
- `src/engine/diagnostics` records CPU/GPU timings, renderer counters, worker meshing costs and benchmark snapshots.
- `src/engine/storage` persists world edits with Dexie and IndexedDB.
- `src/engine/physics` contains voxel-grid ray traversal.
- `src/sandbox` contains only the reference application's controls and HUD.

World generation and meshing return typed-array data and do not create Three.js scene objects. The sandbox supplies its terrain generator and worker; applications provide the same pair through the generator interface. The renderer consumes typed arrays and owns GPU geometry. Persistent world edits are stored independently from meshes and only section-local edits are sent to each job. Worker jobs include section keys, revisions and LOD steps; results that no longer match the current request are dropped. Save records include generator ID and version so incompatible generator changes can be reported.

## Coordinate and storage rules

World coordinates are integer voxel coordinates, Y is vertical, and one voxel is one world unit. A section is cubic and defaults to 16 voxels per side. Section coordinates use floor division, so negative coordinates map consistently. Sections with no mesh do not allocate GPU geometry. The sandbox generator is seeded and evaluates each column independently.

## Lifecycle

`CREATED → INITIALIZING → READY → RUNNING ↔ PAUSED → DISPOSING → DISPOSED`

An engine instance can be initialized again after disposal. Subsystems register before initialization and receive `initialize`, fixed-step `update`, and `dispose` calls when implemented.

## Current limits

Renderable sections share a `THREE.BatchedMesh`; each section keeps a replaceable geometry slot. The scalar greedy mesher is the reference path. Worker results are held in a bounded upload queue and installed under a per-frame budget. The streamer keeps full detail inside `viewRadius` and selects 2x, 4x and 8x voxel sampling toward `farRadius`. Boundary faces are kept to guard against cracks between differing LOD representations. GPU timings are asynchronous and shown as unavailable on browsers without timer-query support. Physics queries use authoritative voxels and are independent of render meshes.
