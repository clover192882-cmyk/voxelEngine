import { generateSectionJob } from './workerJob.js'

/** Bounded worker pool. Jobs carry a revision so late mesh results can be rejected. */
export class WorkerPool {
  constructor({ size, generator, onResult, onError }) {
    this.onResult = onResult
    this.onError = onError
    this.generator = generator
    this.readerKey = ''
    this.cachedReader = null
    this.queue = []
    this.pending = new Map()
    this.disposed = false
    this.nextId = 0
    this.workers = []
    this.fallbackBusy = false
    try {
      for (let i = 0; i < size; i++) {
        const worker = generator.createWorker
          ? generator.createWorker()
          : new Worker(new URL('../workers/generation.worker.js', import.meta.url), { type: 'module' })
        worker.onmessage = ({ data }) => this.finish(data)
        worker.onerror = (event) => this.fail(event.message || 'A generation worker failed')
        this.workers.push(worker)
      }
    } catch {
      this.workers.forEach((worker) => worker.terminate())
      this.workers = []
    }
  }

  get activeCount() { return this.pending.size + this.queue.length + (this.fallbackBusy ? 1 : 0) }
  get workerCount() { return this.workers.length }

  getFallbackReader(job) {
    const key = `${job.world.seed}:${job.world.height}:${JSON.stringify(job.world.generatorOptions ?? {})}`
    if (key !== this.readerKey) {
      this.readerKey = key
      this.cachedReader = this.generator.createBlockReader({
        seed: job.world.seed,
        height: job.world.height,
        options: job.world.generatorOptions,
        blocks: job.registry,
      })
    }
    return this.cachedReader
  }

  submit(job) {
    const id = ++this.nextId
    const tagged = { ...job, id }
    this.queue.push(tagged)
    this.pump()
    return id
  }

  cancelQueued(id) {
    const index = this.queue.findIndex((job) => job.id === id)
    if (index < 0) return false
    this.queue.splice(index, 1)
    return true
  }

  pump() {
    if (this.disposed) return
    if (!this.workers.length) {
      if (this.fallbackBusy || this.queue.length === 0) return
      this.fallbackBusy = true
      const job = this.queue.shift()
      setTimeout(() => {
        if (this.disposed) { this.fallbackBusy = false; return }
        try { this.onResult({ ...generateSectionJob({ ...job, generator: this.generator }, this.getFallbackReader(job)), id: job.id }) }
        catch (error) { this.onResult({ id: job.id, key: job.key, revision: job.revision, lodStep: job.lodStep, error: error instanceof Error ? error.message : String(error) }) }
        this.fallbackBusy = false
        this.pump()
      }, 0)
      return
    }
    for (const worker of this.workers) {
      if (worker.__busy || this.queue.length === 0) continue
      const job = this.queue.shift()
      worker.__busy = job.id
      worker.__job = job
      this.pending.set(job.id, worker)
      try { worker.postMessage(job) }
      catch (error) { this.fail(error instanceof Error ? error.message : String(error)); return }
    }
  }

  finish(data) {
    const worker = this.pending.get(data.id)
    if (worker) { worker.__busy = 0; worker.__job = null; this.pending.delete(data.id) }
    if (!this.disposed) this.onResult(data)
    this.pump()
  }

  fail(message) {
    if (this.disposed) return
    this.onError(new Error(message))
    for (const worker of this.workers) worker.terminate()
    this.workers = []
    const waiting = [...this.pending.values()].map((worker) => worker.__job).filter(Boolean)
    this.pending.clear()
    this.queue.unshift(...waiting)
    const jobs = this.queue.splice(0)
    for (const job of jobs) queueMicrotask(() => {
      if (this.disposed) return
      try { this.onResult({ ...generateSectionJob({ ...job, generator: this.generator }, this.getFallbackReader(job)), id: job.id }) }
      catch (error) { this.onResult({ id: job.id, key: job.key, revision: job.revision, lodStep: job.lodStep, error: error instanceof Error ? error.message : String(error) }) }
    })
  }

  dispose() {
    this.disposed = true
    for (const worker of this.workers) worker.terminate()
    this.workers.length = 0
    this.pending.clear()
    this.queue.length = 0
  }
}
