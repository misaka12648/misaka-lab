import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const site = process.env.SITE || 'http://127.0.0.1:4173'
const shareSite = process.env.EXPECTED_SHARE_ORIGIN || site
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--disable-webgl'],
})
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value) => {
          if (window.delayCopy)
            return new Promise((_, reject) => {
              window.rejectCopy = reject
            })
          if (window.denyCopy) throw Error()
          window.copied = value
        },
      },
    }),
  )
  await page.goto(site + '/explore/')
  await page.waitForSelector('dialog[open]')
  assert.equal(await page.locator('dialog a[href="/feed.xml"]').count(), 1)
  const copyFeed = page.getByRole('button', { name: '复制订阅地址' })
  async function delayCopy(button) {
    await page.evaluate(() => {
      window.delayCopy = true
    })
    await button.click()
  }
  async function rejectLate() {
    await page.evaluate(async () => {
      window.delayCopy = false
      window.rejectCopy(Error())
      await new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      )
    })
  }
  await delayCopy(copyFeed)
  await page.fill('dialog input[type=search]', 'SQLite')
  await rejectLate()
  assert.equal(await page.locator('dialog input[type=search]:focus').count(), 1)
  await page.fill('dialog input[type=search]', '')
  await copyFeed.click()
  assert.equal(
    await page.evaluate(() => window.copied),
    shareSite + '/feed.xml',
  )
  await page.evaluate(() => {
    window.denyCopy = true
  })
  await copyFeed.click()
  const address = page.getByLabel('手动复制订阅地址')
  assert.equal(await address.inputValue(), shareSite + '/feed.xml')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('dialog[open]').count(), 1)
  assert.ok(await copyFeed.evaluate((el) => el === document.activeElement))
  await copyFeed.click()
  const retryFeed = page.getByRole('button', { name: '重试复制订阅地址' })
  await retryFeed.click()
  assert.ok(
    await address.evaluate(
      (el) =>
        el === document.activeElement &&
        el.selectionStart === 0 &&
        el.selectionEnd === el.value.length,
    ),
  )
  await page.evaluate(() => {
    window.denyCopy = false
    window.copied = ''
  })
  await retryFeed.click()
  await address.waitFor({ state: 'hidden' })
  assert.equal(
    await page.evaluate(() => window.copied),
    shareSite + '/feed.xml',
  )
  await page.reload()
  await page.waitForSelector('dialog[open]')
  const { items, urls } = await page.evaluate(async () => {
    async function xml(path) {
      const doc = new DOMParser().parseFromString(
        await (await fetch(path)).text(),
        'application/xml',
      )
      if (doc.querySelector('parsererror')) throw Error(path)
      return doc
    }
    const feed = await xml('/feed.xml'),
      map = await xml('/sitemap.xml')
    return {
      items: [...feed.querySelectorAll('item')].map((el) =>
        ['title', 'link', 'description', 'guid'].map(
          (tag) => el.querySelector(tag).textContent,
        ),
      ),
      urls: [...map.querySelectorAll('loc')].map((el) => el.textContent),
    }
  })
  assert.equal(new Set(items.map((item) => item[1])).size, 24)
  assert.equal(items.length, 24)
  const snapshot = async (path = '') =>
    page.evaluate(async (path) => {
      const doc = path
        ? new DOMParser().parseFromString(
            await (await fetch(path)).text(),
            'text/html',
          )
        : document
      const og = (k) => doc.querySelector(`meta[property="og:${k}"]`).content
      return [
        doc.title,
        doc.querySelector('link[rel=canonical]').href,
        doc.querySelector('meta[name=description]').content,
        og('title'),
        og('url'),
        og('description'),
        og('type'),
      ]
    }, path)
  const directory = await snapshot('/explore/')
  const topics = urls
    .map((url) => new URL(url).pathname)
    .filter((path) => path.startsWith('/sky-map/'))
  assert.equal(new Set(topics).size, 4)
  for (const path of topics) {
    const expected = await snapshot(path)
    for (const suffix of ['', '/']) {
      await page.goto(site + path + suffix)
      await page.waitForSelector('.simple #map button')
      assert.equal(await page.locator('#map button').count(), 6)
      assert.deepEqual(await snapshot(), expected)
    }
  }
  const requests = []
  const plain = await browser.newPage()
  plain.setDefaultTimeout(5000)
  plain.on('request', (request) => {
    if (/\/(api|sky)\/|\/Space-/.test(request.url()))
      requests.push(request.url())
  })
  await plain.goto(site + '/?read=plain')
  await plain.getByText('切换到交互版', { exact: true }).waitFor()
  const scriptBytes = await plain.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((entry) => entry.name.endsWith('.js'))
      .reduce((sum, entry) => sum + entry.decodedBodySize, 0),
  )
  assert.ok(scriptBytes < 32000, `静态阅读脚本过大：${scriptBytes} 字节`)
  for (const path of [
    '/sky-map/memory',
    '/posts/memory-1/',
    '/posts/memory-2/',
    '/explore/',
    '/posts/design-5/',
    '/',
  ]) {
    await plain
      .locator(`#publish-content a[href="${path}?read=plain"]`)
      .first()
      .click()
    assert.equal(plain.url(), site + path + '?read=plain')
    if (path.startsWith('/posts/')) {
      await plain.emulateMedia({ media: 'print' })
      assert.equal(
        await plain.locator('#publish-content nav:visible').count(),
        0,
      )
      assert.equal(
        await plain
          .locator('article')
          .evaluate((article) => getComputedStyle(article, '::before').content),
        '"御坂实验室"',
      )
      await plain.emulateMedia({ media: 'screen' })
    }
    assert.equal(
      new URL(await plain.locator('link[rel=canonical]').getAttribute('href'))
        .search,
      '',
    )
  }
  assert.deepEqual(requests, [])
  await plain.getByText('切换到交互版', { exact: true }).click()
  await plain.waitForSelector('.simple #map button')
  assert.equal(plain.url(), site + '/')
  await plain.close()
  const modes = await browser.newPage({ viewport: { width: 320, height: 568 } })
  modes.setDefaultTimeout(5000)
  await modes.goto(site + '/posts/ops-4/')
  const middle = modes.locator('[data-body] > p').nth(4)
  await middle.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const paragraph = await middle.textContent()
  for (const mode of ['静态版', '交互版']) {
    const toggle = modes.getByText('切换到' + mode, { exact: true })
    const box = await toggle.boundingBox()
    assert.ok(box.y >= 0 && box.y + box.height <= 568, mode)
    await toggle.click()
    const selector =
      mode === '静态版' ? '#publish-content article p' : '[data-body] p'
    const restored = modes.locator(selector).filter({ hasText: paragraph })
    await restored.waitFor()
    const rect = await restored.boundingBox()
    assert.ok(rect.y < 568 && rect.y + rect.height > 60, mode)
  }
  await modes.goto(site + '/posts/design-1/?read=plain')
  await modes.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  )
  await modes.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  )
  await modes.setViewportSize({ width: 568, height: 320 })
  await modes.waitForFunction(
    () => document.documentElement.scrollHeight - innerHeight - scrollY <= 1,
    undefined,
    { timeout: 2000 },
  )
  await modes.setViewportSize({ width: 320, height: 568 })
  await modes.goto(site + '/posts/ops-2/?read=plain')
  const related = modes.locator('article ~ nav a').first()
  await related.evaluate((link) => {
    link.focus()
    link.scrollIntoView({ block: 'end' })
  })
  await modes.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  )
  await modes.setViewportSize({ width: 568, height: 320 })
  await modes.waitForFunction(
    () => {
      const link = document.querySelector('article ~ nav a')
      const rect = link.getBoundingClientRect()
      return (
        link === document.activeElement &&
        rect.top >=
          document.querySelector('nav').getBoundingClientRect().bottom &&
        rect.bottom <= innerHeight
      )
    },
    undefined,
    { timeout: 2000 },
  )
  await modes.close()
  for (const suffix of ['', '?read=plain']) {
    const compact = await browser.newPage({
      viewport: { width: 390, height: 844 },
    })
    await compact.goto(site + '/posts/ops-2/' + suffix)
    const target = compact
      .locator(suffix ? 'article ~ nav a' : '[data-body] pre')
      .first()
    await target.evaluate((el) => {
      el.focus()
      el.scrollIntoView({ block: 'end' })
    })
    await compact.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    )
    await compact.setViewportSize({ width: 390, height: 320 })
    await compact.waitForFunction(
      (el) => {
        const rect = el.getBoundingClientRect()
        const top = (
          document.querySelector('#back')?.parentElement ??
          document.querySelector('nav')
        ).getBoundingClientRect().bottom
        return (
          el === document.activeElement &&
          rect.top >= top - 1 &&
          rect.bottom <= innerHeight + 1
        )
      },
      await target.elementHandle(),
      { timeout: 2000 },
    )
    await compact.close()
  }
  for (const id of ['ops-2', 'ops-4']) {
    await page.goto(`${site}/posts/${id}/`)
    await page.waitForSelector('[data-body] pre code')
    const { body } = await (
      await page.request.get(`${site}/api/planets/${id}`)
    ).json()
    const expected = body
      .replaceAll('\r', '')
      .split(/^```[^\n]*\n?/gm)[1]
      .trimEnd()
    const button = page.getByRole('button', { name: '复制代码', exact: true })
    assert.equal(await button.count(), 1)
    await button.click()
    assert.equal(await page.evaluate(() => window.copied), expected)
    await page.evaluate(() => {
      window.denyCopy = true
    })
    await button.press('Enter')
    await page.getByText('已选中，请手动复制').waitFor()
    assert.equal(await page.evaluate(() => getSelection().toString()), expected)
    await page.emulateMedia({ media: 'print' })
    assert.equal(await button.isVisible(), false)
    assert.ok(await page.locator('[data-body] pre code').isVisible())
    await page.emulateMedia({ media: 'screen' })
  }
  await page.goto(site + '/posts/local-5/')
  await page.getByText('切换到静态版', { exact: true }).click()
  await page.waitForSelector('#publish-content article')
  await page.getByText('切换到交互版', { exact: true }).click()
  await page.getByRole('slider', { name: /同时生成/ }).press('End')
  assert.match(await page.locator('article output').innerText(), /4 倍/)
  assert.equal(page.url(), site + '/posts/local-5/')
  await page.goto(site + '/explore/')
  await page.waitForSelector('dialog[open]')
  for (const [title, url, description, guid] of items) {
    const path = new URL(url).pathname
    assert.equal(url, guid)
    assert.ok(urls.includes(url))
    const heading = title + ' · 御坂实验室'
    const expected = [
      heading,
      url,
      description,
      heading,
      url,
      description,
      'article',
    ]
    assert.deepEqual(await snapshot(path), expected)
    await page
      .locator('dialog section button')
      .filter({ hasText: title })
      .click()
    await page.waitForSelector('[data-body]')
    assert.equal(new URL(page.url()).pathname, path)
    assert.deepEqual(await snapshot(), expected)
    const [published, rendered] = await page.evaluate(async (path) => {
      const doc = new DOMParser().parseFromString(
        await (await fetch(path)).text(),
        'text/html',
      )
      const blocks = (root, selector) =>
        [...root.querySelectorAll(selector)].map((el) =>
          el.textContent.replace(/\s+/g, ' ').trim(),
        )
      // 静态页标题后的首段单独展示主题名。
      return [
        blocks(doc, 'article p:not(h1 + p), article h2, article pre'),
        blocks(document, '[data-body] p, [data-body] h3, [data-body] pre'),
      ]
    }, path)
    assert.deepEqual(published, rendered, path)
    await page.getByText('复制链接', { exact: true }).click()
    assert.equal(await page.evaluate(() => window.copied), shareSite + path)
    await page.goBack()
    await page.waitForSelector('dialog[open]')
    assert.deepEqual(await snapshot(), directory)
  }
  await page.goto(site + '/posts/ops-4/?utm_source=example#test')
  await page.waitForSelector('article [data-body] p')
  for (const name of ['复制链接', '复制代码']) {
    await delayCopy(page.getByRole('button', { name, exact: true }))
    const selected = await page
      .locator('article [data-body] p')
      .first()
      .evaluate((el) => {
        window.getSelection().selectAllChildren(el)
        return window.getSelection().toString()
      })
    await rejectLate()
    assert.equal(
      await page.evaluate(() => window.getSelection().toString()),
      selected,
    )
    assert.equal(await page.locator('#article-address').count(), 0)
  }
  const readPosition = () =>
    page.locator('article').evaluate((el) => el.scrollTop)
  await page.locator('article').evaluate((el) => {
    el.scrollTop = el.scrollHeight - el.clientHeight - 90
  })
  const beforeCopy = await readPosition()
  assert.ok(beforeCopy > 0)
  // 定位器自动滚动吸顶按钮会改变阅读位置，直接点击当前可见的按钮中心。
  async function clickVisibleTool(name) {
    const box = await page
      .getByRole('button', { name, exact: true })
      .boundingBox()
    assert.ok(box)
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }
  await page.evaluate(() => {
    window.denyCopy = true
  })
  await clickVisibleTool('复制链接')
  assert.equal(
    await page.getByLabel('请手动复制文章链接').inputValue(),
    shareSite + '/posts/ops-4/',
  )
  assert.equal(await readPosition(), beforeCopy)
  await page.keyboard.press('Escape')
  await page.getByLabel('请手动复制文章链接').waitFor({ state: 'hidden' })
  assert.equal(await readPosition(), beforeCopy)
  await clickVisibleTool('复制链接')
  await page.getByLabel('请手动复制文章链接').waitFor()
  await clickVisibleTool('收起')
  assert.equal(await readPosition(), beforeCopy)
  await clickVisibleTool('复制链接')
  await page.getByLabel('请手动复制文章链接').waitFor()
  await page.evaluate(() => {
    window.denyCopy = false
  })
  await clickVisibleTool('重试复制')
  await page.getByLabel('请手动复制文章链接').waitFor({ state: 'hidden' })
  assert.equal(await readPosition(), beforeCopy)
  assert.equal(
    await page.evaluate(() => window.copied),
    shareSite + '/posts/ops-4/',
  )
  console.log(
    '24 篇文章的站内跳转、静态页面、RSS 和站点地图一致，复制链接与拒绝授权降级通过',
  )
} finally {
  await browser.close()
}
