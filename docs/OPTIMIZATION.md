# Optimization Status

## Implemented

- Scalar greedy meshing removes hidden faces and merges compatible coplanar faces.
- Section meshes are built in Web Workers using transferable typed arrays.
- The priority queue schedules nearby sections first and caps outstanding jobs.
- Revision numbers discard results made stale by edits or movement.
- Mesh installation uses a configurable frame budget and installs at least one completed result per frame.
- `THREE.BatchedMesh` stores section geometries in reusable shared buffers and culls individual instances against the view frustum.
- Worker meshing supports four geometry detail steps (1, 2, 4 and 8 source voxels per sampled voxel). The square `viewRadius` remains full detail; the configurable outer `farRadius` streams progressively coarser geometry.
- LOD grids sample from the world-zero origin, including negative coordinates. Section sizes must be divisible by eight so LOD 1/2/4/8 boundaries remain aligned.
- LOD 2/4/8 pooling is hierarchical. Any wood child preserves a trunk cell; leaves need the configured `meshing.leafCoverage` (default 0.375) at each 2x stage. A thin canopy tier can pass on horizontal coverage, preserving tapered tops and bottoms while trimming sparse outer corners.
- The reference sandbox adds trees at LOD 2 inside LOD 4/8 terrain section results, reducing terrain detail while keeping one batched section instance.
- Sandbox tree placement resolves close, vertically overlapping trunk candidates with a deterministic seed-based priority, preventing adjacent tree placements from reading as a doubled trunk across section boundaries.
- Section replacements are staged hidden while the old mesh remains visible. After the renderer submits the replacement buffers, one post-render commit swaps visibility and retires the prior geometry.
- Press `L` or use the HUD control to show LOD colors: cyan (1), green (2), amber (4), red (8).
- A bitmask path is available with `meshing.algorithm: 'binary'` for sections up to 16 voxels per axis. It extracts exposed faces and merges same-material rectangles with row bitmasks, reuses its block-row buffer, and precomputes opacity and face-texture lookups for compact registries. The scalar greedy mesher remains the default correctness reference; the binary path is experimental until compared with the same benchmark scenes.
- LOD results carry their step and section revision, so results from an older movement or edit are discarded before upload.
- Section boundary faces are kept visible as a conservative seam guard so adjacent meshes with different LOD sampling cannot leave open terrain cracks. This adds some boundary overdraw; transition meshes remain a later optimization.
- Streaming residency is limited to the configured square `farRadius`; the upper bound is 14 columns (841 columns, excluding vertical sections).
- GPU frame duration is sampled asynchronously when `EXT_disjoint_timer_query_webgl2` is available. Adaptive resolution uses hysteresis and ignores CPU-bound samples.
- Grass sides, grass tops, dirt, wood bark and wood end grain use separate atlas tiles loaded from local 16×16 PNG assets.
- The sandbox generator and fallback worker reuse a bounded terrain-column cache. Per-section edits are sent only to the worker building that section.
- Completed worker results count against the pending-job cap until installed. Camera movement preserves still-useful requests, and an old mesh remains visible while its replacement LOD is prepared.
- World residency, worker/upload queues, generated terrain-column caches and edit counts have explicit caps. Invalid saved edit records are skipped and reported.
- The profiler reports CPU and GPU P95/P99, renderer draw calls and triangles, frustum-visible mesh sections, worker timing, upload timing, queue depth and renderer geometry/texture counts.
- IndexedDB stores edits rather than generated terrain.

## Not implemented yet

Spatial parent hierarchies, occlusion culling, packed geometry, multi-resolution effects, GPU submission fences, thermal testing and comparative performance scenes remain future work. Generic LOD uses thresholded hierarchical pooling with exposed-surface preservation; narrow application-specific features may still disappear at distance, and borders between different LOD steps may need transition meshes. It is a preview representation rather than a feature-preserving terrain shell. GPU timings are available only on browsers that expose the timer-query extension and are marked unavailable otherwise.

The benchmark recorder exports CPU frame-time percentiles, device and renderer settings, seed, mesh/LOD statistics, asynchronous GPU samples when available, and a sampled camera path as JSON. Use the same device, browser, resolution, seed, generator version and camera path when comparing changes. Reference-device performance and thermal targets have not yet been measured.
