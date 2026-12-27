import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'

const moduleTag =
  '<script type="module" crossorigin src="/assets/app.js"></script>'
const stylesheet = '<link rel="stylesheet" crossorigin href="/assets/app.css">'
const template = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta
      name="description"
      content="旧描述"
    />
    <title>御坂实验室</title>
    ${moduleTag}
    ${stylesheet}
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`
const catalog = Array.from({ length: 4 }, (_, group) => ({
  id: `group-${group}`,
  name: `主题 ${group} & 实践`,
  planets: Array.from({ length: 6 }, (_, post) => ({
    id: `post-${group}-${post}`,
    name: `手记 ${post}`,
    title: `手记 ${group}-${post} <测试> "标题" & '$&'`,
  })),
}))
const ids = catalog.flatMap(({ planets }) => planets.map(({ id }) => id))
const article = [
  '用 `示例` 验证 "摘要" & <标签>。',
  '',
  '## 检查 <输入>',
  '',
  '这是第一行。',
  '这是第二行。 <script>alert(1)</script> [链接](javascript:alert(1))',
  '',
  '```html',
  '  <img src=x onerror=alert(1)> & $&',
  '## 这里是代码',
  '```',
  '',
  '## 核对结果',
  '保留 `const x = "<x>"`。',
].join('\r\n')

function fixture(t, { missing, siteUrl } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'lab-publish-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const frontend = join(root, 'frontend')
  const dist = join(frontend, 'dist')
  function write(path, value) {
    const file = join(root, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, value)
  }
  write('frontend/dist/index.html', template)
  write('frontend/dist/assets/app.js', '// fixture React entry')
  write('backend/catalog.json', JSON.stringify(catalog))
  for (const id of ids) {
    if (id !== missing) write(`backend/posts/${id}.md`, article)
  }
  const script = join(frontend, 'scripts', 'publish.mjs')
  mkdirSync(dirname(script), { recursive: true })
  copyFileSync(new URL('../scripts/publish.mjs', import.meta.url), script)
  return {
    run(override = siteUrl) {
      const env = { ...process.env }
      delete env.SITE_URL
      if (override !== undefined) env.SITE_URL = override
      return spawnSync(process.execPath, ['scripts/publish.mjs'], {
        cwd: frontend,
        env,
        encoding: 'utf8',
      })
    },
    read: (file) => readFileSync(join(dist, file), 'utf8'),
  }
}

function runSuccessfully(publish, siteUrl) {
  const result = publish.run(siteUrl)
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr)
}

function rootContent(html) {
  const root = html.match(/<div id="root">([\s\S]*?)<\/div>/)
  assert.ok(root, '应保留 #root')
  return root[1]
}

test('生成 24 篇可索引文章及无脚本目录', (t) => {
  const publish = fixture(t)
  runSuccessfully(publish)

  const home = publish.read('index.html')
  const explore = publish.read('explore/index.html')
  assert.match(rootContent(home), /href="\/explore\/"/)
  assert.match(rootContent(explore), /<h1>探索目录<\/h1>/)
  assert.match(rootContent(explore), /<h2>主题 0 &amp; 实践<\/h2>/)
  assert.match(rootContent(explore), /href="\/"/)
  assert.match(rootContent(explore), /href="\/feed\.xml">订阅手记/)
  assert.match(explore, /<title>探索目录 · 御坂实验室<\/title>/)
  assert.match(explore, /<meta name="description" content="[^"\n]+"/)
  assert.match(
    explore,
    /property="og:url" content="http:\/\/127\.0\.0\.1:4173\/explore\/"/,
  )

  for (const id of ids) {
    const page = publish.read(`posts/${id}/index.html`)
    const title = `手记 ${id.slice(5)} &lt;测试&gt; &quot;标题&quot; &amp; &apos;$&amp;&apos;`
    const canonical = `http://127.0.0.1:4173/posts/${id}/`
    assert.ok(page.includes(`<title>${title} · 御坂实验室</title>`), id)
    assert.ok(page.includes(`<h1>${title}</h1>`), id)
    assert.ok(page.includes(`rel="canonical" href="${canonical}"`), id)
    assert.ok(page.includes(`property="og:url" content="${canonical}"`), id)
    assert.ok(page.includes('property="og:type" content="article"'), id)
    assert.ok(
      page.includes(`property="og:title" content="${title} · 御坂实验室"`),
      id,
    )
    assert.ok(
      page.includes(
        'name="description" content="用 示例 验证 &quot;摘要&quot; &amp; &lt;标签&gt;。"',
      ),
      id,
    )
    assert.ok(
      page.includes(
        'property="og:description" content="用 示例 验证 &quot;摘要&quot; &amp; &lt;标签&gt;。"',
      ),
      id,
    )
    assert.equal((page.match(/name="description"/g) || []).length, 1)
    const content = rootContent(page)
    assert.match(content, /<main\b[^>]*>[\s\S]+<article>/)
    assert.match(content, /href="\/explore\/"/)
    assert.match(content, /href="\/"/)
    assert.ok(rootContent(explore).includes(`href="/posts/${id}/"`), id)
  }

  for (const page of [
    home,
    explore,
    publish.read(`posts/${ids[0]}/index.html`),
  ]) {
    assert.ok(page.includes(moduleTag))
    assert.ok(page.includes(stylesheet))
  }
  assert.equal(publish.read('assets/app.js'), '// fixture React entry')
})

test('将正文渲染为安全的段落、标题和代码', (t) => {
  const publish = fixture(t)
  runSuccessfully(publish)
  const body = rootContent(publish.read(`posts/${ids[0]}/index.html`))

  assert.match(body, /<p>用 <code>示例<\/code> 验证/)
  assert.match(body, /<h2>检查 &lt;输入&gt;<\/h2>/)
  assert.match(body, /<p>这是第一行。 这是第二行。 &lt;script&gt;/)
  assert.match(
    body,
    /<pre><code>  &lt;img src=x onerror=alert\(1\)&gt; &amp; \$&amp;\n## 这里是代码<\/code><\/pre>/,
  )
  assert.match(body, /<h2>核对结果<\/h2>/)
  assert.doesNotMatch(body, /<(?:script|img)\b|href="javascript:/i)
  assert.match(body, /href="\/posts\/post-0-1\/"/)
})

test('按照 SITE_URL 生成 RSS 和站点地图', (t) => {
  const publish = fixture(t, {
    siteUrl: 'https://lab.example.test/journal&notes/',
  })
  runSuccessfully(publish)
  const feed = publish.read('feed.xml')
  const sitemap = publish.read('sitemap.xml')
  const site = 'https://lab.example.test/journal&amp;notes/'
  const routes = [
    '',
    'explore/',
    ...catalog.map((g) => `sky-map/${g.id}`),
    ...ids.map((id) => `posts/${id}/`),
  ]
  for (const group of catalog) {
    const page = publish.read(`sky-map/${group.id}/index.html`)
    assert.equal(
      (rootContent(page).match(/<li>/g) || []).length,
      group.planets.length,
    )
    for (const post of group.planets)
      assert.ok(rootContent(page).includes(`posts/${post.id}/`))
  }

  assert.match(
    feed,
    /^<\?xml version="1.0" encoding="UTF-8"\?>\n<rss version="2.0"/,
  )
  assert.ok(feed.includes(`<link>${site}</link>`))
  assert.ok(feed.includes(`href="${site}feed.xml"`))
  assert.match(
    feed,
    /<title>手记 0-0 &lt;测试&gt; &quot;标题&quot; &amp; &apos;\$&amp;&apos;<\/title>/,
  )
  assert.match(
    feed,
    /<description>用 示例 验证 &quot;摘要&quot; &amp; &lt;标签&gt;。<\/description>/,
  )
  assert.equal((feed.match(/<item>/g) || []).length, 24)
  for (const id of ids) {
    const url = `${site}posts/${id}/`
    assert.ok(feed.includes(`<link>${url}</link>`), id)
    assert.ok(feed.includes(`<guid isPermaLink="true">${url}</guid>`), id)
  }
  assert.match(
    sitemap,
    /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/,
  )
  assert.deepEqual(
    [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]),
    routes.map((path) => `${site}${path}`),
  )
  assert.doesNotMatch(feed + sitemap, /<(?:lastmod|pubDate|lastBuildDate)>/)
  const page = publish.read(`posts/${ids[0]}/index.html`)
  assert.ok(page.includes(`rel="canonical" href="${site}posts/${ids[0]}/"`))
  assert.match(rootContent(page), /href="\/journal&amp;notes\/explore\/"/)
})

test('同一构建产物连续执行两次时输出逐字相同', (t) => {
  const publish = fixture(t)
  const files = [
    'index.html',
    'explore/index.html',
    'feed.xml',
    'sitemap.xml',
    'robots.txt',
    ...ids.map((id) => `posts/${id}/index.html`),
  ]
  runSuccessfully(publish)
  const first = files.map(publish.read)
  runSuccessfully(publish)
  assert.deepEqual(files.map(publish.read), first)

  runSuccessfully(publish, 'https://lab.example.test/')
  assert.equal(
    publish.read('robots.txt'),
    'User-agent: *\nAllow: /\n\nSitemap: https://lab.example.test/sitemap.xml\n',
  )
  assert.ok(
    publish
      .read('index.html')
      .includes('rel="canonical" href="https://lab.example.test/"'),
  )
  for (const file of files) {
    assert.doesNotMatch(publish.read(file), /127\.0\.0\.1:4173/, file)
  }
})

test('缺少文章时报告文件并保留首页模板', (t) => {
  const publish = fixture(t, { missing: 'post-0-0' })
  const result = publish.run()
  assert.ifError(result.error)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /posts[\\/]post-0-0\.md/)
  assert.equal(publish.read('index.html'), template)
  assert.throws(() => publish.read('feed.xml'), { code: 'ENOENT' })
})
