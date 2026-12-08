# World Generation

The engine treats terrain as application data. It does not select a terrain style; without an application generator, the default world contains air.

An application generator supplies:

```js
{
  id: 'my-generator',
  version: '1',
  options: { /* structured-cloneable values */ },
  createBlockReader({ seed, height, options, blocks }) {
    return (x, y, z) => /* registered numeric block ID */
  },
  createWorker() {
    return new Worker(new URL('./my-generator.worker.js', import.meta.url), { type: 'module' })
  }
}
```

The reader must be deterministic for the same seed, generator version, options and integer coordinates. Its worker must implement the engine worker message contract documented in [API.md](API.md). The main-thread reader serves small queries such as collision and voxel raycasts; section generation and meshing are performed in workers.

The reference sandbox implementation is `src/sandbox/DemoGenerator.js`. Its worker uses the same generator and engine meshing helpers. Generator IDs and versions are written with save data; the engine reports a mismatch when a save is opened with a different generator version.
