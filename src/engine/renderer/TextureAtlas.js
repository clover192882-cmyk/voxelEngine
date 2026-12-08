import { CanvasTexture, DataArrayTexture, NearestFilter, RGBAFormat, RepeatWrapping, SRGBColorSpace, UnsignedByteType } from 'three'
import woodEndUrl from './textures/blocks/wood_end.png?url'
import grassTopUrl from './textures/blocks/grass_top.png?url'
import dirtUrl from './textures/blocks/dirt.png?url'
import stoneUrl from './textures/blocks/stone.png?url'
import sandUrl from './textures/blocks/sand.png?url'
import woodBarkUrl from './textures/blocks/wood_bark.png?url'
import leavesUrl from './textures/blocks/leaves.png?url'
import grassSideUrl from './textures/blocks/grass_side.png?url'
import waterUrl from './textures/blocks/water.png?url'

/** Atlas tile order is shared with the block mesher and BlockRegistry. */
const TILE_URLS = [
  woodEndUrl,
  grassTopUrl,
  dirtUrl,
  stoneUrl,
  sandUrl,
  woodBarkUrl,
  leavesUrl,
  grassSideUrl,
  waterUrl,
]

/** Load the authored 16x16 PNGs and pack them into one GPU texture. */
export async function createTextureAtlas() {
  const tileSize = 16
  const images = await Promise.all(TILE_URLS.map(async (url) => {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Could not load block texture (${response.status}): ${url}`)
    const bitmap = await createImageBitmap(await response.blob())
    if (bitmap.width !== tileSize || bitmap.height !== tileSize) {
      bitmap.close()
      throw new RangeError(`Block textures must be exactly ${tileSize}x${tileSize}: ${url}`)
    }
    return bitmap
  }))

  const canvas = document.createElement('canvas')
  canvas.width = tileSize * 4
  canvas.height = tileSize * 4
  const context = canvas.getContext('2d', { alpha: true })
  if (!context) throw new Error('Could not create the block texture atlas canvas')
  context.imageSmoothingEnabled = false
  const arrayData = new Uint8Array(tileSize * tileSize * images.length * 4)
  images.forEach((image, tile) => {
    context.drawImage(image, (tile % 4) * tileSize, Math.floor(tile / 4) * tileSize)
    const pixels = context.getImageData((tile % 4) * tileSize, Math.floor(tile / 4) * tileSize, tileSize, tileSize).data
    const layerOffset = tile * tileSize * tileSize * 4
    for (let y = 0; y < tileSize; y++) {
      const srcRow = (tileSize - 1 - y) * tileSize * 4
      const dstRow = layerOffset + y * tileSize * 4
      arrayData.set(pixels.subarray(srcRow, srcRow + tileSize * 4), dstRow)
    }
    image.close()
  })

  const texture = new CanvasTexture(canvas)
  texture.magFilter = NearestFilter
  texture.minFilter = NearestFilter
  texture.generateMipmaps = false
  texture.colorSpace = SRGBColorSpace
  texture.needsUpdate = true
  const layerTexture = new DataArrayTexture(arrayData, tileSize, tileSize, images.length)
  layerTexture.format = RGBAFormat
  layerTexture.type = UnsignedByteType
  layerTexture.colorSpace = SRGBColorSpace
  layerTexture.magFilter = NearestFilter
  layerTexture.minFilter = NearestFilter
  layerTexture.wrapS = RepeatWrapping
  layerTexture.wrapT = RepeatWrapping
  layerTexture.unpackAlignment = 1
  layerTexture.generateMipmaps = false
  layerTexture.needsUpdate = true
  texture.userData.blockTextureArray = layerTexture
  return texture
}
