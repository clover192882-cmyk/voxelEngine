/** Fixed-step clock with bounded catch-up work and render interpolation. */
export class Clock {
  constructor({ step = 1 / 60, maxDelta = 0.1, maxSteps = 5 } = {}) {
    this.step = step
    this.maxDelta = maxDelta
    this.maxSteps = maxSteps
    this.last = 0
    this.accumulator = 0
    this.elapsed = 0
    this.delta = 0
  }

  reset(now = performance.now()) {
    this.last = now
    this.accumulator = 0
  }

  tick(now = performance.now(), update = () => {}) {
    if (this.last === 0) this.reset(now)
    this.delta = Math.min(Math.max(0, (now - this.last) / 1000), this.maxDelta)
    this.last = now
    this.accumulator += this.delta
    let steps = 0
    while (this.accumulator >= this.step && steps < this.maxSteps) {
      update(this.step)
      this.accumulator -= this.step
      steps++
    }
    if (steps === this.maxSteps && this.accumulator > this.step) this.accumulator = this.step
    this.elapsed += this.delta
    return { delta: this.delta, steps, alpha: this.accumulator / this.step, elapsed: this.elapsed }
  }
}
