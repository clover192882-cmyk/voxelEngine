export class WorldRepository {
  constructor(database, worldId = 'sandbox') {
    this.database = database
    this.worldId = worldId
  }

  async load() {
    const record = await this.database.worlds.get(this.worldId)
    return record ?? null
  }

  async save(seed, edits, generatorId, generatorVersion) {
    await this.database.worlds.put({ id: this.worldId, seed, edits, generatorId, generatorVersion, updatedAt: Date.now() })
  }
}
