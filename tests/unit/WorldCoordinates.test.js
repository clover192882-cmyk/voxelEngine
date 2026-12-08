import test from 'node:test'
import assert from 'node:assert/strict'
import { localOf, sectionOf, sectionKey, worldToSection } from '../../src/engine/world/WorldCoordinates.js'

test('section addressing uses floor division for negative world coordinates', () => {
  assert.equal(sectionOf(-1, 16), -1)
  assert.equal(sectionOf(-16, 16), -1)
  assert.equal(sectionOf(-17, 16), -2)
  assert.equal(localOf(-17, 16), 15)
  assert.deepEqual(worldToSection(-1, -16, -17, 16), { sx: -1, sy: -1, sz: -2 })
  assert.equal(sectionKey(-1, -1, -2), '-1,-1,-2')
})
