// 预览服务可以更换端口，规范链接始终沿用构建时指定的站点地址。
const canonical = document.querySelector<HTMLLinkElement>(
  'link[rel="canonical"]',
)
const origin = canonical?.href || location.href
// 本地预览可能使用不同端口。公开构建的分享地址与站点地图保持一致。
export function shareAddress(path: string) {
  const { hostname } = new URL(origin)
  const local =
    hostname === 'localhost' ||
    hostname === '[::1]' ||
    /^127\.\d+\.\d+\.\d+$/.test(hostname)
  return new URL(path, local ? location.origin : origin).href
}
export function describePage(
  path: string,
  title: string,
  description: string,
  type: 'article' | 'website' = 'website',
) {
  const url = new URL(path, origin).href
  document.title = title ? `${title} · 御坂实验室` : '御坂实验室'
  if (canonical) canonical.href = url
  document
    .querySelector('meta[name="description"]')
    ?.setAttribute('content', description)
  for (const [key, value] of Object.entries({
    url,
    title: document.title,
    description,
    type,
  })) {
    document
      .querySelector(`meta[property="og:${key}"]`)
      ?.setAttribute('content', value)
  }
}
