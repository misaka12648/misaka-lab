import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const site = process.env.SITE || 'http://127.0.0.1:4173'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  for (const javaScriptEnabled of [false, true]) {
    const page = await browser.newPage({ javaScriptEnabled })
    await page.goto(site + '/404.html')
    for (const [width, height] of [
      [740, 320],
      [568, 320],
      [320, 568],
    ]) {
      await page.setViewportSize({ width, height })
      assert.ok(
        await page
          .locator('nav')
          .evaluate(
            (nav) =>
              nav.getBoundingClientRect().bottom <= innerHeight &&
              document.documentElement.scrollWidth <= innerWidth,
          ),
      )
    }
    await page.getByRole('link', { name: '浏览手记' }).click()
    if (javaScriptEnabled)
      await page.waitForSelector('dialog input[type=search]')
    else
      assert.equal(await page.locator('a[href^="/posts/"]:visible').count(), 24)
    await page.close()
  }
  for (const missing of [['any'], ['timeout'], ['any', 'timeout']]) {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    })
    page.setDefaultTimeout(5000)
    await page.addInitScript((methods) => {
      for (const name of methods) delete AbortSignal[name]
    }, missing)
    await page.goto(site + '/explore/')
    await page.fill('dialog input', 'SQLite')
    const hit = page.locator('dialog button[data-post="/posts/ops-4/"] mark')
    await hit.first().click()
    await page.waitForSelector('article [data-body]')
    assert.match(await page.innerText('[data-body]'), /SQLite/)
    await page.locator('article a[href="/posts/ops-1/"]').click()
    await page.waitForSelector('article [data-body]')
    assert.equal(new URL(page.url()).pathname, '/posts/ops-1/')
    await page.close()
    console.log(
      '缺少 AbortSignal.' +
        missing.join('、') +
        ' 时目录、搜索、正文和相关文章通过',
    )
  }
  for (const action of [
    'scroll',
    'focus',
    'select',
    'retry',
    'end',
    'end-retry',
  ]) {
    const retry = action.endsWith('retry')
    const page = await browser.newPage({
      viewport: { width: 320, height: 568 },
    })
    page.setDefaultTimeout(5000)
    let release
    const wait = new Promise((resolve) => {
      release = resolve
    })
    await page.route(
      '**/api/galaxies',
      async (route) => {
        await wait
        if (retry) return route.fulfill({ status: 503, body: '' })
        await route.continue()
      },
      { times: 1 },
    )
    const article = action === 'select' || action.startsWith('end')
    await page.goto(site + (article ? '/posts/ops-4/' : '/explore/'))
    const before = await page.evaluate((action) => {
      if (action.startsWith('end'))
        window.scrollTo(0, document.body.scrollHeight)
      if (action === 'scroll' || action === 'retry') window.scrollTo(0, 450)
      if (action === 'focus')
        document.querySelector('#publish-content li a').focus()
      if (action === 'select')
        getSelection().selectAllChildren(document.querySelector('article h1'))
      return [
        scrollY,
        document.activeElement.href ?? '',
        getSelection().toString(),
      ]
    }, action)
    const loaded = page.waitForResponse('**/api/galaxies')
    release()
    await loaded
    await page.waitForSelector(
      'dialog[open], #publish-content button, [data-body]',
    )
    assert.deepEqual(
      await page.evaluate(() => [
        scrollY,
        document.activeElement.href ?? '',
        getSelection().toString(),
      ]),
      before,
      action,
    )
    await page
      .getByRole('button', {
        name: retry ? /点击重试/ : '切换到交互版',
      })
      .click()
    await page.waitForSelector(article ? '[data-body]' : 'dialog input')
    if (action.startsWith('end')) {
      assert.ok(
        await page
          .locator('[data-body] > p')
          .last()
          .evaluate((el) => {
            const rect = el.getBoundingClientRect()
            return rect.top < innerHeight && rect.bottom > 0
          }),
        action,
      )
    }
    await page.close()
  }
  for (const extension of ['js', 'css']) {
    const page = await browser.newPage({
      viewport: { width: 390, height: 650 },
    })
    const pattern = `**/assets/App-*.${extension}`
    let blocked = false
    await page.route(pattern, (route) => {
      blocked = true
      return route.abort()
    })
    await page.goto(site + '/posts/ops-4/?read=plain')
    await page.evaluate(() => scrollTo(0, 620))
    await page.getByText('切换到交互版').click()
    await page.waitForLoadState('networkidle')
    assert.ok(blocked)
    assert.ok((await page.innerText('#publish-content article')).length > 300)
    assert.ok(
      Math.abs((await page.evaluate(() => scrollY)) - 620) < 3,
      extension,
    )
    await page.evaluate(() => scrollBy(0, 400))
    const paragraph = await page.evaluate(
      () =>
        [
          ...document.querySelectorAll('article p, article h2, article pre'),
        ].find((el) => el.getBoundingClientRect().bottom >= innerHeight / 2)
          .textContent,
    )
    await page.unroute(pattern)
    await page.getByText('重试交互版').click()
    await page.waitForSelector('[data-body]')
    await page.waitForFunction(
      (text) =>
        [...document.querySelectorAll('[data-body] > *')].some((el) => {
          const rect = el.getBoundingClientRect()
          return (
            el.textContent.includes(text) &&
            rect.top < innerHeight &&
            rect.bottom > 60
          )
        }),
      paragraph,
      { timeout: 3000 },
    )
    await page.close()
  }
  for (const failures of [
    ['stylesheet'],
    ['script'],
    ['script', 'stylesheet'],
  ]) {
    const page = await browser.newPage({
      viewport: { width: 320, height: 568 },
    })
    page.setDefaultTimeout(8000)
    const blocked = new Set()
    const requests = []
    page.on('request', (request) => {
      if (/\/(api|sky)\/|\/assets\/Space-/.test(request.url()))
        requests.push(request.url())
    })
    await page.route('**/assets/*', (route) => {
      const type = route.request().resourceType()
      if (!failures.includes(type)) return route.continue()
      blocked.add(type)
      return route.abort()
    })
    await page.goto(site + '/')
    assert.deepEqual(blocked, new Set(failures))
    assert.deepEqual(requests, [])
    await page.getByRole('link', { name: '探索目录' }).click()
    assert.equal(await page.locator('#publish-content li a').count(), 24)
    await page.locator('a[href="/posts/ops-4/"]').click()
    assert.ok((await page.innerText('#publish-content article')).length > 300)
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      320,
    )
    assert.equal(
      await page.evaluate(
        () => getComputedStyle(document.body).backgroundColor,
      ),
      'rgb(2, 5, 12)',
    )
    assert.deepEqual(requests, [])
    await page.unrouteAll()
    await page.reload()
    await page.locator('article [data-body]').waitFor()
    await page.close()
  }
  console.log('脚本、样式表分别或同时失败时静态导航与恢复通过')
} finally {
  await browser.close()
}
