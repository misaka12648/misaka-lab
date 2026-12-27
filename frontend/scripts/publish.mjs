import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const backend = new URL('../../backend/', import.meta.url)
const siteName = '御坂实验室'
const siteDescription = '从长期记忆到智能运维，探索一个人借助人工智能能走多远。'
const exploreTitle = '探索目录'
const explorePath = 'explore/'
const exploreDescription =
  '按主题浏览御坂实验室的手记，探索长期记忆、本地生成、智能运维与设计体系。'
const entities = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
}
const escape = (text) =>
  text.replace(/[&<>"']/g, (character) => entities[character])
const rootPattern = /(<div\s+id=["']root["']\s*>)[\s\S]*?<\/div>/i
const headPattern = /(<head\b[^>]*>)([\s\S]*?)<\/head>/i

// The built app styles these elements globally for the star map.
const staticStyle = `<style id="publish-static">
    @media screen {
      :where(body) { margin: 0; color: #f3f5ff; background: #02050c; color-scheme: dark; }
    }
    #publish-content { height: auto; min-height: 0; overflow: visible; max-width: 72ch; margin: auto; padding: 2rem 1.25rem; line-height: 1.7; overflow-wrap: anywhere; }
    #publish-content h1 { position: static; pointer-events: auto; font-size: 2rem; }
    #publish-content article { position: static; transform: none; width: auto; max-height: none; overflow: visible; }
    #publish-content article h2 { font-size: 1.4rem; margin: 1.5em 0 0.5em; }
    #publish-content section { max-height: none; overflow: visible; margin-block: 1.5em; }
    #publish-content nav { margin-block: 1em; }
    #publish-content a { color: var(--gold, #ffdfad); }
    #publish-content pre { overflow-x: auto; padding: 0.75em; background: #131a28; }
    #publish-content pre code { color: #f3f5ff; }
  </style>`

function siteRoot(value) {
  const url = new URL(value)
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      'SITE_URL 必须是无凭据、查询参数和片段的 HTTP(S) 站点根地址。',
    )
  }
  url.pathname = url.pathname.replace(/\/*$/, '/')
  return url
}

function inline(text, plain = false) {
  return text
    .split(/(`[^`\n]+`)/g)
    .map((part, index) => {
      if (index % 2 === 0) return plain ? part : escape(part)
      const code = part.slice(1, -1)
      return plain ? code : `<code>${escape(code)}</code>`
    })
    .join('')
}

function renderArticle(markdown) {
  const blocks = []
  let description = '',
    paragraph = [],
    fence,
    code = []
  function flushParagraph() {
    if (paragraph.length === 0) return
    const text = paragraph.join(' ')
    if (!description) description = inline(text, true).replace(/\s+/g, ' ')
    blocks.push(`<p>${inline(text)}</p>`)
    paragraph = []
  }
  function flushCode() {
    blocks.push(`<pre><code>${escape(code.join('\n'))}</code></pre>`)
    fence = undefined
    code = []
  }
  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/)
    if (fence) {
      if (
        marker &&
        marker[1][0] === fence[0] &&
        marker[1].length >= fence.length &&
        !marker[2].trim()
      ) {
        flushCode()
      } else {
        code.push(line)
      }
      continue
    }
    const heading = line.match(/^ {0,3}##[ \t]+(.+)$/)
    if (marker || heading || !line.trim()) flushParagraph()
    if (marker) fence = marker[1]
    else if (heading) blocks.push(`<h2>${inline(heading[1].trim())}</h2>`)
    else if (line.trim()) paragraph.push(line.trim())
  }
  if (fence) flushCode()
  flushParagraph()
  return { description, html: blocks.join('\n') }
}

function renderPage(
  template,
  urls,
  { title, description, path, content, type = 'website' },
) {
  const pageTitle = escape(
    title === siteName ? siteName : `${title} · ${siteName}`,
  )
  const summary = escape(description)
  const url = escape(urls(path).href)
  const metadata = [
    `<title>${pageTitle}</title>`,
    `<meta name="description" content="${summary}" />`,
    `<link rel="canonical" href="${url}" />`,
    `<link rel="alternate" type="application/rss+xml" title="${siteName}" href="${escape(urls('feed.xml').pathname)}" />`,
    `<meta property="og:type" content="${type}" />`,
    `<meta property="og:site_name" content="${siteName}" />`,
    '<meta property="og:locale" content="zh_CN" />',
    `<meta property="og:title" content="${pageTitle}" />`,
    `<meta property="og:description" content="${summary}" />`,
    `<meta property="og:url" content="${url}" />`,
    staticStyle,
  ].join('\n    ')

  return template
    .replace(headPattern, (_, opening, head) => {
      const clean = head
        .replace(/\s*<title\b[^>]*>[\s\S]*?<\/title>/gi, '')
        .replace(/\s*<meta\b[^>]*>/gi, (tag) =>
          /\s(?:name=["']description["']|property=["']og:)/i.test(tag)
            ? ''
            : tag,
        )
        .replace(/\s*<link\b[^>]*>/gi, (tag) =>
          /\s(?:rel=["']canonical["']|type=["']application\/rss\+xml["'])/i.test(
            tag,
          )
            ? ''
            : tag,
        )
        .replace(/\s*<style id="publish-static">[\s\S]*?<\/style>/g, '')
        .trimEnd()
      return `${opening}${clean}\n    ${metadata}\n  </head>`
    })
    .replace(
      rootPattern,
      (_, opening) =>
        `${opening}\n<main id="publish-content">\n${content}\n</main>\n</div>`,
    )
}

const xmlDeclaration = '<?xml version="1.0" encoding="UTF-8"?>'
const xml = (text) =>
  escape(
    text
      .toWellFormed()
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '\ufffd'),
  )

function renderFeed(urls, posts) {
  const items = posts
    .map(({ title, path, description }) => {
      const url = xml(urls(path).href)
      return `    <item>
      <title>${xml(title)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <description>${xml(description)}</description>
    </item>`
    })
    .join('\n')
  return `${xmlDeclaration}
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${siteName}</title>
    <link>${xml(urls('').href)}</link>
    <description>${siteDescription}</description>
    <language>zh-CN</language>
    <atom:link href="${xml(urls('feed.xml').href)}" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`
}

function renderSitemap(urls, paths) {
  const entries = paths.map(
    (path) => `  <url><loc>${xml(urls(path).href)}</loc></url>`,
  )
  return `${xmlDeclaration}
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join('\n')}
</urlset>
`
}

async function publish() {
  const base = siteRoot(process.env.SITE_URL || 'http://127.0.0.1:4173')
  const urls = (path) => new URL(path, base)
  const template = await readFile(join(dist, 'index.html'), 'utf8')
  if (!headPattern.test(template) || !rootPattern.test(template)) {
    throw new Error('dist/index.html 缺少 <head> 或 React 的 #root。')
  }
  const catalog = JSON.parse(
    await readFile(new URL('catalog.json', backend), 'utf8'),
  )
  const ids = new Set()
  const groups = await Promise.all(
    catalog.map(async ({ id, name, planets }) => ({
      id,
      name,
      posts: await Promise.all(
        planets.map(async ({ id, title }) => {
          if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || ids.has(id)) {
            throw new Error(`目录包含无效或重复的文章标识 ${id}。`)
          }
          ids.add(id)
          const filename = `posts/${id}.md`
          const source = await readFile(new URL(filename, backend), 'utf8')
          const body = renderArticle(source)
          if (!body.description)
            throw new Error(`backend/${filename} 缺少文章摘要。`)
          return { ...body, id, source, title, path: `posts/${id}/` }
        }),
      ),
    })),
  )
  const topics = new Set()
  for (const { id } of groups) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || topics.has(id))
      throw new Error('星系标识无效或重复')
    topics.add(id)
  }
  const posts = groups.flatMap((group) => group.posts)
  const link = (path, text) =>
    `<a href="${escape(urls(path).pathname)}">${escape(text)}</a>`
  const navigation = `<nav aria-label="站点导航">${link('', '首页')} · ${link(explorePath, exploreTitle)}</nav>`
  const list = (entries) =>
    `<ul>\n${entries.map(({ path, title }) => `<li>${link(path, title)}</li>`).join('\n')}\n</ul>`
  const explore = {
    path: explorePath,
    title: exploreTitle,
    description: exploreDescription,
    content: `<nav aria-label="站点导航">${link('', '首页')} · ${link('feed.xml', '订阅手记')}</nav>
<h1>${exploreTitle}</h1>
${groups.map(({ name, posts }) => `<section><h2>${escape(name)}</h2>\n${list(posts)}\n</section>`).join('\n')}`,
  }
  const home = {
    path: '',
    title: siteName,
    description: siteDescription,
    content: `<h1>${siteName}</h1>\n<p>${siteDescription}</p>\n<nav aria-label="站点导航">${link(explorePath, exploreTitle)}</nav>\n${list(groups.map(({ id, name }) => ({ path: `sky-map/${id}`, title: name })))}`,
  }

  async function writePage(page) {
    const file = join(dist, page.path, 'index.html')
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, renderPage(template, urls, page), 'utf8')
  }
  await Promise.all(
    groups.flatMap(({ name, posts }) =>
      posts.map((post) =>
        writePage({
          ...post,
          type: 'article',
          content: `${navigation}
<article>
<h1>${escape(post.title)}</h1>
<p>${escape(name)}</p>
${post.html}
</article>
<template data-post-source="${post.id}">${escape(post.source)}</template>
<nav aria-label="同主题文章"><h2>同主题文章</h2>\n${list(posts.filter((other) => other !== post))}\n</nav>`,
        }),
      ),
    ),
  )
  await writePage(explore)
  await Promise.all(
    groups.map(({ id, name, posts }) =>
      writePage({
        path: `sky-map/${id}`,
        title: name,
        description: posts.map((p) => p.title).join('、'),
        content: `${navigation}\n<h1>${escape(name)}</h1>\n${list(posts)}`,
      }),
    ),
  )
  await writeFile(join(dist, 'feed.xml'), renderFeed(urls, posts), 'utf8')
  await writeFile(
    join(dist, 'sitemap.xml'),
    renderSitemap(urls, [
      '',
      explore.path,
      ...groups.map((g) => `sky-map/${g.id}`),
      ...posts.map((post) => post.path),
    ]),
    'utf8',
  )
  await writeFile(
    join(dist, 'robots.txt'),
    `User-agent: *\nAllow: /\n\nSitemap: ${urls('sitemap.xml').href}\n`,
    'utf8',
  )
  await writePage(home)
  console.log(`已发布 ${posts.length} 篇文章、首页、探索目录、RSS 和站点地图。`)
}

try {
  await publish()
} catch (error) {
  console.error(`静态发布失败：${error.message}`)
  process.exitCode = 1
}
