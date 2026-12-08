import '../styles/sandbox.css'
import { VoxelEngine } from '../engine/index.js'
import { Sandbox } from './Sandbox.js'
import { createBlockReader } from './DemoGenerator.js'

const isMobile = Boolean(
  navigator.maxTouchPoints > 0
  || 'ontouchstart' in window
  || window.matchMedia?.('(pointer: coarse)').matches
  || window.matchMedia?.('(max-width: 900px)').matches
  || navigator.userAgentData?.mobile
  || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent),
)

const engine = new VoxelEngine({
  canvas: document.querySelector('#viewport'),
  seed: 731942,
  generator: {
    id: 'voxel-engine-sandbox-terrain',
    version: '1',
    createBlockReader,
    createWorker: () => new Worker(new URL('./DemoGenerator.worker.js', import.meta.url), { type: 'module' }),
    options: {},
  },
  world: {
    sectionSize: 16,
    height: 48,
    viewRadius: isMobile ? 2 : 3,
    farRadius: isMobile ? 10 : 14,
  },
  renderer: {
    targetFPS: 60,
    minPixelRatio: isMobile ? 0.5 : 0.65,
    maxPixelRatio: isMobile ? 1.0 : 1.25,
  },
  environment: {
    enabled: true,
    clouds: true,
    shadows: !isMobile,
    waterQuality: isMobile ? 'low' : 'high',
    dayLengthSeconds: 180,
  },
  meshing: { algorithm: 'binary' },
  streaming: { maxWorkers: isMobile ? 2 : 3, uploadBudgetMs: 2, maxPendingJobs: 12 },
  storage: { enabled: true, databaseName: 'voxel-engine-v0.1.0' },
})

let sandbox
engine.addSystem('sandbox-controls', {
  initialize(instance) { sandbox = new Sandbox(instance) },
  update(dt) { sandbox?.update(dt) },
  dispose() { sandbox?.dispose(); sandbox = null },
})

engine.onError = (error) => {
  const output = document.querySelector('#error')
  if (output) { output.hidden = false; output.textContent = `Engine startup failed\n${error.stack ?? error}` }
}

engine.events.on('error', (error) => engine.onError?.(error))
engine.initialize().then(() => engine.start()).catch((error) => engine.onError?.(error))
window.voxelEngine = engine
