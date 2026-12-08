import { Color, Matrix4, OrthographicCamera, Vector2, Vector3 } from './Math.js'
export { Color, Matrix4, OrthographicCamera, Vector2, Vector3 } from './Math.js'
export { PerspectiveCamera } from './Math.js'

export const RGBAFormat = 'rgba'
export const UnsignedByteType = 'ubyte'
export const UnsignedIntType = 'uint'
export const HalfFloatType = 'half'
export const LinearFilter = 'linear'
export const NearestFilter = 'nearest'
export const LinearMipmapLinearFilter = 'linear-mipmap-linear'
export const RepeatWrapping = 'repeat'
export const ClampToEdgeWrapping = 'clamp'
export const SRGBColorSpace = 'srgb'
export const LinearSRGBColorSpace = 'linear-srgb'
export const NoColorSpace = 'none'
export const FrontSide = 'front'
export const BackSide = 'back'
export const DoubleSide = 'double'
export const PCFShadowMap = 'pcf'

export class BufferAttribute {
  constructor(array, itemSize, normalized = false) { this.array=array;this.itemSize=itemSize;this.normalized=normalized;this.count=array.length/itemSize;this.needsUpdate=false }
}

export class BufferGeometry {
  constructor() { this.attributes={};this.index=null;this.boundingSphere=null;this.disposed=false }
  setAttribute(name,attribute){this.attributes[name]=attribute;return this}
  getAttribute(name){return this.attributes[name]}
  setIndex(attribute){this.index=attribute instanceof BufferAttribute?attribute:new BufferAttribute(attribute,1);return this}
  computeVertexNormals(){
    const position=this.attributes.position?.array,indices=this.index?.array
    if(!position||!indices)return this
    const normals=new Float32Array(position.length)
    for(let i=0;i<indices.length;i+=3){
      const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3
      const abx=position[b]-position[a],aby=position[b+1]-position[a+1],abz=position[b+2]-position[a+2]
      const acx=position[c]-position[a],acy=position[c+1]-position[a+1],acz=position[c+2]-position[a+2]
      const nx=aby*acz-abz*acy,ny=abz*acx-abx*acz,nz=abx*acy-aby*acx
      for(const offset of [a,b,c]){normals[offset]+=nx;normals[offset+1]+=ny;normals[offset+2]+=nz}
    }
    for(let i=0;i<normals.length;i+=3){const length=Math.hypot(normals[i],normals[i+1],normals[i+2])||1;normals[i]/=length;normals[i+1]/=length;normals[i+2]/=length}
    this.attributes.normal=new BufferAttribute(normals,3)
    return this
  }
  computeBoundingSphere(){
    const position=this.attributes.position?.array
    if(!position?.length){this.boundingSphere={center:new Vector3(),radius:0};return this}
    const center=new Vector3()
    for(let i=0;i<position.length;i+=3)center.add(new Vector3(position[i],position[i+1],position[i+2]))
    center.multiplyScalar(3/position.length)
    let radiusSq=0
    for(let i=0;i<position.length;i+=3)radiusSq=Math.max(radiusSq,(position[i]-center.x)**2+(position[i+1]-center.y)**2+(position[i+2]-center.z)**2)
    this.boundingSphere={center,radius:Math.sqrt(radiusSq)}
    return this
  }
  dispose(){this.disposed=true}
}

export class PlaneGeometry extends BufferGeometry {
  constructor(width=1,height=1){
    super()
    const x=width/2,y=height/2
    this.setAttribute('position',new BufferAttribute(new Float32Array([-x,y,0,-x,-y,0,x,y,0,x,-y,0]),3))
    this.setAttribute('uv',new BufferAttribute(new Float32Array([0,1,0,0,1,1,1,0]),2))
    this.setIndex(new Uint16Array([0,1,2,2,1,3]))
    this.computeVertexNormals();this.computeBoundingSphere()
  }
}

export class Object3D {
  constructor(){this.children=[];this.parent=null;this.position=new Vector3();this.visible=true;this.renderOrder=0;this.frustumCulled=true;this.name='';this.matrixWorld=new Matrix4()}
  add(object){if(object.parent)object.parent.remove(object);object.parent=this;this.children.push(object);return this}
  remove(object){const index=this.children.indexOf(object);if(index>=0){this.children.splice(index,1);object.parent=null}return this}
  traverse(callback){callback(this);for(const child of this.children)child.traverse?child.traverse(callback):callback(child)}
  clear(){for(const child of [...this.children])this.remove(child);return this}
}

export class Scene extends Object3D {
  constructor(){super();this.background=null;this.fog=null;this.isScene=true}
}

export class Fog {
  constructor(color,near,far){this.color=color;this.near=near;this.far=far}
}

export class Mesh extends Object3D {
  constructor(geometry,material){super();this.geometry=geometry;this.material=material;this.isMesh=true;this.castShadow=false;this.receiveShadow=false}
}

export class BatchedMesh extends Object3D {
  constructor(maxInstanceCount=1024,vertexCapacity=180000,indexCapacity=270000,material=null){
    super();this.isBatchedMesh=true;this.maxInstanceCount=maxInstanceCount;this.vertexCapacity=vertexCapacity;this.indexCapacity=indexCapacity;this.material=material
    this.geometries=new Map();this.instances=new Map();this.nextGeometryId=1;this.nextInstanceId=1;this.dataVersion=0;this.cachedDrawData=null;this.cachedDrawVersion=-1;this.castShadow=false;this.receiveShadow=false
  }
  get instanceCount() { return this.instances.size }
  get unusedVertexCount(){let used=0;for(const geometry of this.geometries.values())used+=geometry.getAttribute('position')?.count??0;return Math.max(0,this.vertexCapacity-used)}
  get unusedIndexCount(){let used=0;for(const geometry of this.geometries.values())used+=geometry.index?.count??0;return Math.max(0,this.indexCapacity-used)}
  addGeometry(geometry){const id=this.nextGeometryId++;this.geometries.set(id,geometry);this.dataVersion++;return id}
  addInstance(geometryId){if(!this.geometries.has(geometryId))throw new RangeError('Unknown batch geometry');const id=this.nextInstanceId++;this.instances.set(id,{geometryId,matrix:new Matrix4(),visible:true});this.dataVersion++;return id}
  setMatrixAt(instanceId,matrix){const instance=this.instances.get(instanceId);if(instance){instance.matrix.copy(matrix);this.dataVersion++}}
  setVisibleAt(instanceId,visible){const instance=this.instances.get(instanceId);if(instance&&instance.visible!==Boolean(visible)){instance.visible=Boolean(visible);this.dataVersion++}}
  deleteGeometry(geometryId){if(this.geometries.delete(geometryId)){for(const [id,instance] of this.instances)if(instance.geometryId===geometryId)this.instances.delete(id);this.dataVersion++}}
  setGeometrySize(vertexCapacity,indexCapacity){this.vertexCapacity=vertexCapacity;this.indexCapacity=indexCapacity;this.dataVersion++}
  optimize(){return this}
  getDrawData(){
    if(this.cachedDrawVersion===this.dataVersion)return this.cachedDrawData
    const visible=[];let vertexCount=0,indexCount=0
    for(const instance of this.instances.values()){const geometry=this.geometries.get(instance.geometryId);if(!instance.visible||!geometry)continue;visible.push([geometry,instance.matrix]);vertexCount+=geometry.getAttribute('position')?.count??0;indexCount+=geometry.index?.count??0}
    const positions=new Float32Array(vertexCount*3),normals=new Float32Array(vertexCount*3),uvs=new Float32Array(vertexCount*2),tiles=new Float32Array(vertexCount),lodLevels=new Float32Array(vertexCount)
    const IndexArray=vertexCount>65535?Uint32Array:Uint16Array,indices=new IndexArray(indexCount)
    let vertexOffset=0,indexOffset=0
    for(const [geometry,matrix] of visible){
      const position=geometry.getAttribute('position')?.array??[],normal=geometry.getAttribute('normal')?.array??[],uv=geometry.getAttribute('uv')?.array??[],tile=geometry.getAttribute('tile')?.array??geometry.getAttribute('aLayer')?.array??[],lod=geometry.getAttribute('lodLevel')?.array??[],index=geometry.index?.array??[]
      const e=matrix.elements
      for(let i=0;i<position.length;i+=3){const x=position[i],y=position[i+1],z=position[i+2];positions[vertexOffset*3+i]=(e[0]*x+e[4]*y+e[8]*z+e[12]);positions[vertexOffset*3+i+1]=(e[1]*x+e[5]*y+e[9]*z+e[13]);positions[vertexOffset*3+i+2]=(e[2]*x+e[6]*y+e[10]*z+e[14])}
      normals.set(normal,vertexOffset*3);uvs.set(uv,vertexOffset*2);tiles.set(tile,vertexOffset);lodLevels.set(lod,vertexOffset)
      for(let i=0;i<index.length;i++)indices[indexOffset+i]=index[i]+vertexOffset
      vertexOffset+=position.length/3;indexOffset+=index.length
    }
    this.cachedDrawData={positions,normals,uvs,tiles,lodLevels,indices,indexCount}
    this.cachedDrawVersion=this.dataVersion
    return this.cachedDrawData
  }
  dispose(){this.geometries.clear();this.instances.clear();this.dataVersion++}
}

export class ShaderMaterial {
  constructor(options={}){
    Object.assign(this,{uniforms:{},vertexShader:'',fragmentShader:'',defines:{},transparent:false,depthTest:true,depthWrite:true,side:FrontSide,wireframe:false,toneMapped:true,lights:false},options)
    this.disposed=false
  }
  dispose(){this.disposed=true}
}

class Texture {
  constructor(image=null){this.image=image;this.format=RGBAFormat;this.type=UnsignedByteType;this.wrapS=ClampToEdgeWrapping;this.wrapT=ClampToEdgeWrapping;this.wrapR=ClampToEdgeWrapping;this.minFilter=LinearFilter;this.magFilter=LinearFilter;this.colorSpace=NoColorSpace;this.generateMipmaps=false;this.unpackAlignment=4;this.anisotropy=1;this.isTexture=true;this.disposed=false;this.version=0;this._needsUpdate=false;this.gpuTexture=null}
  get needsUpdate(){return this._needsUpdate}
  set needsUpdate(value){this._needsUpdate=Boolean(value);if(value)this.version++}
  dispose(){this.disposed=true;this.gpuTexture=null}
}

export class DataArrayTexture extends Texture {
  constructor(data,width,height,depth){super({data,width,height,depth});this.isDataArrayTexture=true;this.generateMipmaps=false;this.unpackAlignment=1}
}
export class Data3DTexture extends Texture {
  constructor(data,width,height,depth){super({data,width,height,depth});this.isData3DTexture=true;this.unpackAlignment=1}
}
export class DataTexture extends Texture {
  constructor(data,width,height,format=RGBAFormat,type=UnsignedByteType){super({data,width,height});this.format=format;this.type=type;this.isDataTexture=true}
}
export class DepthTexture extends Texture {
  constructor(width=1,height=1){super({width,height});this.type=UnsignedIntType;this.format='depth';this.isDepthTexture=true}
}

export class WebGLRenderTarget {
  constructor(width=1,height=1,options={}){
    this.width=width;this.height=height;this.options={...options};this.texture=new Texture({width,height});this.texture.minFilter=options.minFilter??LinearFilter;this.texture.magFilter=options.magFilter??LinearFilter;this.texture.type=options.type??UnsignedByteType;this.texture.format=options.format??RGBAFormat
    this.depthTexture=options.depthTexture??null;this.depthBuffer=options.depthBuffer!==false;this.stencilBuffer=Boolean(options.stencilBuffer);this.framebuffer=null;this.disposed=false
  }
  setSize(width,height){if(width===this.width&&height===this.height)return;this.width=width;this.height=height;this.texture.image.width=width;this.texture.image.height=height;this.texture.version++;if(this.depthTexture){this.depthTexture.image.width=width;this.depthTexture.image.height=height;this.depthTexture.version++}this.disposed=false}
  dispose(){this.disposed=true;this.framebuffer=null;this.texture.dispose();this.depthTexture?.dispose()}
}

export class DirectionalLight {
  constructor(color=0xffffff,intensity=1){this.color=color?.isColor?color.clone():new Color(color);this.intensity=intensity;this.position=new Vector3(0,1,0);this.target=new Object3D();this.castShadow=false;this.shadow={mapSize:new Vector2(512,512),camera:new OrthographicCamera(-5,5,5,-5,0.5,500),bias:0,normalBias:0,radius:1,autoUpdate:true,needsUpdate:true,map:null,matrix:new Matrix4()};this.isDirectionalLight=true}
}

export class HemisphereLight {
  constructor(skyColor=0xffffff,groundColor=0x444444,intensity=1){this.color=skyColor?.isColor?skyColor.clone():new Color(skyColor);this.groundColor=groundColor?.isColor?groundColor.clone():new Color(groundColor);this.intensity=intensity;this.isHemisphereLight=true}
}

export const UniformsLib={lights:{}}
export const UniformsUtils={clone(uniforms){const result={};for(const [name,uniform] of Object.entries(uniforms)){const value=uniform.value;result[name]={...uniform,value:value?.clone?value.clone():value}}return result}}
