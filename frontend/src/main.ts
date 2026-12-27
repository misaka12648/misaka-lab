import styles from './App.module.scss'
import {
  markReadingMode,
  resumeReadingMode,
  trackPlainReading,
} from './readingMode'

function boot() {
  const published = document.querySelector('#publish-content')
  function enablePlainReading(published: Element, failed = false) {
    for (const link of published.querySelectorAll<HTMLAnchorElement>(
      'a[href]',
    )) {
      if (
        !failed &&
        link.origin === location.origin &&
        /^\/(?:$|explore\/|sky-map\/|posts\/)/.test(link.pathname)
      ) {
        const target = new URL(link.href)
        target.searchParams.set('read', 'plain')
        link.setAttribute('href', target.pathname + target.search + target.hash)
      }
    }
    const interactive = document.createElement('a')
    interactive.href = location.pathname
    interactive.textContent = failed ? '重试交互版' : '切换到交互版'
    published.querySelector('nav')?.append(' · ', interactive)
    const article = published.querySelector('article')
    if (article) {
      published.querySelector('nav')?.classList.add(styles.modeNav)
      interactive.addEventListener('click', (event) => markReadingMode(event))
      resumeReadingMode(undefined, failed)
    }
    trackPlainReading(!!article)
  }
  if (published && new URLSearchParams(location.search).get('read') === 'plain')
    return enablePlainReading(published)
  void import('./App').catch(() => {
    // 网络中断时保留已经送达的正文与导航。
    if (published) return enablePlainReading(published, true)
    const root = document.getElementById('root')!
    const retry = document.createElement('button')
    retry.textContent = '页面加载失败，点击重试'
    retry.onclick = () => location.reload()
    root.replaceChildren(retry)
  })
}
boot()
