/** Small explicit-context plugin lifecycle; plugins register before engine initialization. */
export class PluginManager {
  constructor(engine) {
    this.engine = engine
    this.plugins = []
    this.names = new Set()
    this.active = []
    this.initialized = false
  }

  register(plugin) {
    if (this.initialized) throw new Error('Plugins must be registered before engine initialization')
    if (!plugin || typeof plugin.name !== 'string' || !plugin.name) throw new TypeError('A plugin needs a stable name')
    if (this.names.has(plugin.name)) throw new Error(`Plugin already registered: ${plugin.name}`)
    this.names.add(plugin.name)
    this.plugins.push(plugin)
    plugin.register?.(this.engine)
    return this.engine
  }

  async initialize() {
    if (this.initialized) return
    for (const plugin of this.plugins) {
      this.active.push(plugin)
      await plugin.initialize?.(this.engine)
    }
    this.initialized = true
  }

  update(dt) { for (const plugin of this.plugins) plugin.update?.(dt, this.engine) }

  async dispose() {
    for (const plugin of [...this.active].reverse()) await plugin.dispose?.(this.engine)
    this.active.length = 0
    this.initialized = false
  }
}
