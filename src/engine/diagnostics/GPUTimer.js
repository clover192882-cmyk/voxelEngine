/** Non-blocking EXT_disjoint_timer_query_webgl2 measurements. */
export class GPUTimer {
  constructor(gl) {
    this.gl = gl
    this.extension = gl.getExtension('EXT_disjoint_timer_query_webgl2')
    this.pending = []
    this.current = null
    this.disposed = false
    this.dropped = 0
  }

  poll() {
    if (!this.extension || this.disposed || this.pending.length === 0) return null
    if (this.gl.isContextLost()) { this.pending.length = 0; this.current = null; return null }
    if (this.gl.getParameter(this.extension.GPU_DISJOINT_EXT)) {
      for (const query of this.pending) this.gl.deleteQuery(query)
      this.pending.length = 0
      this.dropped++
      return null
    }
    const query = this.pending[0]
    if (!this.gl.getQueryParameter(query, this.gl.QUERY_RESULT_AVAILABLE)) return null
    const nanoseconds = this.gl.getQueryParameter(query, this.gl.QUERY_RESULT)
    this.pending.shift()
    this.gl.deleteQuery(query)
    return nanoseconds / 1e6
  }

  begin() {
    if (!this.extension || this.disposed || this.current || this.pending.length >= 4 || this.gl.isContextLost()) return
    this.current = this.gl.createQuery()
    if (this.current) this.gl.beginQuery(this.extension.TIME_ELAPSED_EXT, this.current)
  }

  end() {
    if (!this.current || this.disposed) return
    if (this.gl.isContextLost()) { this.current = null; return }
    this.gl.endQuery(this.extension.TIME_ELAPSED_EXT)
    this.pending.push(this.current)
    this.current = null
  }

  dispose() {
    this.disposed = true
    if (this.current && !this.gl.isContextLost()) {
      try { this.gl.endQuery(this.extension.TIME_ELAPSED_EXT) } catch {}
      this.gl.deleteQuery(this.current)
    }
    for (const query of this.pending) this.gl.deleteQuery(query)
    this.pending.length = 0
    this.current = null
  }

  getStats() {
    return { available: Boolean(this.extension), pendingQueries: this.pending.length + Number(Boolean(this.current)), droppedQueries: this.dropped }
  }
}
