const radians = (degrees) => degrees * Math.PI / 180

export class Vector2 {
  constructor(x = 0, y = 0) { this.x = x; this.y = y }
  set(x, y) { this.x = x; this.y = y; return this }
  copy(value) { this.x = value.x; this.y = value.y; return this }
  clone() { return new Vector2(this.x, this.y) }
  toArray() { return [this.x, this.y] }
}

export class Vector3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this }
  setScalar(value) { return this.set(value, value, value) }
  copy(value) { this.x = value.x; this.y = value.y; this.z = value.z; return this }
  clone() { return new Vector3(this.x, this.y, this.z) }
  add(value) { this.x += value.x; this.y += value.y; this.z += value.z; return this }
  sub(value) { this.x -= value.x; this.y -= value.y; this.z -= value.z; return this }
  addScaledVector(value, scale) { this.x += value.x * scale; this.y += value.y * scale; this.z += value.z * scale; return this }
  multiplyScalar(scale) { this.x *= scale; this.y *= scale; this.z *= scale; return this }
  dot(value) { return this.x * value.x + this.y * value.y + this.z * value.z }
  cross(value) { return this.crossVectors(this, value) }
  crossVectors(a, b) {
    const x = a.y * b.z - a.z * b.y
    const y = a.z * b.x - a.x * b.z
    const z = a.x * b.y - a.y * b.x
    return this.set(x, y, z)
  }
  lengthSq() { return this.dot(this) }
  distanceToSquared(other) {
    return (this.x - other.x) ** 2 + (this.y - other.y) ** 2 + (this.z - other.z) ** 2
  }
  length() { return Math.sqrt(this.lengthSq()) }
  normalize() { const length = this.length(); return length > 0 ? this.multiplyScalar(1 / length) : this }
  toArray() { return [this.x, this.y, this.z] }
  fromArray(array, offset = 0) { return this.set(array[offset], array[offset + 1], array[offset + 2]) }
  applyMatrix4(matrix) {
    const e = matrix.elements, x = this.x, y = this.y, z = this.z
    const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15])
    return this.set(
      (e[0] * x + e[4] * y + e[8] * z + e[12]) * w,
      (e[1] * x + e[5] * y + e[9] * z + e[13]) * w,
      (e[2] * x + e[6] * y + e[10] * z + e[14]) * w,
    )
  }
  transformDirection(matrix) {
    const e = matrix.elements, x = this.x, y = this.y, z = this.z
    return this.set(e[0] * x + e[4] * y + e[8] * z, e[1] * x + e[5] * y + e[9] * z, e[2] * x + e[6] * y + e[10] * z).normalize()
  }
}

export class Color {
  constructor(value = 0xffffff) { this.r = 1; this.g = 1; this.b = 1; this.isColor = true; this.set(value) }
  set(value) {
    if (value instanceof Color) return this.copy(value)
    if (typeof value === 'string') {
      const hex = value.startsWith('#') ? Number.parseInt(value.slice(1), 16) : Number(value)
      return this.setHex(hex)
    }
    return this.setHex(Number(value))
  }
  setHex(hex) {
    const linear = (channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    this.r = linear(((hex >> 16) & 255) / 255)
    this.g = linear(((hex >> 8) & 255) / 255)
    this.b = linear((hex & 255) / 255)
    return this
  }
  setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this }
  copy(value) { this.r = value.r; this.g = value.g; this.b = value.b; return this }
  clone() { return new Color().copy(this) }
  toArray() { return [this.r, this.g, this.b] }
}

export class Matrix3 {
  constructor() { this.elements = new Float32Array(9); this.identity() }
  identity() { this.elements.set([1, 0, 0, 0, 1, 0, 0, 0, 1]); return this }
  getNormalMatrix(matrix) {
    const m = matrix.elements, a00 = m[0], a01 = m[4], a02 = m[8], a10 = m[1], a11 = m[5], a12 = m[9], a20 = m[2], a21 = m[6], a22 = m[10]
    const b01 = a22 * a11 - a12 * a21, b11 = -a22 * a10 + a12 * a20, b21 = a21 * a10 - a11 * a20
    const determinant = a00 * b01 + a01 * b11 + a02 * b21
    if (!determinant) return this.identity()
    const inv = 1 / determinant
    const e = this.elements
    // Inverse-transpose of the upper-left 3x3, stored column-major.
    e[0] = b01 * inv; e[1] = (-a22 * a01 + a02 * a21) * inv; e[2] = (a12 * a01 - a02 * a11) * inv
    e[3] = b11 * inv; e[4] = (a22 * a00 - a02 * a20) * inv; e[5] = (-a12 * a00 + a02 * a10) * inv
    e[6] = b21 * inv; e[7] = (-a21 * a00 + a01 * a20) * inv; e[8] = (a11 * a00 - a01 * a10) * inv
    return this
  }
}

export class Matrix4 {
  constructor() { this.elements = new Float32Array(16); this.identity() }
  identity() {
    this.elements.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
    return this
  }
  copy(matrix) { this.elements.set(matrix.elements); return this }
  clone() { return new Matrix4().copy(this) }
  multiply(matrix) { return this.multiplyMatrices(this, matrix) }
  premultiply(matrix) { return this.multiplyMatrices(matrix, this) }
  multiplyMatrices(a, b) {
    const ae = a.elements, be = b.elements, te = this.elements
    const a11 = ae[0], a12 = ae[4], a13 = ae[8], a14 = ae[12]
    const a21 = ae[1], a22 = ae[5], a23 = ae[9], a24 = ae[13]
    const a31 = ae[2], a32 = ae[6], a33 = ae[10], a34 = ae[14]
    const a41 = ae[3], a42 = ae[7], a43 = ae[11], a44 = ae[15]
    const b11 = be[0], b12 = be[4], b13 = be[8], b14 = be[12]
    const b21 = be[1], b22 = be[5], b23 = be[9], b24 = be[13]
    const b31 = be[2], b32 = be[6], b33 = be[10], b34 = be[14]
    const b41 = be[3], b42 = be[7], b43 = be[11], b44 = be[15]
    te[0] = a11*b11+a12*b21+a13*b31+a14*b41; te[4] = a11*b12+a12*b22+a13*b32+a14*b42; te[8] = a11*b13+a12*b23+a13*b33+a14*b43; te[12] = a11*b14+a12*b24+a13*b34+a14*b44
    te[1] = a21*b11+a22*b21+a23*b31+a24*b41; te[5] = a21*b12+a22*b22+a23*b32+a24*b42; te[9] = a21*b13+a22*b23+a23*b33+a24*b43; te[13] = a21*b14+a22*b24+a23*b34+a24*b44
    te[2] = a31*b11+a32*b21+a33*b31+a34*b41; te[6] = a31*b12+a32*b22+a33*b32+a34*b42; te[10] = a31*b13+a32*b23+a33*b33+a34*b43; te[14] = a31*b14+a32*b24+a33*b34+a34*b44
    te[3] = a41*b11+a42*b21+a43*b31+a44*b41; te[7] = a41*b12+a42*b22+a43*b32+a44*b42; te[11] = a41*b13+a42*b23+a43*b33+a44*b43; te[15] = a41*b14+a42*b24+a43*b34+a44*b44
    return this
  }
  makeTranslation(x, y, z) {
    this.identity(); this.elements[12] = x; this.elements[13] = y; this.elements[14] = z; return this
  }
  makePerspective(left, right, top, bottom, near, far) {
    const e = this.elements
    const x = 2 * near / (right - left), y = 2 * near / (top - bottom)
    const a = (right + left) / (right - left), b = (top + bottom) / (top - bottom)
    const c = -(far + near) / (far - near), d = -2 * far * near / (far - near)
    e.set([x,0,0,0, 0,y,0,0, a,b,c,-1, 0,0,d,0]); return this
  }
  makeOrthographic(left, right, top, bottom, near, far) {
    const e = this.elements, w = 1 / (right - left), h = 1 / (top - bottom), p = 1 / (far - near)
    const x = (right + left) * w, y = (top + bottom) * h, z = (far + near) * p
    e.set([2*w,0,0,0, 0,2*h,0,0, 0,0,-2*p,0, -x,-y,-z,1]); return this
  }
  invert() {
    const m = this.elements
    const a00=m[0],a01=m[1],a02=m[2],a03=m[3],a10=m[4],a11=m[5],a12=m[6],a13=m[7],a20=m[8],a21=m[9],a22=m[10],a23=m[11],a30=m[12],a31=m[13],a32=m[14],a33=m[15]
    const b00=a00*a11-a01*a10,b01=a00*a12-a02*a10,b02=a00*a13-a03*a10,b03=a01*a12-a02*a11,b04=a01*a13-a03*a11,b05=a02*a13-a03*a12
    const b06=a20*a31-a21*a30,b07=a20*a32-a22*a30,b08=a20*a33-a23*a30,b09=a21*a32-a22*a31,b10=a21*a33-a23*a31,b11=a22*a33-a23*a32
    let det=b00*b11-b01*b10+b02*b09+b03*b08-b04*b07+b05*b06
    if (!det) return this.identity()
    det=1/det
    m[0]=(a11*b11-a12*b10+a13*b09)*det; m[1]=(a02*b10-a01*b11-a03*b09)*det; m[2]=(a31*b05-a32*b04+a33*b03)*det; m[3]=(a22*b04-a21*b05-a23*b03)*det
    m[4]=(a12*b08-a10*b11-a13*b07)*det; m[5]=(a00*b11-a02*b08+a03*b07)*det; m[6]=(a32*b02-a30*b05-a33*b01)*det; m[7]=(a20*b05-a22*b02+a23*b01)*det
    m[8]=(a10*b10-a11*b08+a13*b06)*det; m[9]=(a01*b08-a00*b10-a03*b06)*det; m[10]=(a30*b04-a31*b02+a33*b00)*det; m[11]=(a21*b02-a20*b04-a23*b00)*det
    m[12]=(a11*b07-a10*b09-a12*b06)*det; m[13]=(a00*b09-a01*b07+a02*b06)*det; m[14]=(a31*b01-a30*b03-a32*b00)*det; m[15]=(a20*b03-a21*b01+a22*b00)*det
    return this
  }
}

export class Euler {
  constructor(x = 0, y = 0, z = 0, order = 'XYZ') { this.set(x, y, z, order) }
  set(x, y, z, order = this.order) { this.x=x; this.y=y; this.z=z; this.order=order; return this }
}

export class PerspectiveCamera {
  constructor(fov = 50, aspect = 1, near = 0.1, far = 2000) {
    this.fov=fov; this.aspect=aspect; this.near=near; this.far=far
    this.position=new Vector3(); this.rotation=new Euler();
    this.projectionMatrix=new Matrix4(); this.projectionMatrixInverse=new Matrix4()
    this.matrixWorld=new Matrix4(); this.matrixWorldInverse=new Matrix4()
    this.updateProjectionMatrix(); this.updateMatrixWorld()
  }
  updateProjectionMatrix() {
    const top=this.near*Math.tan(radians(0.5*this.fov)), height=2*top, width=this.aspect*height, left=-0.5*width
    this.projectionMatrix.makePerspective(left,left+width,top,top-height,this.near,this.far)
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert()
  }
  updateMatrixWorld() {
    const {x:pitch,y:yaw,z:roll}=this.rotation, cp=Math.cos(pitch),sp=Math.sin(pitch),cy=Math.cos(yaw),sy=Math.sin(yaw)
    // YXZ camera basis, matching the sandbox's yaw/pitch control convention.
    const e=this.matrixWorld.elements
    const right=[cy,0,-sy], up=[sy*sp,cp,cy*sp], back=[sy*cp,-sp,cy*cp]
    e.set([right[0],right[1],right[2],0, up[0],up[1],up[2],0, back[0],back[1],back[2],0, this.position.x,this.position.y,this.position.z,1])
    if (roll) {
      const cr=Math.cos(roll),sr=Math.sin(roll)
      const r=[e[0],e[1],e[2]],u=[e[4],e[5],e[6]]
      e[0]=r[0]*cr+u[0]*sr; e[1]=r[1]*cr+u[1]*sr; e[2]=r[2]*cr+u[2]*sr
      e[4]=u[0]*cr-r[0]*sr; e[5]=u[1]*cr-r[1]*sr; e[6]=u[2]*cr-r[2]*sr
    }
    this.matrixWorldInverse.copy(this.matrixWorld).invert()
    return this
  }
  getWorldDirection(target) {
    const e=this.matrixWorld.elements
    return target.set(-e[8],-e[9],-e[10]).normalize()
  }
}

export class OrthographicCamera {
  constructor(left=-1,right=1,top=1,bottom=-1,near=0.1,far=2000) {
    this.left=left;this.right=right;this.top=top;this.bottom=bottom;this.near=near;this.far=far
    this.position=new Vector3();this.rotation=new Euler();this.projectionMatrix=new Matrix4();this.projectionMatrixInverse=new Matrix4();this.matrixWorld=new Matrix4();this.matrixWorldInverse=new Matrix4()
    this.updateProjectionMatrix();this.updateMatrixWorld()
  }
  updateProjectionMatrix(){this.projectionMatrix.makeOrthographic(this.left,this.right,this.top,this.bottom,this.near,this.far);this.projectionMatrixInverse.copy(this.projectionMatrix).invert()}
  updateMatrixWorld(){
    const direction=this.target?this.target.clone().sub(this.position).normalize():new Vector3(0,0,-1)
    let right=new Vector3(0,1,0).cross(direction).normalize()
    if(right.lengthSq()===0)right.set(1,0,0)
    const up=direction.clone().cross(right).normalize(),back=direction.clone().multiplyScalar(-1),e=this.matrixWorld.elements
    e.set([right.x,right.y,right.z,0,up.x,up.y,up.z,0,back.x,back.y,back.z,0,this.position.x,this.position.y,this.position.z,1])
    this.matrixWorldInverse.copy(this.matrixWorld).invert();return this
  }
  lookAt(target){this.target=target.clone();this.updateMatrixWorld();return this}
  getWorldDirection(target){const e=this.matrixWorld.elements;return target.set(-e[8],-e[9],-e[10]).normalize()}
}

export class Box3 {
  constructor(min=new Vector3(Infinity,Infinity,Infinity),max=new Vector3(-Infinity,-Infinity,-Infinity)){this.min=min;this.max=max}
  set(min,max){this.min.copy(min);this.max.copy(max);return this}
}

export class Frustum {
  constructor(){this.planes=Array.from({length:6},()=>({normal:new Vector3(),constant:0}))}
  setFromProjectionMatrix(matrix){
    const m=matrix.elements
    const rows=[[m[3]+m[0],m[7]+m[4],m[11]+m[8],m[15]+m[12]],[m[3]-m[0],m[7]-m[4],m[11]-m[8],m[15]-m[12]],[m[3]+m[1],m[7]+m[5],m[11]+m[9],m[15]+m[13]],[m[3]-m[1],m[7]-m[5],m[11]-m[9],m[15]-m[13]],[m[3]+m[2],m[7]+m[6],m[11]+m[10],m[15]+m[14]],[m[3]-m[2],m[7]-m[6],m[11]-m[10],m[15]-m[14]]]
    rows.forEach((r,i)=>{const p=this.planes[i],length=Math.hypot(r[0],r[1],r[2])||1;p.normal.set(r[0]/length,r[1]/length,r[2]/length);p.constant=r[3]/length})
    return this
  }
  intersectsBox(box){
    for(const plane of this.planes){const n=plane.normal;const x=n.x>=0?box.max.x:box.min.x,y=n.y>=0?box.max.y:box.min.y,z=n.z>=0?box.max.z:box.min.z;if(n.x*x+n.y*y+n.z*z+plane.constant<0)return false}
    return true
  }
}

export { radians }
