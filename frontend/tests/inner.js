import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { layout, orbit } from '../src/orbit.js'
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  for (const width of [1440, 390]) {
    const p = await browser.newPage({
      viewport: { width, height: 844 },
      hasTouch: true,
      reducedMotion: 'reduce',
    })
    const cd = await p.context().newCDPSession(p)
    await p.goto(process.env.SITE || 'http://127.0.0.1:4173')
    const settle = () =>
      p.evaluate(
        () =>
          new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(() => r(0))),
          ),
      )
    const nodes = p.locator('#map button[style]')
    for (let i = 0; i < 4; i++) {
      await nodes.nth(i).click()
      await p.locator('#up').waitFor()
      await settle()
      const node = nodes.nth([2, 3, 1, 2][i])
      const center = async () => {
        const b = await node.boundingBox()
        return [b.x + b.width / 2, b.y + b.height / 2]
      }
      const { x, y, rx, ry, roll } = layout(width, 844, i),
        c = Math.cos(roll),
        s = Math.sin(roll)
      const [ax, ay] = await center(),
        dx = ax - x,
        dy = ay - y,
        px = (dx * c + dy * s) / rx,
        py = (dy * c - dx * s) / ry
      const a = Math.atan2(py, px),
        r = Math.hypot(px, py)
      let err = 0
      for (const dir of [1, -1]) {
        for (let j = 0; j <= 24; j++) {
          const phase = (dir * j * Math.PI) / 12
          const q = orbit(a + phase, rx * r, ry * r, roll, 0)
          const point =
            dir === 1 ? q : orbit(phase + 0.36, rx * 0.53, ry * 0.53, roll, 0)
          const pos = { x: x + point.x, y: y + point.y }
          if (width === 390)
            await cd.send('Input.dispatchTouchEvent', {
              type: j ? 'touchMove' : 'touchStart',
              touchPoints: [pos],
            })
          else {
            await p.mouse.move(pos.x, pos.y)
            if (!j) await p.mouse.down()
          }
          if (j % 4 === 0) {
            await settle()
            const [bx, by] = await center()
            err = Math.max(err, Math.hypot(bx - x - q.x, by - y - q.y))
          }
        }
        if (width === 390)
          await cd.send('Input.dispatchTouchEvent', {
            type: 'touchEnd',
            touchPoints: [],
          })
        else await p.mouse.up()
        await settle()
        assert.equal(await p.locator('article').count(), 0)
      }
      console.log(width, i, '轨迹偏差', err)
      assert.ok(err < 4)
      await p.click('#pause')
      await p.waitForTimeout(1000)
      const [ex, ey] = await center()
      assert.ok(Math.hypot(ex - ax, ey - ay) > 0.25, '播放后星系应整体缓慢转动')
      await p.click('#pause')
      await p.click('#up')
    }
    await p.close()
  }
} finally {
  await browser.close()
}
