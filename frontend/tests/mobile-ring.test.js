import test from 'node:test'
import assert from 'node:assert/strict'
import { layout, orbit, track } from '../src/orbit.js'
for (const [w, h] of [
  [320, 568],
  [375, 812],
  [390, 844],
  [430, 932],
  [740, 844],
])
  test(`${w}×${h} 星系和光环共用投影`, () => {
    const { x, y, rx, ry, roll } = layout(w, h, -1)
    assert.ok(ry < rx && ry > rx * 0.4)
    for (const pitch of [-0.14, 0, 0.14]) {
      const start = orbit(0, rx, ry, roll, pitch),
        drag = track(w, h, -1, x + start.x, y + start.y, pitch, false)
      for (let j = 0; j <= 96; j++) {
        const a = (j * Math.PI) / 48,
          p = orbit(a, rx, ry, roll, pitch)
        assert.ok(Math.abs(drag(x + p.x, y + p.y) - a) < 1e-5)
        assert.ok(x + p.x > 22 && x + p.x < w - 22)
      }
    }
  })
