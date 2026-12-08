/** Read browser capabilities once during engine initialization. */
export function detectCapabilities(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' })
  if (!gl) throw new Error('WebGL 2 is unavailable. Enable hardware acceleration or use a supported browser.')
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  return Object.freeze({
    webgl2: true,
    gpuTimer: Boolean(timer),
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    maxVertexAttributes: gl.getParameter(gl.MAX_VERTEX_ATTRIBS),
    renderer: gl.getParameter(gl.RENDERER),
    vendor: gl.getParameter(gl.VENDOR),
    hardwareConcurrency: navigator.hardwareConcurrency || 2,
    deviceMemory: navigator.deviceMemory ?? null,
  })
}
