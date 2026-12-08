# Project Problems and Open Work

This file records the problems and limitations explicitly identified in the project documentation and a source-level review. It is a current inventory, not proof that every possible defect has been found. No tests or browser runs were performed for this review, so suspected runtime failures are not presented as confirmed bugs.

## Release and validation gaps

- **Browser integration coverage is missing.** The automated suite is a Node.js unit suite; there is no browser-level coverage for WebGL rendering, workers, IndexedDB persistence, touch controls, context loss/restoration, or importing/exporting a world. These cross-module paths remain unverified automatically.
- **Reference-device performance and thermal behavior are unmeasured.** In particular, performance has not been validated on the Vivo Y39 5G. The remote-debugging session is a development aid, not a substitute for a sustained run on the target device.
- **Deployment requires repository setup.** The GitHub Pages workflow builds and deploys from `master`, but a repository maintainer must select GitHub Actions as the Pages source in repository settings before the first deployment.

## Known rendering and performance limitations

- **Distant LOD can remove narrow features.** Hierarchical voxel pooling uses coverage thresholds to simplify foliage and other details. It is a preview representation rather than a feature-preserving terrain shell.
- **LOD boundaries may show seams.** Section boundary faces are kept as a conservative crack guard, which causes extra boundary overdraw. Transition meshes are not implemented, and borders between different LOD steps may still need them.
- **The binary mesher is experimental.** It is limited to sections up to 16 voxels per axis and has not been established as equivalent across the same benchmark scenes; scalar meshing remains the reference path.
- **Culling and geometry optimizations remain incomplete.** Spatial parent hierarchies, occlusion culling, packed geometry, multi-resolution effects, and GPU submission fences are listed as future work in the optimization notes.
- **GPU timing is not available everywhere.** GPU frame timings depend on `EXT_disjoint_timer_query_webgl2`; browsers without that extension report them as unavailable, limiting GPU-side comparisons.
- **High-end visual effects need broader performance evaluation.** The optional atmosphere, volumetric cloud, water, and shadow pipeline has configurable quality controls, but the docs identify reference-device and comparative performance runs as outstanding work.

## Maintenance and operational gaps

- **No deployment or operational workflow is documented.** There are no documented steps for automated releases, hosting, or production smoke checks.
- **The engine depends on browser capabilities.** WebGL 2 is required, and persistent saves require IndexedDB. Storage can become unavailable in restricted browser contexts; the engine emits a warning and continues without persistence, so edits may not survive a reload in that case.
- **Runtime integration areas lack dedicated automated coverage.** Existing unit tests focus on configuration, coordinates, meshing/LOD, batching/visibility, demo generation, worker LOD, and performance statistics. Lifecycle, plugin/system integration, storage failure/recovery, shader compilation, and actual worker/browser behavior are not covered by the listed unit tests.

## Review notes

The points above are grounded in `README.md`, `docs/OPTIMIZATION.md`, `docs/ARCHITECTURE.md`, the package scripts, and the current `tests/unit` files. The source review did not confirm a specific reproducible functional bug. Revisit this list after browser testing, target-device profiling, and release pipeline work.
