import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { layout, orbit } from '../src/orbit.js'
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  for (const width of [1440, 390, 740]) {
    const p = await browser.newPage({
      viewport: { width, height: 844 },
      hasTouch: true,
      reducedMotion: 'reduce',
    })
    const errors = []
    const solarTextures = []
    p.on('request', (request) => {
      const path = new URL(request.url()).pathname
      if (
        /^\/sky\/(earth|earth_clouds|mars|jupiter|neptune|saturn|saturn_rings|mercury)\.webp$/.test(
          path,
        )
      )
        solarTextures.push(path)
    })
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    p.setDefaultTimeout(5000)
    if (width !== 740)
      await p.addInitScript(() => {
        window.clears = 0
        const gl = WebGL2RenderingContext.prototype
        const clear = gl.clear
        gl.clear = function (...args) {
          window.clears++
          return clear.apply(this, args)
        }
      })
    const renderCount = () =>
      p.evaluate(async () => {
        const frame = () =>
          new Promise((resolve) => requestAnimationFrame(resolve))
        await frame()
        await frame()
        const start = window.clears
        for (let i = 0; i < 10; i++) await frame()
        return window.clears - start
      })
    if (width === 740)
      await p.addInitScript(() => {
        HTMLCanvasElement.prototype.getContext = () => null
      })
    await p.goto(process.env.SITE || 'http://127.0.0.1:4173')
    await p.waitForSelector('#map button')
    assert.equal(await p.locator('.simple').count(), width === 740 ? 1 : 0)
    const nodes = p.locator('#map button')
    if (width !== 740) {
      await p.click('#catalog')
      await p.waitForSelector('dialog[open]')
      assert.equal(await renderCount(), 0, '目录打开后星图停止连续重绘')
      await p.click('#close')
      await p.waitForSelector('#map button:visible')
      assert.equal(await renderCount(), 0, '减少动态效果时关闭目录后保持静止')
      await p.click('#pause')
      assert.ok((await renderCount()) > 0, '播放后星图恢复绘制')
      await p.click('#pause')
      assert.equal(await renderCount(), 0, '暂停后停止连续绘制')
      await p.click('#reset')
      await renderCount()
      const beforeLoss = await p.evaluate(() => window.clears)
      await p
        .locator('canvas')
        .first()
        .evaluate((canvas) => {
          const ext = canvas
            .getContext('webgl2')
            .getExtension('WEBGL_lose_context')
          canvas.addEventListener(
            'webglcontextlost',
            () => setTimeout(() => ext.restoreContext(), 100),
            { once: true },
          )
          ext.loseContext()
        })
      await p.waitForFunction(
        (before) =>
          window.clears > before &&
          !document
            .querySelector('canvas')
            ?.getContext('webgl2')
            .isContextLost(),
        beforeLoss,
        { timeout: 3000 },
      )
      assert.equal(await renderCount(), 0, '上下文恢复后重画并保持暂停')
    }
    const snap = async (name) => {
      if (process.env.SHOTS) {
        await p.waitForTimeout(300)
        await p.screenshot({ path: `${process.env.SHOTS}/${width}${name}.jpg` })
      }
    }
    await snap('home')
    if (width !== 740) {
      const target = nodes.nth(3)
      const center = async () => {
        const rect = await target.boundingBox()
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
      }
      await p.waitForSelector('#map button[style]')
      const { x, y, rx, ry, roll } = layout(width, 844, -1)
      const session = await p.context().newCDPSession(p)
      for (const [dir, disk] of [
        [1, false],
        [-1, false],
        [1, true],
        [-1, true],
      ]) {
        let maxError = 0
        for (let i = 0; i <= 32; i++) {
          const pos = orbit((2.41 + (dir * i) / 16) * Math.PI, rx, ry, roll, 0)
          const pointer = disk
            ? orbit(
                (dir * i * Math.PI) / 16,
                width * 0.24,
                width * 0.24 * (width <= 740 ? ry / rx : Math.sin(0.18)),
                roll,
                0,
              )
            : pos
          const a = x + pointer.x,
            b = y + pointer.y
          if (!i && disk)
            assert.equal(
              await p.evaluate(
                ([a, b]) => document.elementFromPoint(a, b).id,
                [a, b],
              ),
              'map',
            )
          if (width === 390)
            await session.send('Input.dispatchTouchEvent', {
              type: i ? 'touchMove' : 'touchStart',
              touchPoints: [{ x: a, y: b }],
            })
          else {
            await p.mouse.move(a, b)
            if (!i) await p.mouse.down()
          }
          if (i % 4 === 0) {
            await p.evaluate(
              () =>
                new Promise((r) =>
                  requestAnimationFrame(() =>
                    requestAnimationFrame(() => r(0)),
                  ),
                ),
            )
            const actual = await center()
            maxError = Math.max(
              maxError,
              Math.hypot(actual.x - x - pos.x, actual.y - y - pos.y),
            )
          }
        }
        if (width === 390)
          await session.send('Input.dispatchTouchEvent', {
            type: 'touchEnd',
            touchPoints: [],
          })
        else await p.mouse.up()
        console.log(
          width,
          dir,
          disk ? '光环' : '星系',
          '整圈采样最大偏差',
          maxError,
        )
        assert.ok(maxError < 4)
      }
      assert.equal(await nodes.count(), 4)
      const before = await nodes.first().boundingBox()
      const cd = await p.context().newCDPSession(p)
      for (let i = 0; i < 10; i++)
        await cd.send('Input.dispatchTouchEvent', {
          type: i === 0 ? 'touchStart' : i === 9 ? 'touchEnd' : 'touchMove',
          touchPoints:
            i === 9 ? [] : [{ x: width * (0.7 - 0.02 * i), y: 412 + 16 * i }],
        })
      await p.waitForTimeout(350)
      assert.notEqual((await nodes.first().boundingBox()).x, before.x)
      await p.click('#reset')
      await p.waitForTimeout(240)
    }
    const visited = new Set(),
      bodies = new Set()
    assert.deepEqual(solarTextures, [], '首页不应预取太阳系贴图')
    for (let i = 0; i < 4; i++) {
      await nodes.nth(i).click()
      assert.equal(await nodes.count(), 6)
      await snap('inner' + i)
      assert.ok(
        (await p.textContent('h1')).includes(
          ['银河系', '仙女座', '涡状', '草帽'][i],
        ),
      )
      for (let j = 0; j < 6; j++) {
        await nodes.nth(j).click()
        await p.locator('article [data-body] h3').first().waitFor()
        assert.ok((await p.innerText('article [data-body]')).length > 300)
        assert.match(new URL(p.url()).pathname, /^\/posts\/[\w-]+\/?$/)
        visited.add(await p.textContent('article h2'))
        assert.ok(
          (
            await p.getAttribute('article a[rel="noreferrer"]', 'href')
          ).startsWith('https://'),
        )
        if (i === 2 && j === 0)
          assert.match(await p.textContent('article'), /候选行星.*尚未确认/)
        bodies.add(
          (await p.textContent('article small'))
            .split('·')[1]
            .split('／')[0]
            .trim(),
        )
        if (i === 0 && (j === 0 || j === 4))
          await snap(j === 0 ? 'earth' : 'saturn')
        await p.click('#back')
      }
      await p.click('#up')
    }
    assert.equal(visited.size, 24)
    assert.equal(new Set(solarTextures).size, width === 740 ? 0 : 8)
    assert.equal(solarTextures.length, new Set(solarTextures).size)
    assert.equal(bodies.size, 24)
    await p.click('#catalog')
    await p.fill('input', 'ngc 5195')
    await p.click('section button')
    assert.match(await p.textContent('article small'), /NGC 5195/)
    await p.keyboard.press('Escape')
    await p.fill('input', '证书')
    await p.click('section button')
    await p.keyboard.press('Escape')
    assert.equal(await p.inputValue('input'), '证书')
    await p.click('#close')
    if (width !== 740) {
      await p
        .locator('canvas')
        .first()
        .evaluate((canvas) => {
          const ext = canvas
            .getContext('webgl2')
            .getExtension('WEBGL_lose_context')
          if (!ext) throw Error('测试环境缺少 WEBGL_lose_context')
          ext.loseContext()
        })
      await p.waitForSelector('.simple #map button:visible')
      assert.equal(await p.locator('#map button:visible').count(), 4)
      await nodes.first().click()
      assert.equal(await p.locator('#map button:visible').count(), 6)
      await nodes.first().click()
      await p.waitForSelector('[data-body]')
      await p.click('#back')
      await p.getByRole('button', { name: '加载三维星图' }).click()
      await p.waitForSelector('canvas')
      await p.waitForSelector('#map:not([inert]) button:visible')
      await p.click('#pause')
      assert.ok((await renderCount()) > 0, '重载星图后可继续播放')
    }
    assert.deepEqual(errors, [])
    console.log(width, visited.size, '入口通过')
    await p.close()
  }
  const recovery = await browser.newPage({
    // 重入时星系持续公转会让真实点击一直等待按钮静止。
    reducedMotion: 'reduce',
    viewport: { width: 390, height: 844 },
  })
  recovery.setDefaultTimeout(8000)
  await recovery.goto(process.env.SITE || 'http://127.0.0.1:4173')
  await recovery.waitForSelector('#map button[style]:visible')
  const requests = []
  let online = false
  await recovery.route('**/sky/*.webp', (route) => {
    const file = route.request().url().split('/').pop()
    requests.push(file)
    if (!online && file === 'earth_clouds.webp') return route.abort()
    return route.continue()
  })
  const enter = () => recovery.locator('#map button').first().click()
  const failed = recovery.waitForEvent('requestfailed', (r) =>
    r.url().endsWith('/earth_clouds.webp'),
  )
  await enter()
  await failed
  await recovery.waitForTimeout(400)
  assert.equal(requests.length, 8)
  online = true
  const loaded = recovery.waitForResponse('**/sky/earth_clouds.webp')
  await recovery.evaluate(() => window.dispatchEvent(new Event('online')))
  assert.ok((await loaded).ok())
  await recovery.click('#up')
  await enter()
  await recovery.waitForSelector('#up')
  await recovery.waitForTimeout(400)
  assert.equal(requests.length, 9)
  assert.equal(
    requests.filter((file) => file === 'earth_clouds.webp').length,
    2,
  )
  await recovery.close()
} finally {
  await browser.close()
}
