import Dexie from 'dexie'

export class Database extends Dexie {
  constructor(name) {
    super(name)
    this.version(1).stores({
      worlds: 'id, seed, updatedAt',
      settings: 'key',
      metadata: 'key',
    })
  }
}
