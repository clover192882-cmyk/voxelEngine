/** Binary min-heap; lower priority values are processed first. */
export class PriorityQueue {
  constructor() { this.items = [] }
  get size() { return this.items.length }
  clear() { this.items.length = 0 }
  push(item) {
    const a = this.items
    a.push(item)
    let i = a.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (a[p].priority <= item.priority) break
      a[i] = a[p]
      i = p
    }
    a[i] = item
  }
  pop() {
    const a = this.items
    if (!a.length) return undefined
    const first = a[0], tail = a.pop()
    if (a.length) {
      let i = 0
      while (true) {
        const left = i * 2 + 1, right = left + 1
        if (left >= a.length) break
        const child = right < a.length && a[right].priority < a[left].priority ? right : left
        if (a[child].priority >= tail.priority) break
        a[i] = a[child]
        i = child
      }
      a[i] = tail
    }
    return first
  }
}
