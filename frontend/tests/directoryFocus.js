import assert from 'node:assert/strict'

function focusedAndVisible(el) {
  const frame = el.parentElement.getBoundingClientRect()
  const rect = el.getBoundingClientRect()
  return (
    el === document.activeElement &&
    rect.top >= frame.top - 1 &&
    rect.bottom <= frame.bottom + 1
  )
}

export async function directoryFocus(browser, site) {
  const blocked = await browser.newPage()
  try {
    blocked.setDefaultTimeout(5000)
    const errors = []
    blocked.on('pageerror', (error) => errors.push(error.message))
    await blocked.addInitScript(() => {
      history.replaceState = () => {
        throw new DOMException('历史写入受限', 'SecurityError')
      }
      // 有些浏览器会静默忽略过于频繁的导航。
      history.pushState = () => {}
      Object.defineProperty(window, 'sessionStorage', {
        get() {
          throw new DOMException('存储不可用', 'SecurityError')
        },
      })
    })
    await blocked.goto(site + '/explore/')
    await blocked.getByRole('button', { name: '可体验', exact: true }).click()
    assert.equal(await blocked.locator('button[data-post]').count(), 4)
    await blocked.click('button[data-post="/posts/ops-4/"]')
    await blocked.waitForURL(site + '/posts/ops-4/')
    await blocked.click('article a[href="/posts/ops-1/"]')
    await blocked.waitForURL(site + '/posts/ops-1/')
    await blocked.waitForSelector('article [data-body] p')
    await blocked.goBack({ waitUntil: 'commit' })
    const related = blocked.locator('article a[href="/posts/ops-1/"]:focus')
    await related.waitFor()
    assert.ok(
      await related.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return el.contains(
          document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
        )
      }),
    )
    await blocked.reload()
    await blocked.waitForSelector('article [data-body] p')
    assert.equal(await related.count(), 0)
    await blocked.click('article a[href="/posts/ops-1/"]')
    await blocked.waitForURL(site + '/posts/ops-1/')
    await blocked.click('#back')
    await blocked.waitForURL(/\/sky-map\/ops\/?$/)
    await blocked.waitForSelector('#up')
    await blocked.goto(site + '/explore/')
    const last = blocked.locator('button[data-post]').last()
    await blocked.waitForSelector('dialog input:focus')
    const path = await last.getAttribute('data-post')
    await last.press('Enter')
    for (let round = 0; round < 2; round++) {
      // 往返缓存恢复时不依赖再次触发 load。
      if (round) await blocked.goForward({ waitUntil: 'commit' })
      await blocked.waitForURL(site + path, { waitUntil: 'commit' })
      await blocked.waitForSelector('article [data-body] p')
      await blocked.goBack({ waitUntil: 'commit' })
      await blocked.waitForSelector('dialog button[data-post]:focus')
      assert.ok(await last.evaluate(focusedAndVisible))
    }
    await blocked.reload()
    await blocked.waitForSelector('dialog input:focus')
    assert.deepEqual(errors, [])
  } finally {
    await blocked.close()
  }
  const restricted = await browser.newPage()
  try {
    await restricted.addInitScript(() => {
      Object.defineProperty(window, 'sessionStorage', {
        get() {
          throw new DOMException('存储不可用', 'SecurityError')
        },
      })
      const replace = history.replaceState.bind(history)
      let writes = 0
      history.replaceState = (...args) => {
        if (++writes > 100)
          throw new DOMException('历史写入过快', 'SecurityError')
        return replace(...args)
      }
    })
    await restricted.goto(site + '/explore/')
    const field = restricted.locator('dialog input')
    await field.pressSequentially('test'.repeat(60))
    await field.fill('SQLite')
    await restricted
      .locator('button[data-post="/posts/ops-4/"] mark')
      .first()
      .click()
    await restricted.waitForSelector('[data-body]', { timeout: 3000 })
    await restricted.waitForTimeout(600)
    assert.equal(
      await restricted.evaluate(() => history.state?.query),
      undefined,
    )
    await restricted.click('#back')
    assert.equal(await field.inputValue(), 'SQLite')
    await field.fill('ComfyUI')
    await field.fill('Hindsight')
    await restricted.waitForFunction(
      () => history.state?.query === 'Hindsight',
      null,
      { timeout: 2000 },
    )
    await restricted.reload()
    assert.equal(await field.inputValue(), 'Hindsight')
  } finally {
    await restricted.close()
  }
  const page = await browser.newPage()
  try {
    await page.goto(site + '/explore/')
    const topics = page.locator('dialog button[aria-pressed]')
    const visible = (el) => {
      const frame = el.parentElement.getBoundingClientRect()
      const rect = el.getBoundingClientRect()
      return rect.left >= frame.left - 1 && rect.right <= frame.right + 1
    }
    for (const action of ['focus', 'input', 'reload']) {
      await page.setViewportSize({ width: 844, height: 390 })
      await topics.last().click()
      if (action === 'focus') await page.keyboard.press('Shift+Tab')
      else await page.locator('dialog input').focus()
      await page.setViewportSize({ width: 320, height: 280 })
      if (action === 'reload') await page.reload()
      const target = action === 'focus' ? topics.nth(4) : topics.last()
      await target.waitFor()
      await page.waitForFunction(visible, await target.elementHandle(), {
        timeout: 2000,
      })
      assert.equal(await topics.last().getAttribute('aria-pressed'), 'true')
      if (action === 'focus')
        assert.ok(await target.evaluate((el) => el === document.activeElement))
    }
  } finally {
    await page.close()
  }
  const catalog = await browser.newPage({
    viewport: { width: 390, height: 844 },
  })
  try {
    let resumeIndex
    const delayed = new Promise((resolve) => (resumeIndex = resolve))
    await catalog.route('**/api/search-index', async (route) => {
      await delayed
      await route.continue()
    })
    try {
      await catalog.goto(site + '/explore/')
      await catalog.waitForSelector('dialog input:focus')
      await catalog.fill('dialog input', '哪些')
      await catalog.keyboard.press('ArrowDown')
      const chosen = catalog.locator('button[data-post="/posts/memory-2/"]')
      assert.ok(await chosen.evaluate(focusedAndVisible))
      resumeIndex()
      await catalog.waitForSelector('dialog section mark')
      assert.ok(await chosen.evaluate(focusedAndVisible))
      await catalog.keyboard.press('Enter')
      await catalog.waitForURL(site + '/posts/memory-2/')
      await catalog.waitForSelector('article [data-body] p')
      assert.equal(
        await catalog.locator('#post-title').textContent(),
        '哪些信息值得长期保存',
      )
    } finally {
      resumeIndex()
      await catalog.unroute('**/api/search-index')
    }
    await catalog.goto(site + '/explore/')
    await catalog.waitForSelector('dialog input:focus')
    const input = catalog.locator('dialog input')
    await input.fill('时才有具体位置可以指。')
    const largeText = await catalog.addStyleTag({
      content: `article #back, article #back ~ :is(button,a) {font-size:26px!important}
        article [data-body] p {font-size:32px!important}`,
    })
    await catalog.setViewportSize({ width: 390, height: 180 })
    await catalog
      .locator('button[data-post="/posts/design-1/"] mark')
      .first()
      .click()
    await catalog.waitForFunction(() => CSS.highlights.get('search-hit')?.size)
    assert.ok(
      await catalog.evaluate(() => {
        const line = CSS.highlights
          .get('search-hit')
          .values()
          .next()
          .value.getClientRects()[0]
        const tools = document
          .querySelector('#back')
          .parentElement.getBoundingClientRect()
        return line.top >= tools.bottom && line.bottom <= innerHeight
      }),
      '放大字号时首个命中行应完整显示在工具栏下方',
    )
    await largeText.evaluate((el) => el.remove())
    await catalog.setViewportSize({ width: 390, height: 844 })
    await catalog.click('#back')
    await catalog
      .locator('button[data-post="/posts/design-1/"] mark')
      .first()
      .click()
    await catalog.waitForFunction(() => CSS.highlights.get('search-hit')?.size)
    await catalog.setViewportSize({ width: 390, height: 240 })
    await catalog.waitForFunction(
      () => {
        const range = CSS.highlights.get('search-hit').values().next().value
        const rect = range.getClientRects()[0]
        return rect.top >= 44 && rect.bottom <= innerHeight
      },
      null,
      { timeout: 2000 },
    )
    await catalog.locator('article').evaluate((el) => {
      el.scrollTop = 0
    })
    await catalog.setViewportSize({ width: 390, height: 200 })
    await catalog.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    )
    assert.equal(
      await catalog.locator('article').evaluate((el) => el.scrollTop),
      0,
    )
    await catalog.setViewportSize({ width: 390, height: 844 })
    await catalog.click('#back')
    await catalog.waitForSelector('button[data-post="/posts/design-1/"]:focus')
    await catalog.goto('about:blank')
    await catalog.goto(site + '/explore/')
    await catalog.waitForSelector('dialog input:focus')
    await catalog.evaluate(() => {
      const replace = history.replaceState.bind(history)
      window.historyWrites = 0
      history.replaceState = (...args) => {
        window.historyWrites++
        return replace(...args)
      }
    })
    await input.pressSequentially('test'.repeat(60))
    await input.fill('SQLite')
    assert.equal(await catalog.evaluate(() => window.historyWrites), 1)
    await catalog.reload()
    assert.equal(await input.inputValue(), 'SQLite')
    await catalog
      .locator('button[data-post="/posts/ops-4/"] mark')
      .first()
      .click()
    await catalog.waitForSelector('[data-body]')
    await catalog.click('#back')
    await catalog.waitForSelector('button[data-post="/posts/ops-4/"]:focus')
    const depth = await catalog.evaluate(() => history.length)
    for (const term of ['', 'ComfyUI', '']) {
      await input.fill(term)
      await catalog.reload()
      assert.equal(await input.inputValue(), term)
      await catalog.waitForSelector('dialog input:focus')
      assert.equal(await catalog.evaluate(() => history.length), depth)
      assert.equal(catalog.url(), site + '/explore/')
    }
    for (let i = 0; i < 5; i++) await catalog.keyboard.press('ArrowDown')
    const result = catalog.locator('dialog [data-post]').nth(4)
    const resize = async (width, height) => {
      await catalog.setViewportSize({ width, height })
      await catalog.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          ),
      )
    }
    for (const [width, height] of [
      [844, 390],
      [390, 844],
      [390, 300],
    ]) {
      await resize(width, height)
      assert.ok(
        await result.evaluate(focusedAndVisible),
        `${width}×${height} 换屏后应看到选中的目录条目`,
      )
    }
    await catalog.locator('dialog section').evaluate((el) => {
      return new Promise((done) => {
        el.addEventListener('scroll', done, { once: true })
        el.scrollTop = el.scrollHeight
      })
    })
    await resize(390, 340)
    assert.ok(
      await result.evaluate(
        (el) =>
          el.getBoundingClientRect().bottom <
          el.parentElement.getBoundingClientRect().top,
      ),
      '手动滚离后不应拉回原条目',
    )
    await resize(390, 844)
    await catalog.fill('dialog input', '的')
    await catalog.waitForSelector('dialog mark')
    const rows = catalog.locator('dialog [data-post]')
    const count = await rows.count()
    for (let i = 0; i < count; i++) {
      await catalog.keyboard.press('ArrowDown')
      await resize(844, 390)
      assert.ok(
        await rows.nth(i).evaluate(focusedAndVisible),
        `搜索结果 ${i + 1} 换屏后应完整可见`,
      )
      await resize(390, 844)
    }
  } finally {
    await catalog.close()
  }
  for (const [width, height] of [
    [320, 568],
    [844, 390],
    [1440, 900],
  ]) {
    const page = await browser.newPage({ viewport: { width, height } })
    page.setDefaultTimeout(6000)
    let release
    const gate = new Promise((resolve) => (release = resolve))
    try {
      await page.goto(site + '/explore/')
      await page.fill('dialog input', 'sqlite')
      const hit = page.locator('dialog [data-post="/posts/ops-4/"]')
      await hit.locator('mark').click()
      await page.waitForSelector('[data-body]')
      await page.reload()
      await page.waitForSelector('[data-body]')
      await page.route('**/api/search-index', async (route) => {
        await gate
        await route.continue()
      })
      const request = page.waitForRequest('**/api/search-index')
      await page.click('#back')
      await request
      await page.waitForSelector('dialog input:focus')
      assert.equal(await hit.count(), 0)
      await page.keyboard.press('Tab')
      const topic = page.locator('dialog button[aria-pressed]:focus')
      assert.equal(await topic.innerText(), '全部')
      release()
      await hit.locator('mark').waitFor()
      await page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          ),
      )
      assert.equal(
        await topic.count(),
        1,
        `${width} 正文索引到达后应保留用户选择的焦点`,
      )
      console.log(width, '延迟索引保留目录键盘焦点')
      await page.unroute('**/api/search-index')
      await page.route('**/api/search-index', (route) => route.abort(), {
        times: 1,
      })
      await page.goto(site + '/explore/')
      await page.fill('dialog input', 'sqlite')
      const retry = page.getByText('正文搜索暂不可用，点击重试')
      await retry.press('Enter')
      await hit.locator('mark').waitFor()
      assert.equal(
        await page.locator('dialog input:focus').count(),
        1,
        '重试后应聚焦搜索框',
      )
      await page.keyboard.press('ArrowDown')
      assert.equal(await page.locator('dialog section button:focus').count(), 1)
    } finally {
      release()
      await page.close()
    }
  }
}
