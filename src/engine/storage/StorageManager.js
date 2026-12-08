import { Database } from './Database.js'
import { WorldRepository } from './WorldRepository.js'

export class StorageManager {
  constructor(config) {
    this.config = config
    this.enabled = config.enabled && typeof indexedDB !== 'undefined'
    this.database = null
    this.repository = null
    this.world = null
    this.lastError = null
  }

  async initialize() {
    if (!this.enabled) return false
    try {
      this.database = new Database(this.config.databaseName)
      await this.database.open()
      this.repository = new WorldRepository(this.database)
      return true
    } catch (error) {
      this.lastError = error
      this.enabled = false
      this.database?.close()
      return false
    }
  }

  async load() {
    if (!this.repository) return null
    try { return await this.repository.load() }
    catch (error) { this.lastError = error; return null }
  }

  attachWorld(world) { this.world = world }

  async save(
    seed = this.world?.seed,
    edits = this.world?.editSnapshot(),
    generatorId = this.world?.generatorId,
    generatorVersion = this.world?.generatorVersion,
  ) {
    if (!this.repository) return false
    if (!Number.isInteger(seed) || !Array.isArray(edits)) return false
    try { await this.repository.save(seed, edits, generatorId, generatorVersion); this.lastError = null; return true }
    catch (error) { this.lastError = error; return false }
  }

  async dispose() {
    await this.database?.close()
    this.database = null
    this.world = null
  }
}
