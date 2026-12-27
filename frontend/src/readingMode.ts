// 两版正文块顺序一致，但字号、标题层级和滚动容器不同。
const key = 'lab:reading-mode'
let plainAnchor: { y: number; position: number; fraction: number } | undefined
function blocks(reader?: HTMLElement, includeFooter = false) {
  return reader
    ? reader.querySelectorAll<HTMLElement>(
        includeFooter
          ? '[data-body] > :is(p, h3, pre), [data-body] ~ *'
          : '[data-body] > :is(p, h3, pre)',
      )
    : document.querySelectorAll<HTMLElement>(
        '#publish-content article > :is(p:not(h1 + p), h2, pre)',
      )
}

export function readingAnchor(reader?: HTMLElement, includeFooter = false) {
  const frame = reader?.getBoundingClientRect()
  const center = frame ? frame.top + frame.height / 2 : innerHeight / 2
  const items = Array.from(blocks(reader, includeFooter))
  if (!items.length) return
  const index = items.findIndex(
    (el) => el.getBoundingClientRect().bottom >= center,
  )
  const position = index < 0 ? items.length - 1 : index
  const rect = items[position].getBoundingClientRect()
  const fraction = Math.min(1, Math.max(0, (center - rect.top) / rect.height))
  return { position, fraction }
}

export function restoreAnchor(
  reader: HTMLElement,
  anchor: { position: number; fraction: number },
) {
  // 交互版独有的观测资料和相关文章排在共用正文之后。
  const rect = blocks(reader, true)[anchor.position]?.getBoundingClientRect()
  if (!rect || !Number.isFinite(anchor.fraction)) return
  const frame = reader.getBoundingClientRect()
  reader.scrollTop +=
    rect.top + rect.height * anchor.fraction - frame.top - frame.height / 2
}

// 预渲染正文原地切换，只交接一次，不依赖标签页存储。
let pendingAnchor: ReturnType<typeof readingAnchor>
export function capturePublishedReading() {
  pendingAnchor = scrollY > 0 ? readingAnchor() : undefined
}
export function resumePublishedReading(reader: HTMLElement) {
  if (!pendingAnchor) return
  restoreAnchor(reader, pendingAnchor)
  pendingAnchor = undefined
}

export function markReadingMode(event: MouseEvent, reader?: HTMLElement) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
  const anchor = readingAnchor(reader)
  if (!anchor) return
  const previous =
    !reader && plainAnchor?.y === scrollY ? plainAnchor : undefined
  try {
    sessionStorage.setItem(
      key,
      JSON.stringify({
        path: location.pathname,
        plain: !!reader,
        source: reader
          ? undefined
          : { y: scrollY, width: innerWidth, height: innerHeight },
        position: previous?.position ?? anchor.position,
        fraction: previous?.fraction ?? anchor.fraction,
        top: !previous && (reader?.scrollTop ?? scrollY) === 0,
        time: Date.now(),
      }),
    )
  } catch {
    // 禁用存储时仍通过普通链接切换。
  }
}

// 仅在独立静态阅读页初始化一次。浏览器重排时可能先触发滚动，再通知宽度变化。
export function trackPlainReading(isArticle: boolean) {
  const focusTarget = isArticle
    ? 'article pre, article ~ nav a'
    : '#publish-content a'
  let width = innerWidth
  let height = innerHeight
  let bottom = false
  let visibleFocus: Element | null = null
  const rememberFocus = () => {
    if (innerWidth !== width || innerHeight !== height) return
    const active = document.activeElement?.closest(focusTarget)
    const rect = active?.getBoundingClientRect()
    visibleFocus =
      active && rect && rect.bottom > 0 && rect.top < innerHeight
        ? active
        : null
  }
  let anchor: ReturnType<typeof readingAnchor>
  const remember = () => {
    if (innerWidth !== width || innerHeight !== height) return
    rememberFocus()
    if (!isArticle) return
    const range = document.documentElement.scrollHeight - innerHeight
    bottom = range > 0 && scrollY >= range - 1
    anchor = scrollY > 0 && !bottom ? readingAnchor() : undefined
  }
  remember()
  const revealFocus = (element: Element) => {
    const rect = element.getBoundingClientRect()
    const nav = isArticle && document.querySelector('#publish-content nav')
    const top = nav ? nav.getBoundingClientRect().bottom + 4 : 0
    if (rect.top < top) window.scrollBy(0, Math.floor(rect.top - top))
    else if (rect.bottom > innerHeight)
      window.scrollBy(0, Math.ceil(rect.bottom - innerHeight) + 4)
  }
  document.addEventListener('focusin', () => {
    const active = document.activeElement
    if (active?.matches(focusTarget) && active.matches(':focus-visible'))
      revealFocus(active)
    rememberFocus()
  })
  // 往返缓存可能在 pagehide 前移走焦点。保留当前条目的记录，读者离开链接时清除。
  let restored: HTMLAnchorElement | undefined
  const forgetFocus = () => {
    if (!restored) return
    restored = undefined
    try {
      const state = { ...history.state }
      delete state.plainFocus
      history.replaceState(state, '')
    } catch {
      // 浏览器限制历史写入时不阻断操作。
    }
  }
  const saveFocus = (link: HTMLAnchorElement) => {
    try {
      history.replaceState({ ...history.state, plainFocus: link.href }, '')
    } catch {
      // 历史写入受限时保留原生导航。
    }
  }
  window.addEventListener('pagehide', () => {
    restored = undefined
  })
  document.addEventListener('pointerdown', forgetFocus)
  document.addEventListener('focusin', () => {
    if (restored !== document.activeElement) forgetFocus()
  })
  document.addEventListener('click', (event) => {
    const link = event.target
    if (
      !(link instanceof HTMLAnchorElement) ||
      !link.matches(focusTarget) ||
      event.detail !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return
    saveFocus(link)
  })
  window.addEventListener('pageshow', () => {
    const href = history.state?.plainFocus
    if (!href) return
    const link = Array.from(document.querySelectorAll(focusTarget)).find(
      (el) => el instanceof HTMLAnchorElement && el.href === href,
    )
    if (!(link instanceof HTMLAnchorElement)) return
    // 等浏览器恢复历史滚动位置后再检查，避免覆盖已发生的键盘操作。
    requestAnimationFrame(() => {
      if (
        document.activeElement !== document.body &&
        document.activeElement !== link
      )
        return
      link.focus({ preventScroll: true })
      restored = link
      revealFocus(link)
      remember()
    })
  })
  window.addEventListener(
    'scroll',
    () => {
      remember()
      if (restored && restored !== visibleFocus) forgetFocus()
    },
    { passive: true },
  )
  window.addEventListener('resize', () => {
    const reflow = innerWidth !== width
    if ((!reflow && innerHeight === height) || matchMedia('print').matches)
      return
    width = innerWidth
    height = innerHeight
    if (visibleFocus && visibleFocus === document.activeElement) {
      revealFocus(visibleFocus)
    } else if (reflow && bottom)
      window.scrollTo(0, document.documentElement.scrollHeight)
    else if (reflow && anchor) {
      const rect = blocks()[anchor.position]?.getBoundingClientRect()
      if (rect)
        window.scrollBy(
          0,
          rect.top + rect.height * anchor.fraction - innerHeight / 2,
        )
    }
    remember()
  })
}

export function resumeReadingMode(reader?: HTMLElement, failed = false) {
  try {
    const saved = sessionStorage.getItem(key)
    if (!saved) return
    sessionStorage.removeItem(key)
    const { path, plain, position, fraction, top, time, source } =
      JSON.parse(saved)
    if (
      top ||
      path.replace(/\/$/, '') !== location.pathname.replace(/\/$/, '') ||
      plain !== (!reader && !failed) ||
      (failed && scrollY > 0) ||
      Date.now() - time > 60000
    )
      return
    if (reader) return restoreAnchor(reader, { position, fraction })
    if (
      failed &&
      source?.width === innerWidth &&
      source.height === innerHeight
    ) {
      window.scrollTo(0, source.y)
      return
    }
    const rect = blocks()[position]?.getBoundingClientRect()
    if (!rect) return
    const y = rect.top + rect.height * fraction
    window.scrollBy(0, y - innerHeight / 2)
    // 宽屏静态页可能无需滚动就能显示原段落，切回时保留原锚点。
    plainAnchor = { y: scrollY, position, fraction }
  } catch {
    // 记录不可用时从文章开头阅读。
  }
}
