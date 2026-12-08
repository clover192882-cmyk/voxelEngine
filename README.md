# Voxel Engine

Standalone browser voxel engine and renderer-first sandbox, version 0.1.0. The sandbox demonstrates seeded terrain, worker meshing, section streaming, editable blocks, IndexedDB saves and a compact performance HUD. Terrain generation is supplied by the sandbox application; the engine defaults to an empty world. It contains no Dead Signal gameplay or assets.

## Run locally

```sh
npm install
npm run dev
```

The production output is static:

```sh
npm run build
npm run preview
npm test
```

## Deploy to GitHub Pages

The repository includes a GitHub Actions workflow that builds the app and deploys it to GitHub Pages whenever changes are pushed to `master`. Pull requests run the production build without deploying. The Vite build uses relative asset paths so it works from a project Pages URL.

To enable deployment, open the repository's **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**. After that, each push to `master` publishes the site. You can also start a deployment from the **Actions** tab with **Run workflow**.

The deployed site is served over HTTPS, which supports the app's WebGL rendering, workers and IndexedDB saves.

The Node.js unit suite covers negative chunk coordinates, scalar and binary mesher equivalence, configuration bounds, and profiler statistics.

Serve the project from localhost or HTTPS so WebGL, workers and IndexedDB are available. The first run creates an IndexedDB world named `sandbox`; edits save automatically and are reloaded on the next visit.

## Sandbox controls

- **WASD:** move
- **Mouse drag / pointer lock:** look
- **Space / Shift:** move vertically
- **Left click:** remove the targeted block
- **Right click:** place a dirt block
- **Touch:** drag to look; use the on-screen movement and edit buttons

## Public API

Import supported engine interfaces from `src/engine/index.js`. See the [API](docs/API.md), [architecture](docs/ARCHITECTURE.md), [world generation](docs/WORLD_GENERATION.md), and [optimization notes](docs/OPTIMIZATION.md). [Project problems and open work](docs/problem.md) tracks known limitations, and [voxel_engine_0.1.0.md](voxel_engine_0.1.0.md) records the original project specification. The demo app lives under `src/sandbox/`; engine modules do not import it.

## Status

The sandbox currently includes deterministic terrain, worker generation and meshing, bounded multi-resolution section streaming, edit persistence and world backup import/export, free camera and touch controls, batched rendering, frustum culling, asynchronous GPU timing when available, adaptive resolution, and an exportable runtime benchmark. Its optional [nmc shader pipeline](https://github.com/clover192882-cmyk/nmc) includes LUT-based atmosphere, temporal volumetric clouds, sky irradiance and reflections, depth-aware water SSR/refraction, absorption, caustics, and directional shadows. The original renderer remains the default for applications; enable the pipeline with `environment: { enabled: true, clouds: true, shadows: true, dayLengthSeconds: 180, qualityProfile: 'Low', weatherPreset: 'Broken', waterQuality: 'high' }`. Press the Atmosphere and Clouds controls to toggle the atmosphere and cloud passes. The scalar mesher is the default; binary face extraction is experimental. Tree trunks survive LOD pooling while sparse leaf edges are pruned by a configurable coverage threshold. Press `L` or use the HUD button to tint terrain by LOD level.

The remaining v0.1 work includes broader automated browser coverage and reference-device thermal runs. Performance has not been validated on a reference mobile device; the live remote-debugging session is useful for development checks but is not a substitute for that device run.

Block art is stored as individual 16×16 PNG files in [`src/engine/renderer/textures/blocks/`](src/engine/renderer/textures/blocks/). The renderer loads and packs these local files into one nearest-filtered atlas at startup. Grass top, grass side, and dirt use separate tiles; wood bark and end grain also use separate tiles.

Atlas tile order: `0 wood_end`, `1 grass_top`, `2 dirt`, `3 stone`, `4 sand`, `5 wood_bark`, `6 leaves`, `7 grass_side`. Grass and wood faces select the appropriate tile by face direction.
