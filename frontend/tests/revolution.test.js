import test from 'node:test'
import assert from 'node:assert/strict'
import { layout, orbit, track } from '../src/orbit.js'
import { solarPositions } from '../src/solar.js'
for (const w of [390, 1440])
  for (const level of [-1, 0, 1, 2, 3])
    test(`${w} 层级 ${level} 连转两圈再反向`, () => {
      const { x, y, rx, ry, roll } = layout(w, 844, level)
      const path = (i) => {
        const p = orbit((i * Math.PI) / 32, rx, ry, roll, 0)
        return [x + p.x, y + p.y]
      }
      const drag = track(w, 844, level, ...path(0), 0, true)
      for (const sign of [1, -1])
        for (let i = 0; i <= 128; i++) {
          const j = sign === 1 ? i : 128 - i
          assert.ok(Math.abs(drag(...path(j)) - (j * Math.PI) / 32) < 1e-5)
        }
    })
test('日心位置随时间变化，地球半年后大致转过半周', () => {
  const a = solarPositions(new Date('2026-01-01Z')),
    b = solarPositions(new Date('2026-07-01Z'))
  assert.equal(Object.keys(a).length, 8)
  assert.ok(Math.cos(a.earth.angle - b.earth.angle) < -0.99)
  assert.ok(a.mercury.au < 0.5 && a.neptune.au > 29 && a.neptune.au < 31)
})
