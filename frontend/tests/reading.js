import { chromium } from 'playwright-core'
import { directoryFocus } from './directoryFocus.js'
import assert from 'node:assert/strict'
const site = process.env.SITE || 'http://127.0.0.1:4173'
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  await directoryFocus(browser, site)
  const resume = await browser.newPage({
    viewport: { width: 390, height: 844 },
  })
  resume.setDefaultTimeout(5000)
  const postUrl = site + '/posts/ops-4/'
  await resume.goto(postUrl)
  await resume.waitForSelector('[data-body]')
  for (const top of [650, 240, 0]) {
    await resume.locator('article').evaluate((el, y) => (el.scrollTop = y), top)
    await resume.reload()
    await resume.waitForSelector('[data-body]')
    assert.equal(
      await resume.locator('article').evaluate((el) => el.scrollTop),
      top,
    )
    assert.equal(resume.url(), postUrl)
  }
  // 直达地址可省略尾斜线，静态版链接会补齐，来回切换应保留原段落。
  for (const url of [postUrl, postUrl.slice(0, -1)]) {
    await resume.goto(url)
    const last = resume.locator('[data-body] > p').last()
    await last.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    const text = await last.textContent()
    await resume.getByText('切换到静态版', { exact: true }).first().click()
    const interactive = resume.getByText('切换到交互版', { exact: true })
    await interactive.waitFor()
    const plain = resume
      .locator('#publish-content article > p')
      .filter({ hasText: text })
    const visible = (el) => {
      const rect = el.getBoundingClientRect()
      return rect.top < innerHeight && rect.bottom > 60
    }
    assert.ok(await plain.evaluate(visible))
    await interactive.click()
    assert.ok(await last.evaluate(visible))
  }
  // 静态目录与星系页没有吸顶栏。换屏和历史返回都应保留键盘选中的入口。
  for (const path of ['/', '/explore/', '/sky-map/memory']) {
    await resume.goto(site + path + '?read=plain')
    const entry = resume.locator('#publish-content li a').last()
    const href = await entry.getAttribute('href')
    await entry.focus()
    await resume.keyboard.press('Shift+Tab')
    await resume.keyboard.press('Tab')
    const checkEntry = async () => {
      await resume.waitForFunction((href) => {
        const active = document.activeElement
        const box = active.getBoundingClientRect()
        return (
          active.getAttribute('href') === href &&
          box.top >= 0 &&
          box.bottom <= innerHeight
        )
      }, href)
    }
    await resume.setViewportSize({ width: 844, height: 180 })
    await checkEntry()
    await resume.keyboard.press('Enter')
    await resume.waitForURL(site + href)
    await resume.setViewportSize({ width: 390, height: 844 })
    await resume.goBack()
    await checkEntry()
    await resume.goForward()
    await resume.goBack()
    await checkEntry()
    const first = resume.locator('#publish-content li a').first()
    const other = await first.getAttribute('href')
    await first.click()
    await resume.waitForURL(site + other)
    await resume.goBack()
    await resume.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    )
    assert.notEqual(
      await resume.evaluate(() => document.activeElement.getAttribute('href')),
      href,
    )
  }
  // 横屏滚到文末后，反向导航可能把焦点留在吸顶栏下面。
  await resume.setViewportSize({ width: 844, height: 180 })
  await resume.goto(postUrl + '?read=plain')
  const related = resume.locator('#publish-content article ~ nav a')
  await related.nth(1).focus()
  await resume.evaluate(() =>
    scrollTo(0, document.documentElement.scrollHeight),
  )
  await resume.keyboard.press('Shift+Tab')
  assert.ok(
    await related.first().evaluate((link) => {
      const rect = link.getBoundingClientRect()
      return (
        document.activeElement === link &&
        rect.top >=
          document.querySelector('nav').getBoundingClientRect().bottom &&
        rect.bottom <= innerHeight
      )
    }),
    '静态版同主题文章焦点被顶部导航遮挡',
  )
  await resume.setViewportSize({ width: 390, height: 844 })
  // 同一地址在历史中出现两次，两条记录应分别续读。
  await resume.goto(postUrl)
  await resume.waitForSelector('[data-body]')
  const paper = resume.locator('article')
  await paper.evaluate((el) => (el.scrollTop = 620))
  // locator.click 会先把吸顶工具栏滚到中间，改变被测的阅读位置。
  const modeLink = await resume
    .getByText('切换到静态版', { exact: true })
    .first()
    .boundingBox()
  assert.ok(modeLink)
  await resume.mouse.click(
    modeLink.x + modeLink.width / 2,
    modeLink.y + modeLink.height / 2,
  )
  await resume.getByText('切换到交互版', { exact: true }).click()
  await resume.waitForSelector('[data-body]')
  await paper.evaluate((el) => (el.scrollTop = 880))
  for (const [action, top] of [
    ['goBack', 620],
    ['goForward', 880],
  ]) {
    await resume[action]()
    await resume.getByText('切换到交互版', { exact: true }).waitFor()
    await resume[action]()
    await resume.waitForSelector('[data-body]')
    assert.equal(await paper.evaluate((el) => el.scrollTop), top)
  }
  // 站内历史切换不会触发 pagehide。前进续读，重新点击则从头开始。
  await resume.goto(site + '/explore/')
  const result = resume.locator('dialog [data-post="/posts/ops-4/"]')
  await result.click()
  for (const top of [620, 190, 0]) {
    await resume.waitForSelector('[data-body]')
    await paper.evaluate((el, y) => (el.scrollTop = y), top)
    await resume.goBack()
    await result.waitFor()
    await resume.goForward()
    await resume.waitForSelector('[data-body]')
    assert.equal(await paper.evaluate((el) => el.scrollTop), top)
  }
  await paper.evaluate((el) => (el.scrollTop = 450))
  await resume.goBack()
  await result.click()
  await resume.waitForSelector('[data-body]')
  assert.equal(await paper.evaluate((el) => el.scrollTop), 0)
  await resume.setViewportSize({ width: 320, height: 568 })
  const anchor = await paper.evaluate((el) => {
    el.scrollTop = (el.scrollHeight - el.clientHeight) * 0.68
    const frame = el.getBoundingClientRect()
    return Array.from(
      el.querySelectorAll('[data-body] > :is(p,h3,pre)'),
    ).findIndex(
      (block) =>
        block.getBoundingClientRect().bottom >= frame.top + frame.height / 2,
    )
  })
  await resume.goBack()
  await result.waitFor()
  await resume.setViewportSize({ width: 568, height: 320 })
  await resume.goForward()
  await resume.waitForSelector('[data-body]')
  assert.ok(
    await paper.evaluate((el, index) => {
      const rect = el
        .querySelectorAll('[data-body] > :is(p,h3,pre)')
        [index].getBoundingClientRect()
      return (
        rect.bottom >
          el.querySelector('#back').getBoundingClientRect().bottom &&
        rect.top < innerHeight
      )
    }, anchor),
    '旋转屏幕后前进仍能看到原段落',
  )
  // 留在正文内旋转，浏览器可能先把旧滚动值裁到新页面底部。
  const settle = () =>
    resume.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    )
  for (const [width, height] of [
    [320, 568],
    [568, 320],
  ]) {
    const paragraph = paper.locator('[data-body] > p').last()
    await paragraph.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await settle()
    await resume.setViewportSize({ width, height })
    await settle()
    assert.ok(
      await paragraph.evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return (
          rect.bottom >
            document
              .querySelector('#back')
              .parentElement.getBoundingClientRect().bottom &&
          rect.top < innerHeight
        )
      }),
      '留在文章中旋转后原段落仍可见',
    )
    await paper.evaluate((el) => (el.scrollTop = el.scrollHeight))
    await settle()
    await resume.setViewportSize({ width: height, height: width })
    await settle()
    assert.ok(
      await paper.evaluate(
        (el) => Math.abs(el.scrollHeight - el.clientHeight - el.scrollTop) <= 1,
      ),
      '读到文末后旋转仍停在底部',
    )
    await resume.setViewportSize({ width, height })
    await settle()
  }
  // 用 Tab 进入代码块及文末链接，换屏后焦点须留在工具栏下方。
  await resume.setViewportSize({ width: 320, height: 568 })
  await settle()
  await paper.locator('[data-body] button').focus()
  for (const target of [
    paper.locator('[data-body] pre'),
    paper.locator('a[target="_blank"]'),
    paper.locator('a[href^="/posts/"]:not([href*="?"])').first(),
  ]) {
    await resume.keyboard.press('Tab')
    await settle()
    await resume.setViewportSize({ width: 568, height: 320 })
    await resume.waitForFunction(
      (el) => {
        const rect = el.getBoundingClientRect()
        const tools = document.querySelector('#back').parentElement
        return (
          el === document.activeElement &&
          rect.top >= tools.getBoundingClientRect().bottom - 1 &&
          rect.bottom <= innerHeight + 1
        )
      },
      await target.elementHandle(),
      { timeout: 2000 },
    )
    await resume.setViewportSize({ width: 320, height: 568 })
    await settle()
  }
  await resume.setViewportSize({ width: 568, height: 320 })
  await settle()
  await paper.evaluate((el) => (el.scrollTop = 620))
  await resume.goBack()
  await result.waitFor()
  let finishBody
  const waiting = new Promise((resolve) => (finishBody = resolve))
  await resume.route('**/api/planets/ops-4', async (route) => {
    await waiting
    await route.continue()
  })
  await resume.goForward()
  const lastLink = resume.locator('article a[href$="/"]').last()
  await lastLink.focus()
  await lastLink.evaluate((el) => getSelection().selectAllChildren(el))
  const selectedText = await resume.evaluate(() => getSelection().toString())
  assert.ok(selectedText)
  const linkY = (await lastLink.boundingBox()).y
  finishBody()
  await resume.waitForSelector('[data-body]')
  assert.ok(await lastLink.evaluate((el) => el === document.activeElement))
  assert.equal(
    await resume.evaluate(() => getSelection().toString()),
    selectedText,
  )
  assert.ok(
    Math.abs((await lastLink.boundingBox()).y - linkY) <= 1,
    '迟到的正文保留正在操作的链接位置',
  )
  await resume.close()
  const rotation = await browser.newPage({
    viewport: { width: 390, height: 844 },
  })
  await rotation.goto(site + '/posts/design-5/')
  await rotation.waitForSelector('[data-body]')
  const paragraphs = rotation.locator('[data-body] > p')
  const middle = paragraphs.nth(Math.floor((await paragraphs.count()) / 2))
  await middle.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  for (const [width, height] of [
    [390, 844],
    [844, 390],
    [390, 844],
  ]) {
    await rotation.setViewportSize({ width, height })
    await rotation.waitForFunction(
      () => {
        const el = document.querySelector('article')
        const bar = el.querySelector('#back ~ i')
        const fraction = new DOMMatrix(getComputedStyle(bar).transform).a
        return (
          Math.abs(
            fraction - el.scrollTop / (el.scrollHeight - el.clientHeight),
          ) < 0.001
        )
      },
      null,
      { timeout: 2000 },
    )
    const rect = await middle.boundingBox()
    const back = await rotation.locator('#back').boundingBox()
    assert.ok(rect.y < height && rect.y + rect.height > back.y + back.height)
  }
  const pitch = rotation.locator('article section input[type=range]')
  await pitch.focus()
  await pitch.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await rotation.waitForFunction(() => document.activeElement?.type === 'range')
  await rotation.setViewportSize({ width: 844, height: 390 })
  await rotation.waitForFunction(() => {
    const input = document.activeElement
    if (input?.type !== 'range') return false
    const rect = input.getBoundingClientRect()
    const tools = document.querySelector('#back').parentElement
    return (
      rect.top >= tools.getBoundingClientRect().bottom &&
      rect.bottom <= innerHeight
    )
  })
  await rotation.close()
  for (const asset of ['**/Space-*.js', '**/sky/dust.webp']) {
    const offline = await browser.newPage({
      viewport: { width: 390, height: 844 },
    })
    offline.setDefaultTimeout(8000)
    try {
      await offline.route(asset, (route) => route.abort())
      await offline.goto(site + '/')
      const started = await offline.evaluate(() => performance.timeOrigin)
      await offline.waitForSelector('.simple #map button:visible')
      const retryMap = offline.getByRole('button', { name: '加载三维星图' })
      assert.equal(await retryMap.count(), 1, asset)
      await retryMap.click()
      await offline.waitForSelector('.simple #map button:visible')
      await offline.locator('#map button').first().click()
      await offline.waitForSelector('#up')
      await offline.unroute(asset)
      await retryMap.click()
      await offline.waitForSelector('#map button[style]:visible')
      assert.equal(await offline.locator('#map button').count(), 6)
      assert.equal(
        await offline.evaluate(() => performance.timeOrigin),
        started,
      )
    } finally {
      await offline.close()
    }
    const slow = await browser.newPage({
      viewport: { width: 320, height: 568 },
    })
    slow.setDefaultTimeout(8000)
    let release
    const pending = new Promise((resolve) => (release = resolve))
    await slow.route(asset, async (route) => {
      await pending
      await route.continue()
    })
    try {
      const requested = slow.waitForRequest(asset)
      const texture = asset.includes('Space-')
        ? slow.waitForRequest('**/sky/lens.webp', { timeout: 3000 })
        : null
      await slow.goto(site + '/', { waitUntil: 'domcontentloaded' })
      await requested
      if (texture) await texture
      await slow.getByRole('button', { name: '先用文字浏览' }).click()
      const first = slow.locator('#map button:visible').first()
      await first.click()
      await slow.waitForSelector('#up')
      await first.click()
      await slow.waitForSelector('[data-body]')
      release()
      await slow.waitForLoadState('networkidle')
      assert.equal(await slow.locator('canvas').count(), 0)
      await slow.click('#back')
      await slow.getByText('加载三维星图').click()
      await slow.waitForSelector('#map button[style]:visible')
      assert.equal(await slow.locator('aside').count(), 0)
    } finally {
      release()
      await slow.close()
    }
  }
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [844, 390],
    [1440, 900],
  ]) {
    const p = await browser.newPage({
      viewport: { width, height },
      reducedMotion: 'reduce',
    })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(7000)
    await p.goto(site + '/')
    await p.click('#experiments')
    await p.waitForSelector('dialog[open]')
    assert.equal(await p.locator('dialog section button').count(), 4)
    if (process.env.SHOTS)
      await p.screenshot({
        path: `${process.env.SHOTS}/${width}-experiments.png`,
      })
    await p.reload()
    await p.waitForSelector('dialog[open]')
    assert.equal(await p.locator('dialog section button').count(), 4)
    const last = p.locator('dialog section button').last()
    await last.press('Enter')
    await p.waitForSelector('[data-body]')
    await p.keyboard.press('Escape')
    await p.waitForSelector('dialog[open]')
    assert.ok(
      await last.evaluate((el) => el === document.activeElement),
      '返回时应聚焦刚读过的实验',
    )
    await p.fill('dialog input', '星环偏移')
    await p.click('dialog section button')
    await p.waitForSelector('article section[aria-label="重现星环偏移"]')
    await p.click('#back')
    await p.waitForSelector('dialog[open]')
    assert.equal(await p.inputValue('dialog input'), '星环偏移')
    await p.fill('dialog input', '')
    await p.click('dialog button[aria-pressed]:has-text("全部")')
    assert.equal(await p.locator('dialog section button').count(), 24)
    await p.click('dialog button[aria-pressed]:has-text("设计体系")')
    assert.equal(await p.locator('section button').count(), 6)
    await p.fill('dialog input', '触屏')
    await p.click('section button')
    await p.waitForSelector('[data-body]')
    assert.equal(new URL(p.url()).pathname, '/posts/design-5/')
    assert.ok(await p.evaluate(() => document.body.scrollHeight <= innerHeight))
    assert.match(await p.innerText('article output'), /0\.0 个单位/)
    await p.locator('article input[type=range]').press('Home')
    assert.match(await p.innerText('article output'), /20\.7/)
    await p.locator('article input[type=range]').press('End')
    assert.match(await p.innerText('article output'), /20\.7/)
    assert.ok(
      await p
        .locator('article')
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    )
    if (process.env.SHOTS) {
      await p.waitForSelector('.lightweight.reading')
      await p.waitForTimeout(650)
      await p.locator('article').evaluate((el) => (el.scrollTop = 0))
      await p.screenshot({ path: `${process.env.SHOTS}/${width}-read.png` })
    }
    await p.goBack()
    await p.waitForSelector('dialog[open]')
    assert.equal(await p.inputValue('input'), '触屏')
    await p.goForward()
    await p.waitForSelector('[data-body]')
    await p.reload()
    await p.waitForSelector('[data-body]')
    const related = p.locator('article a[href^="/posts/"][href$="/"]')
    assert.equal(await related.count(), 5)
    await related
      .first()
      .evaluate((el) => el.scrollIntoView({ block: 'center' }))
    const previousTop = await p
      .locator('article')
      .evaluate((el) => el.scrollTop)
    assert.ok(previousTop > 0)
    await related.first().click()
    await p.waitForSelector('[data-body]')
    assert.match(p.url(), /design-1\/$/)
    await p.goBack()
    assert.match(p.url(), /design-5\/$/)
    await p.waitForSelector('[data-body]')
    assert.equal(
      await p.locator('article').evaluate((el) => el.scrollTop),
      previousTop,
    )
    assert.equal(
      await p.evaluate(() => document.activeElement.getAttribute('href')),
      '/posts/design-1/',
    )
    await p.goForward()
    await p.waitForSelector('[data-body]')
    assert.match(p.url(), /design-1\/$/)
    await related.first().click()
    await p.waitForSelector('[data-body]')
    assert.match(p.url(), /design-2\/$/)
    await p.click('#back')
    await p.waitForSelector('dialog[open]')
    assert.equal(await p.inputValue('input'), '触屏')
    assert.equal(
      await p.innerText('dialog button[aria-pressed=true]'),
      '设计体系',
    )
    await p.close()
    assert.deepEqual(errors, [])
    console.log(width, '目录、阅读与历史记录通过')
  }
  for (const path of ['/explore/', '/explore/?mode=live', '/posts/design-5/']) {
    const cold = await browser.newPage({
      viewport: { width: 390, height: 844 },
    })
    cold.setDefaultTimeout(10000)
    const resources = []
    cold.on('request', (req) => {
      if (/\/sky\/|\/Space-/.test(req.url())) resources.push(req.url())
    })
    await cold.goto(site + path)
    const directory = path.startsWith('/explore/')
    if (directory) await cold.locator('dialog section button').first().click()
    await cold.waitForSelector('[data-body]')
    assert.equal(await cold.locator('canvas').count(), 0, path)
    assert.deepEqual(resources, [], path)
    await cold.click('#back')
    if (directory) {
      await cold.waitForSelector('dialog[open]')
      assert.deepEqual(resources, [], path)
      await cold.click('#close')
    }
    await cold.waitForSelector('canvas')
    await cold.waitForSelector('#map button[style]:visible')
    assert.ok(resources.length > 0)
    await cold.locator('#map button:visible').first().click()
    if (directory) await cold.waitForSelector('#up')
    else await cold.waitForSelector('[data-body]')
    assert.equal(await cold.locator('canvas').count(), 1)
    await cold.close()
  }
  const light = await browser.newPage()
  await light.addInitScript(() =>
    Object.defineProperty(navigator, 'connection', {
      value: { saveData: true },
    }),
  )
  const heavy = []
  light.on('request', (req) => {
    if (/\/sky\/|\/Space-/.test(req.url())) heavy.push(req.url())
  })
  await light.goto(site + '/posts/design-5/')
  await light.waitForSelector('[data-body]')
  await light.click('#back')
  await light.waitForSelector('#up')
  assert.deepEqual(heavy, [])
  await light.getByRole('button', { name: '加载三维星图' }).click()
  await light.waitForSelector('canvas')
  assert.ok(heavy.length > 0)
  await light.close()
  const direct = await browser.newPage()
  direct.setDefaultTimeout(8000)
  const requests = []
  direct.on('request', (r) => {
    if (r.url().includes('/api/search-index')) requests.push(r.url())
  })
  await direct.goto(site + '/explore/')
  await direct.waitForSelector('dialog[open]')
  assert.equal(requests.length, 0)
  await direct.fill('dialog input', ' ｃｏｍｆｙｕｉ ')
  await direct.waitForSelector('dialog mark')
  assert.equal(await direct.locator('dialog section button').count(), 6)
  await direct.fill('dialog input', 'sqlite')
  for (const id of ['ops-4', 'ops-5']) {
    const hit = direct.locator(`dialog [data-post="/posts/${id}/"] mark`)
    assert.match(await hit.innerText(), /^sqlite$/i)
  }
  await direct
    .locator('dialog section button[data-post="/posts/ops-4/"]')
    .filter({ hasText: /sqlite/i })
    .click()
  await direct.waitForSelector('[data-body]')
  assert.equal(new URL(direct.url()).pathname, '/posts/ops-4/')
  await direct.waitForFunction(() => CSS.highlights.get('search-hit')?.size)
  assert.ok(
    await direct.evaluate(() => {
      const range = CSS.highlights.get('search-hit').values().next().value
      const rect = range.getBoundingClientRect()
      return (
        range.toString().toLowerCase() === 'sqlite' &&
        rect.top >
          document.querySelector('#back').getBoundingClientRect().bottom &&
        rect.bottom <= innerHeight
      )
    }),
  )
  assert.equal(direct.url(), site + '/posts/ops-4/')
  await direct.goBack()
  await direct.waitForSelector('dialog mark')
  assert.equal(
    await direct.evaluate(() => CSS.highlights.has('search-hit')),
    false,
  )
  assert.equal(await direct.inputValue('dialog input'), 'sqlite')
  assert.deepEqual(requests, [site + '/api/search-index'])
  await direct.setViewportSize({ width: 320, height: 568 })
  await direct.fill('dialog input', 'ComfyUI')
  await direct.locator('dialog section button').last().click()
  await direct.waitForSelector('[data-body]')
  const selected = new URL(direct.url()).pathname
  await direct.reload()
  await direct.waitForSelector('[data-body]')
  await direct.click('#back')
  await direct.waitForFunction(
    (path) => document.activeElement?.dataset.post === path,
    selected,
  )
  assert.ok(
    await direct.locator('dialog section').evaluate((el) => el.scrollTop > 0),
  )
  await direct.route('**/api/search-index', (r) => r.abort(), { times: 1 })
  await direct.goto(site + '/explore/')
  await direct.fill('dialog input', '触屏')
  await direct.getByText('正文搜索暂不可用，点击重试').waitFor()
  assert.equal(
    await direct
      .locator('dialog section button')
      .first()
      .getAttribute('data-post'),
    '/posts/design-5/',
  )
  await direct.fill('dialog input', 'Hindsight')
  await direct.getByText('正文搜索暂不可用，点击重试').click()
  await direct.waitForSelector('dialog mark')
  assert.ok((await direct.locator('dialog mark').count()) > 0)
  console.log('按需全文搜索、关键词高亮和索引失败重试通过')
  await direct.route('**/api/galaxies', (r) => r.abort(), { times: 1 })
  await direct.goto(site + '/posts/design-5/')
  await direct.getByText('星图加载失败，点击重试').waitFor()
  assert.ok((await direct.innerText('#publish-content article')).length > 300)
  await direct.getByText('星图加载失败，点击重试').click()
  await direct.waitForSelector('[data-body]')
  const detailRequests = []
  await direct.route('**/api/planets/*', (route) => {
    detailRequests.push(new URL(route.request().url()).pathname)
    return route.abort()
  })
  await direct.goto(site + '/posts/ops-3/')
  await direct.waitForLoadState('networkidle')
  assert.deepEqual(detailRequests, [], '直达页应复用已送达的正文')
  assert.ok((await direct.innerText('[data-body]')).length > 300)
  await direct.locator('article a[href="/posts/ops-1/"]').click()
  await direct.getByText('正文读取失败，点击重试').waitFor()
  assert.deepEqual(detailRequests, ['/api/planets/ops-1'])
  await direct.unroute('**/api/planets/*')
  await direct.getByText('直接阅读静态版').click()
  await direct.waitForLoadState('load')
  assert.equal(new URL(direct.url()).pathname, '/posts/ops-1/')
  assert.ok((await direct.innerText('#publish-content article')).length > 300)
  await direct.route('**/api/planets/*', (r) => r.abort(), { times: 1 })
  await direct.goto(site + '/posts/local-1/')
  await direct.locator('article a[href="/posts/local-2/"]').click()
  await direct.getByText('正文读取失败，点击重试').press('Enter')
  await direct.waitForSelector('[data-body]')
  assert.equal(await direct.locator('#post-title:focus').count(), 1)
  await direct.locator('article a[href="/posts/local-3/"]').click()
  await direct.waitForSelector('[data-body]')
  let resumeRequest
  const held = new Promise((resolve) => {
    resumeRequest = resolve
  })
  await direct.route(
    '**/api/planets/local-2',
    async (route) => {
      await held
      await route.continue()
    },
    { times: 1 },
  )
  await direct.goBack()
  await direct.getByText('正在读取手记…').waitFor()
  const copyLink = direct.getByRole('button', { name: '复制链接' })
  await copyLink.focus()
  resumeRequest()
  await direct.waitForSelector('[data-body]')
  assert.ok(await copyLink.evaluate((el) => el === document.activeElement))
  await direct.click('#back')
  await direct.waitForSelector('#up')
  await direct.waitForFunction(
    () => document.activeElement === document.querySelector('#map button'),
  )
  await direct.goto(site + '/posts/memory-4/')
  await direct.getByText('补入更正记录', { exact: true }).click()
  assert.match(await direct.innerText('article output'), /^4173/)
  await direct.getByText('只看旧笔记', { exact: true }).click()
  assert.match(await direct.innerText('article output'), /无法确认/)
  await direct.goto(site + '/posts/local-5/')
  const side = direct.getByRole('slider', { name: /正方形边长/ })
  await side.press('Home')
  await side.press('ArrowRight')
  assert.match(
    await direct.innerText('article output'),
    /409,600 像素.*约为.*0\.39 倍/,
  )
  await side.press('Home')
  await direct.locator('article input[type=range]').last().press('End')
  assert.match(
    await direct.innerText('article output'),
    /1,048,576 像素.* 1 倍/,
  )
  for (let i = 0; i < 4; i++) await side.press('ArrowRight')
  assert.match(await direct.innerText('article output'), /4 倍/)
  await direct.goto(site + '/posts/ops-4/')
  for (const value of ['甲', '乙']) {
    await direct.locator('article input[type=file]').setInputFiles(
      ['甲', value].map((text, i) => ({
        name: `${i}.txt`,
        mimeType: 'text/plain',
        buffer: Buffer.from(text),
      })),
    )
    await direct
      .locator('article output')
      .filter({ hasText: value === '甲' ? '摘要一致' : '有差异' })
      .waitFor()
  }
  const picker = direct.locator('article input[type=file]')
  const summaries = direct.locator('article section code')
  assert.equal(await summaries.count(), 2)
  assert.notEqual(
    await summaries.first().textContent(),
    await summaries.last().textContent(),
  )
  const files = ['原件.txt', '副本.txt'].map((name) => ({
    name,
    mimeType: 'text/plain',
    buffer: Buffer.from('abc'),
  }))
  await picker.setInputFiles(files)
  await direct
    .locator('article output')
    .filter({ hasText: '摘要一致' })
    .waitFor()
  for (const file of files)
    assert.ok((await direct.innerText('article section')).includes(file.name))
  assert.deepEqual(
    await summaries.allTextContents(),
    Array(2).fill(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    ),
  )
  await picker.setInputFiles(files[0])
  assert.equal(await summaries.count(), 0)
  await direct.evaluate(() =>
    Object.defineProperty(crypto, 'subtle', { value: undefined }),
  )
  await picker.setInputFiles(files)
  assert.match(await direct.innerText('article output'), /浏览器.*SHA-256/)
  assert.equal(await summaries.count(), 0)
  console.log('四项交互实验通过')
  await direct.close()
  const keyboard = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  })
  await keyboard.goto(site + '/explore/')
  const searchBox = keyboard.locator('dialog input')
  for (const [width, height] of [
    [320, 280],
    [844, 185],
  ]) {
    await keyboard.setViewportSize({ width, height })
    await searchBox.fill('SQLite')
    await keyboard.waitForSelector('dialog mark')
    await keyboard.waitForFunction(
      () => {
        const dialog = document.querySelector('dialog').getBoundingClientRect()
        const section = document
          .querySelector('dialog section')
          .getBoundingClientRect()
        const hit = document
          .querySelector('dialog [data-post]')
          .getBoundingClientRect()
        return (
          hit.bottom <= Math.min(innerHeight, dialog.bottom, section.bottom) &&
          hit.top >= section.top
        )
      },
      undefined,
      { timeout: 2000 },
    )
  }
  const passage = await keyboard.evaluate(async () => {
    const html = await (await fetch('/posts/ops-4/')).text()
    const doc = new DOMParser().parseFromString(html, 'text/html')
    return Array.from(
      doc.querySelectorAll('article p:not(h1 + p), article h2, article pre'),
      (el) => el.textContent,
    ).join('\n')
  })
  for (const [width, height] of [
    [320, 568],
    [844, 390],
  ]) {
    await keyboard.setViewportSize({ width, height })
    await searchBox.fill('')
    await keyboard.keyboard.insertText(passage)
    const result = keyboard.locator('dialog [data-post="/posts/ops-4/"]')
    await result.waitFor()
    await searchBox.press('ArrowDown')
    assert.ok(
      await result.evaluate(
        (el) =>
          el === document.activeElement &&
          el.offsetHeight <= el.parentElement.clientHeight,
      ),
    )
    await result.press('Enter')
    await keyboard.waitForSelector('[data-body]')
    assert.equal(
      await keyboard.evaluate(() => history.state.match),
      passage.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase(),
    )
    await keyboard.goBack()
    await keyboard.waitForSelector('dialog[open]')
  }
  await keyboard.setViewportSize({ width: 1440, height: 900 })
  await searchBox.fill('SQLite')
  await keyboard.waitForSelector('dialog mark')
  await searchBox.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  assert.equal(new URL(keyboard.url()).pathname, '/explore/')
  await searchBox.press('ArrowDown')
  const focusedPost = () =>
    keyboard.evaluate(() => document.activeElement.dataset.post)
  assert.equal(await focusedPost(), '/posts/ops-4/')
  await keyboard.keyboard.press('ArrowDown')
  assert.equal(await focusedPost(), '/posts/ops-5/')
  await keyboard.keyboard.press('ArrowUp')
  await keyboard.keyboard.press('ArrowUp')
  assert.ok(
    await searchBox.evaluate((input) => input === document.activeElement),
  )
  await searchBox.press('Enter')
  await keyboard.waitForSelector('[data-body]')
  assert.equal(new URL(keyboard.url()).pathname, '/posts/ops-4/')
  await keyboard.goBack()
  await keyboard.waitForSelector('dialog section button:focus')
  assert.equal(await focusedPost(), '/posts/ops-4/')
  await searchBox.fill('不存在的手记-000')
  await searchBox.press('Enter')
  assert.equal(new URL(keyboard.url()).pathname, '/explore/')
  for (const id of ['ops-2', 'ops-4']) {
    await keyboard.goto(`${site}/posts/${id}/`)
    await keyboard.waitForSelector('[data-body] pre')
    await keyboard.locator('article a[target="_blank"]').focus()
    await keyboard.keyboard.press('Shift+Tab')
    const code = keyboard.locator('[data-body] pre:focus')
    const rect = await code.boundingBox()
    const bar = await keyboard.locator('#back').boundingBox()
    assert.ok(rect.y >= bar.y + bar.height, `${id} 代码被顶部工具栏遮挡`)
    assert.ok(rect.y + rect.height <= 900)
  }
  await keyboard.close()
  const plain = await browser.newPage({ javaScriptEnabled: false })
  const groups = await (await plain.request.get(site + '/api/galaxies')).json()
  const ids = new Set()
  for (const g of groups)
    for (const post of g.planets) {
      const res = await plain.goto(`${site}/posts/${post.id}/`)
      assert.equal(res.status(), 200)
      assert.ok((await plain.title()).includes(post.title))
      assert.ok((await plain.innerText('body')).length > 300)
      ids.add(post.id)
    }
  assert.equal(ids.size, 24)
  console.log('断网重试与 24 篇无脚本直达通过')
} finally {
  await browser.close()
}
