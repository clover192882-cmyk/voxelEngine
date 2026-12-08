/** Small event bus with explicit listener cleanup. */
export class EventBus {
  #listeners = new Map()

  on(type, listener) {
    const listeners = this.#listeners.get(type) ?? new Set()
    listeners.add(listener)
    this.#listeners.set(type, listeners)
    return () => this.off(type, listener)
  }

  off(type, listener) {
    const listeners = this.#listeners.get(type)
    listeners?.delete(listener)
    if (listeners?.size === 0) this.#listeners.delete(type)
  }

  emit(type, detail) {
    for (const listener of this.#listeners.get(type) ?? []) listener(detail)
  }

  clear() { this.#listeners.clear() }
}
