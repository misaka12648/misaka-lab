import test from 'node:test'
import assert from 'node:assert/strict'
import { orbit, tilt, hidden, track, layout } from '../src/orbit.js'
test('穿过奇点重新取角，不瞬间翻转', () => {
  const { x, y } = layout(1440, 844, -1),
    drag = track(1440, 844, -1, x - 100, y)
  assert.equal(drag(x, y), 0)
  assert.equal(drag(x + 100, y), 0)
})
test('近端跟随上下拖动且有倾角限制', () => {
  const y = (dy) => orbit(Math.PI / 2, 300, 140, 0, tilt(dy, 800)).y
  assert.ok(y(-200) < y(0) && y(0) < y(200))
  assert.ok(Math.abs(tilt(900, 800)) <= 0.14)
})
test('只有奇点背后的中心被遮挡时才禁用入口', () => {
  assert.ok(hidden({ x: 2, y: 0, z: -1 }, 60))
  assert.ok(!hidden({ x: 2, y: 0, z: 1 }, 60))
  assert.ok(!hidden({ x: 62, y: 0, z: -1 }, 60))
})
