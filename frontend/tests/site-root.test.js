import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveConfig } from 'vite'

test('整站构建拒绝带子目录的 SITE_URL，避免生成无法访问的链接', async (t) => {
  const original = process.env.SITE_URL
  t.after(() => {
    if (original === undefined) delete process.env.SITE_URL
    else process.env.SITE_URL = original
  })
  const config = () => resolveConfig({ logLevel: 'silent' }, 'build')
  process.env.SITE_URL = 'https://lab.example.test/journal/'
  await assert.rejects(config, /SITE_URL.*子目录/)
  for (const url of ['', 'http://127.0.0.1:4173', 'https://lab.example.test/']) {
    process.env.SITE_URL = url
    assert.equal((await config()).base, '/')
  }
})
