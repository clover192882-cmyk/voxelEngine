import { Color, Matrix3, Matrix4, Vector2, Vector3 } from './Math.js'
import { BackSide, ClampToEdgeWrapping, DepthTexture, DoubleSide, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, NearestFilter, RepeatWrapping, SRGBColorSpace, UnsignedByteType, UnsignedIntType, WebGLRenderTarget } from './Resources.js'

const VERTEX = 0x8b31, FRAGMENT = 0x8b30
const SHADOW_VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec3 position;
uniform mat4 uLightMVP;
void main(){gl_Position=uLightMVP*vec4(position,1.0);}`
const SHADOW_FRAGMENT = `#version 300 es
precision highp float;
out vec4 shadowColor;
void main(){shadowColor=vec4(1.0);}`

function translateShader(source, stage) {
  let code = source
    .replace(/#include\s+<batching_pars_vertex>/g, '')
    .replace(/#include\s+<batching_vertex>/g, '')
    .replace(/#include\s+<shadowmap_pars_vertex>/g, '')
    .replace(/#include\s+<shadowmap_vertex>/g, '')
    .replace(/#include\s+<shadowmap_pars_fragment>/g, '')
    .replace(/#include\s+<shadowmask_pars_fragment>/g, '')
    .replace(/#include\s+<lights_pars_begin>/g, '')
    .replace(/#include\s+<common>/g, '#define PI 3.141592653589793')
    .replace(/#include\s+<tonemapping_fragment>/g, '')
    .replace(/#include\s+<colorspace_fragment>/g, 'engineFragColor.rgb = mix(engineFragColor.rgb * 12.92, 1.055 * pow(max(engineFragColor.rgb, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), engineFragColor.rgb));')
  code = code.replace(/#include\s+<[^>]+>/g, '')
  code = code.replace(/\battribute\b/g, 'in').replace(/\bvarying\b/g, stage === VERTEX ? 'out' : 'in').replace(/\btexture2D\b/g, 'texture').replace(/\btextureCube\b/g, 'texture')
  if (stage === FRAGMENT) code = code.replace(/\bgl_FragColor\b/g, 'engineFragColor').replace(/precision\s+\w+\s+float\s*;/, (p) => p)
  const precision = stage === FRAGMENT ? 'precision highp float;\nprecision highp int;\nout vec4 engineFragColor;\n' : 'precision highp float;\nprecision highp int;\n'
  const inputs = stage === VERTEX ? `
in vec2 uv;
in vec3 position;
in vec3 normal;
uniform mat3 normalMatrix;
uniform mat4 projectionMatrix, modelMatrix, viewMatrix, modelViewMatrix;
` : ''
  return `#version 300 es\n${precision}precision highp sampler2DArray;\nprecision highp sampler3D;\n${inputs}${code}`
}

export class WebGLRenderer {
  constructor({ canvas, antialias = false, alpha = false, powerPreference = 'high-performance' }) {
    this.domElement = canvas
    this.gl = canvas.getContext('webgl2', { antialias, alpha, powerPreference, depth: true, stencil: false, premultipliedAlpha: false })
    if (!this.gl) throw new Error('This engine requires WebGL2 support')
    this.shadowMap = { enabled: false, type: 'pcf' }
    this.pixelRatio = 1; this.width = 1; this.height = 1; this.target = null; this.clearAlpha = 1
    this.programs = new WeakMap(); this.geometryBuffers = new WeakMap(); this.textureHandles = new WeakMap(); this.renderTargetHandles = new WeakMap()
    this.extensions = { has: (name) => Boolean(this.gl.getExtension(name)), get: (name) => this.gl.getExtension(name) }
    this.capabilities = { getMaxAnisotropy: () => { const ext = this.extensions.get('EXT_texture_filter_anisotropic'); return ext ? this.gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : 1 } }
    this.info = { render: { calls: 0, triangles: 0 } }
    this.gl.enable(this.gl.DEPTH_TEST); this.gl.depthFunc(this.gl.LEQUAL); this.gl.disable(this.gl.CULL_FACE)
  }
  getContext() { return this.gl }
  setPixelRatio(value) { this.pixelRatio = value }
  setSize(width, height, updateStyle = true) { this.width = width; this.height = height; const w = Math.max(1, Math.round(width * this.pixelRatio)), h = Math.max(1, Math.round(height * this.pixelRatio)); this.domElement.width = w; this.domElement.height = h; if (updateStyle) { this.domElement.style.width = `${width}px`; this.domElement.style.height = `${height}px` } this.gl.viewport(0, 0, w, h) }
  getSize(target = new Vector2()) { return target.set(this.width, this.height) }
  getDrawingBufferSize(target = new Vector2()) { return target.set(this.domElement.width, this.domElement.height) }
  setClearAlpha(alpha) { const previous = this.clearAlpha; this.clearAlpha = alpha; return previous }
  getClearAlpha() { return this.clearAlpha }
  setRenderTarget(target) { this.target = target; const gl = this.gl; if (!target) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.domElement.width, this.domElement.height); return } const handle = this._target(target); gl.bindFramebuffer(gl.FRAMEBUFFER, handle.framebuffer); gl.viewport(0, 0, target.width, target.height) }
  clear(color = true, depth = true, stencil = true) { const gl = this.gl; let mask = 0; if (color) { gl.clearColor(0, 0, 0, this.clearAlpha); mask |= gl.COLOR_BUFFER_BIT } if (depth) { gl.depthMask(true); mask |= gl.DEPTH_BUFFER_BIT } if (stencil) mask |= gl.STENCIL_BUFFER_BIT; gl.clear(mask) }
  _target(target) {
    let value = this.renderTargetHandles.get(target)
    if (value && !target.disposed && value.width === target.width && value.height === target.height) return value
    if (value) { this.gl.deleteFramebuffer(value.framebuffer); if (value.depth && !target.depthTexture) this.gl.deleteRenderbuffer(value.depth); this.renderTargetHandles.delete(target) }
    const gl = this.gl, framebuffer = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    const color = this._texture(target.texture, gl.TEXTURE_2D); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0)
    let depth = null
    if (target.depthTexture) { depth = this._texture(target.depthTexture, gl.TEXTURE_2D); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0) }
    else if (target.depthBuffer) { depth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, target.width, target.height); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth) }
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER)
    if (status !== gl.FRAMEBUFFER_COMPLETE) console.warn(`WebGL render target incomplete: 0x${status.toString(16)}`)
    value = { framebuffer, depth, width: target.width, height: target.height }; this.renderTargetHandles.set(target, value); target.disposed = false
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target === target ? framebuffer : null)
    return value
  }
  _texture(texture, requestedTarget = null) {
    const gl = this.gl, target = requestedTarget ?? (texture.isDataArrayTexture ? gl.TEXTURE_2D_ARRAY : texture.isData3DTexture ? gl.TEXTURE_3D : gl.TEXTURE_2D)
    let handle = this.textureHandles.get(texture)
    if (!handle) { handle = gl.createTexture(); this.textureHandles.set(texture, handle); texture.gpuTexture = handle; texture._uploadedVersion = -1 }
    gl.bindTexture(target, handle)
    if (texture.isDepthTexture) {
      if (texture._uploadedVersion !== texture.version) { gl.texImage2D(target, 0, gl.DEPTH_COMPONENT24, texture.image.width, texture.image.height, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null); texture._uploadedVersion = texture.version }
      gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.NEAREST); gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.NONE); return handle
    }
    if ((texture.needsUpdate || requestedTarget) && texture._uploadedVersion !== texture.version) {
      const image = texture.image, format = texture.format === 'depth' ? gl.DEPTH_COMPONENT : gl.RGBA, type = texture.type === HalfFloatType ? gl.HALF_FLOAT : texture.type === UnsignedIntType ? gl.UNSIGNED_INT : gl.UNSIGNED_BYTE
      const internal = texture.format === 'depth' ? gl.DEPTH_COMPONENT24 : (texture.colorSpace === SRGBColorSpace && type === gl.UNSIGNED_BYTE ? gl.SRGB8_ALPHA8 : type === gl.HALF_FLOAT ? gl.RGBA16F : gl.RGBA8)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, texture.unpackAlignment ?? 4)
      if (texture.isDataArrayTexture || texture.isData3DTexture) gl.texImage3D(target, 0, internal, image.width, image.height, image.depth, 0, format, type, image.data)
      else if (image.data) gl.texImage2D(target, 0, internal, image.width, image.height, 0, format, type, image.data)
      else if (image.width && image.height && !image.close) gl.texImage2D(target, 0, internal, image.width, image.height, 0, format, type, null)
      else gl.texImage2D(target, 0, internal, format, type, image)
      if (texture.generateMipmaps) gl.generateMipmap(target)
      texture._uploadedVersion = texture.version
    }
    const filtering = (filter) => filter === NearestFilter ? gl.NEAREST : filter === LinearMipmapLinearFilter ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filtering(texture.minFilter)); gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, texture.magFilter === NearestFilter ? gl.NEAREST : gl.LINEAR)
    const wrap = (value) => value === RepeatWrapping ? gl.REPEAT : gl.CLAMP_TO_EDGE
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap(texture.wrapS)); gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap(texture.wrapT)); if (target !== gl.TEXTURE_2D) gl.texParameteri(target, gl.TEXTURE_WRAP_R, wrap(texture.wrapR))
    const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic'); if (anisotropy && texture.anisotropy > 1) gl.texParameterf(target, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, texture.anisotropy)
    return handle
  }
  _program(material) {
    let record = this.programs.get(material)
    if (record) return record
    const gl = this.gl
    const compile = (type, source) => { const shader = gl.createShader(type); gl.shaderSource(shader, translateShader(source, type)); gl.compileShader(shader); if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { const error = gl.getShaderInfoLog(shader); gl.deleteShader(shader); throw new Error(`Shader compile failed: ${error}`) } return shader }
    const program = gl.createProgram(); gl.attachShader(program, compile(VERTEX, material.vertexShader)); gl.attachShader(program, compile(FRAGMENT, material.fragmentShader))
    for (const name of ['position','normal','uv','tile','aLayer','lodLevel']) gl.bindAttribLocation(program, ({position:0,normal:1,uv:2,tile:3,aLayer:3,lodLevel:4})[name], name)
    gl.linkProgram(program); if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Shader link failed: ${gl.getProgramInfoLog(program)}`)
    const uniforms = new Map(); const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); for (let i=0;i<count;i++){const info=gl.getActiveUniform(program,i);uniforms.set(info.name.replace(/\[0\]$/,''),{location:gl.getUniformLocation(program,info.name),type:info.type,size:info.size})}
    record = { program, uniforms }; this.programs.set(material, record); return record
  }
  _buffer(geometry, arrays = null, version = null) {
    let entry = this.geometryBuffers.get(geometry)
    if (!entry) { entry = { vao:this.gl.createVertexArray(),buffers:new Map(),version:-1 }; this.geometryBuffers.set(geometry,entry) }
    if (version !== null && entry.version === version) return entry
    const gl=this.gl;gl.bindVertexArray(entry.vao)
    // Both terrain shaders read the tile stream from attribute location 3.
    const attributes = arrays ? {
      position: arrays.positions,
      normal: arrays.normals,
      uv: arrays.uvs,
      tile: arrays.tiles,
      lodLevel: arrays.lodLevels,
    } : Object.fromEntries(Object.entries(geometry.attributes).map(([name,attribute])=>[name,attribute.array]))
    const locations={position:0,normal:1,uv:2,tile:3,aLayer:3,lodLevel:4}
    for(const [name,array] of Object.entries(attributes)){if(!array||locations[name]===undefined)continue;let buffer=entry.buffers.get(name);if(!buffer){buffer=gl.createBuffer();entry.buffers.set(name,buffer)}gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,array,gl.DYNAMIC_DRAW);const size=name==='uv'?2:(name==='position'||name==='normal'?3:1);gl.enableVertexAttribArray(locations[name]);gl.vertexAttribPointer(locations[name],size,gl.FLOAT,false,0,0)}
    const indexArray=arrays?.indices??geometry.index?.array
    if(indexArray){let buffer=entry.buffers.get('index');if(!buffer){buffer=gl.createBuffer();entry.buffers.set('index',buffer)}gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indexArray,gl.DYNAMIC_DRAW)}
    entry.indexCount=indexArray?.length??0;entry.indexType=indexArray instanceof Uint32Array?gl.UNSIGNED_INT:gl.UNSIGNED_SHORT;entry.version=version;gl.bindVertexArray(null);return entry
  }
  _setUniform(record,name,value,textureUnit) {
    const gl=this.gl,uniform=record.uniforms.get(name),location=uniform?.location;if(!uniform||location===null||value===null||value===undefined)return textureUnit
    if(value?.isTexture){const target=value.isDataArrayTexture?gl.TEXTURE_2D_ARRAY:value.isData3DTexture?gl.TEXTURE_3D:gl.TEXTURE_2D;gl.activeTexture(gl.TEXTURE0+textureUnit);gl.bindTexture(target,this._texture(value,target));gl.uniform1i(location,textureUnit);return textureUnit+1}
    if(value instanceof Matrix4){gl.uniformMatrix4fv(location,false,value.elements);return textureUnit}
    if(value instanceof Matrix3){gl.uniformMatrix3fv(location,false,value.elements);return textureUnit}
    if(value instanceof Color){gl.uniform3f(location,value.r,value.g,value.b);return textureUnit}
    if(value instanceof Vector2){gl.uniform2f(location,value.x,value.y);return textureUnit}
    if(value instanceof Vector3){gl.uniform3f(location,value.x,value.y,value.z);return textureUnit}
    if(typeof value==='boolean'||[gl.INT,gl.BOOL,gl.SAMPLER_2D,gl.SAMPLER_2D_ARRAY,gl.SAMPLER_3D].includes(uniform.type)){gl.uniform1i(location,Number(value));return textureUnit}
    if(typeof value==='number'){gl.uniform1f(location,value);return textureUnit}
    if(ArrayBuffer.isView(value)||Array.isArray(value)){if(uniform.type===gl.FLOAT_VEC2)gl.uniform2fv(location,value);else if(uniform.type===gl.FLOAT_VEC3)gl.uniform3fv(location,value);else if(uniform.type===gl.FLOAT_VEC4)gl.uniform4fv(location,value);else if(uniform.type===gl.FLOAT_MAT3)gl.uniformMatrix3fv(location,false,value);else if(uniform.type===gl.FLOAT_MAT4)gl.uniformMatrix4fv(location,false,value);else if(uniform.type===gl.INT||uniform.type===gl.BOOL)gl.uniform1iv(location,value);else gl.uniform1fv(location,value)}
    return textureUnit
  }
  _draw(object,camera) {
    const gl=this.gl,material=object.material;if(!material||material.disposed)return
    const record=this._program(material);gl.useProgram(record.program)
    gl.depthMask(material.depthWrite!==false);if(material.depthTest===false)gl.disable(gl.DEPTH_TEST);else gl.enable(gl.DEPTH_TEST)
    if(material.transparent){gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA)}else gl.disable(gl.BLEND)
    if(material.side===DoubleSide)gl.disable(gl.CULL_FACE);else{gl.enable(gl.CULL_FACE);gl.cullFace(material.side===BackSide?gl.FRONT:gl.BACK);gl.frontFace(gl.CCW)}
    const world=object.matrixWorld??new Matrix4(),view=camera.matrixWorldInverse,modelView=new Matrix4().multiplyMatrices(view,world),normal=new Matrix3().getNormalMatrix(modelView),projection=camera.projectionMatrix
    let unit=0
    this._setUniform(record,'viewMatrix',view,unit)
    for(const [name,value] of Object.entries(material.uniforms??{}))unit=this._setUniform(record,name,value?.value,unit)
    unit=this._setUniform(record,'projectionMatrix',projection,unit);unit=this._setUniform(record,'modelMatrix',world,unit);unit=this._setUniform(record,'modelViewMatrix',modelView,unit);unit=this._setUniform(record,'normalMatrix',normal,unit);unit=this._setUniform(record,'cameraPosition',camera.position,unit)
    let geometry=object.geometry,buffer
    if(object.isBatchedMesh){const data=object.getDrawData();if(!data.indexCount)return;buffer=this._buffer(object,data,object.dataVersion)}else if(geometry)buffer=this._buffer(geometry)
    if(!buffer)return
    gl.bindVertexArray(buffer.vao)
    if(buffer.indexCount){gl.drawElements(gl.TRIANGLES,buffer.indexCount,buffer.indexType,0);this.info.render.triangles+=buffer.indexCount/3}else{gl.drawArrays(gl.TRIANGLES,0,geometry?.getAttribute('position')?.count??0)}
    this.info.render.calls++;gl.bindVertexArray(null)
  }
  _renderShadow(scene, light) {
    const gl=this.gl, shadow=light.shadow, resolution=Math.max(1,shadow.mapSize.x|0)
    if(!shadow.map||shadow.map.width!==resolution||shadow.map.height!==resolution){shadow.map?.dispose();shadow.map=null}
    if(!shadow.map){
      shadow.map = new WebGLRenderTarget(resolution,resolution,{depthBuffer:true,depthTexture:new DepthTexture(resolution,resolution)})
      shadow.map.depthTexture.minFilter='nearest';shadow.map.depthTexture.magFilter='nearest'
    }
    const camera=shadow.camera
    camera.position.copy(light.position);camera.lookAt(light.target.position);camera.updateMatrixWorld();camera.updateProjectionMatrix()
    const bias=new Matrix4();bias.elements.set([0.5,0,0,0, 0,0.5,0,0, 0,0,0.5,0, 0.5,0.5,0.5,1])
    shadow.matrix.multiplyMatrices(bias,camera.projectionMatrix).multiply(camera.matrixWorldInverse)
    this.setRenderTarget(shadow.map);gl.clearColor(1,1,1,1);gl.enable(gl.DEPTH_TEST);gl.depthMask(true);gl.clearDepth(1);gl.colorMask(false,false,false,false);gl.clear(gl.DEPTH_BUFFER_BIT)
    if(!this.shadowProgram){const compile=(type,source)=>{const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error(`Shadow shader compile failed: ${gl.getShaderInfoLog(shader)}`);return shader};this.shadowProgram=gl.createProgram();gl.attachShader(this.shadowProgram,compile(VERTEX,SHADOW_VERTEX));gl.attachShader(this.shadowProgram,compile(FRAGMENT,SHADOW_FRAGMENT));gl.linkProgram(this.shadowProgram);if(!gl.getProgramParameter(this.shadowProgram,gl.LINK_STATUS))throw new Error(`Shadow shader link failed: ${gl.getProgramInfoLog(this.shadowProgram)}`);this.shadowMatrixLocation=gl.getUniformLocation(this.shadowProgram,'uLightMVP')}
    gl.useProgram(this.shadowProgram)
    const objects=[];scene.traverse((object)=>{if(object.visible&&object.castShadow&&object.isBatchedMesh)objects.push(object)})
    for(const object of objects){const data=object.getDrawData();if(!data.indexCount)continue;const buffer=this._buffer(object,data,object.dataVersion);gl.bindVertexArray(buffer.vao);gl.uniformMatrix4fv(this.shadowMatrixLocation,false,camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).elements);gl.drawElements(gl.TRIANGLES,buffer.indexCount,buffer.indexType,0)}
    gl.bindVertexArray(null);gl.colorMask(true,true,true,true);this.setRenderTarget(null);shadow.needsUpdate=false
    scene.traverse((object)=>{if(!object.isBatchedMesh||!object.material?.uniforms) return;const mapUniform=object.material.uniforms.uShadowMap,matrixUniform=object.material.uniforms.uShadowMatrix,enabledUniform=object.material.uniforms.uShadowEnabled;if(mapUniform)mapUniform.value=shadow.map.depthTexture;if(matrixUniform)matrixUniform.value.copy(shadow.matrix);if(enabledUniform)enabledUniform.value=1})
  }
  render(scene,camera){const gl=this.gl;camera.updateMatrixWorld?.();this.info.render.calls=0;this.info.render.triangles=0;if(!this.target){const shadowLight=scene.children.find((object)=>object.isDirectionalLight&&object.castShadow);if(this.shadowMap.enabled&&shadowLight&&(shadowLight.shadow.needsUpdate||!shadowLight.shadow.map))this._renderShadow(scene,shadowLight);const color=scene.background instanceof Color?scene.background:new Color(0);gl.clearColor(color.r,color.g,color.b,this.clearAlpha);gl.depthMask(true);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)}const objects=[];scene.traverse((object)=>{if(object.visible&&object.material)objects.push(object)});objects.sort((a,b)=>(a.renderOrder??0)-(b.renderOrder??0));for(const object of objects)this._draw(object,camera)}
  dispose(){const gl=this.gl;for(const value of this.textureHandles.values?.()??[])gl.deleteTexture(value);this.gl=null}
}
