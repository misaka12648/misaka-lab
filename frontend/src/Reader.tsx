import { useEffect, useState, useLayoutEffect, useRef } from 'react'
import { keepHitVisible, readerMatch } from './readerMatch'
import { returningPost } from './postFocus'
import {
  markReadingMode,
  resumePublishedReading,
  resumeReadingMode,
  readingAnchor,
  restoreAnchor,
} from './readingMode'
import { get, type Planet } from './api'
import type { target } from './atlas'
import s from './Reader.module.scss'
import { Experiment } from './Experiments'
import { describePage, shareAddress } from './metadata'
import { copyText } from './clipboard'

function inline(text: string) {
  return text
    .split(/(`[^`\n]+`)/g)
    .map((part, i) => (i % 2 ? <code key={i}>{part.slice(1, -1)}</code> : part))
}
function CodeBlock({ text }: { text: string }) {
  const code = useRef<HTMLElement>(null)
  const [message, setMessage] = useState('')
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 3500)
    return () => clearTimeout(timer)
  }, [message])
  async function copy() {
    const result = await copyText(text)
    if (result === 'stale') return
    if (result === 'copied') {
      setMessage('已复制')
    } else {
      const selection = window.getSelection()
      if (!code.current) return
      selection?.selectAllChildren(code.current)
      setMessage(
        selection?.toString() === text
          ? '已选中，请手动复制'
          : '请手动选择代码复制',
      )
    }
  }
  return (
    <>
      <div className={s.codeTools}>
        <span role="status">{message}</span>
        <button onClick={copy}>复制代码</button>
      </div>
      <pre tabIndex={0}>
        <code ref={code}>{text}</code>
      </pre>
    </>
  )
}

function Body({ text, match }: { text: string; match: string }) {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (root.current && match) return readerMatch(root.current, match)
  }, [text, match])
  return (
    <div data-body ref={root}>
      {text
        .replaceAll('\r', '')
        .split(/^```[^\n]*\n?/gm)
        .map((part, i) =>
          i % 2 ? (
            <CodeBlock key={i} text={part.trimEnd()} />
          ) : (
            part
              .trim()
              .split(/\n\s*\n/)
              .filter(Boolean)
              .map((block, j) =>
                block.startsWith('## ') ? (
                  <h3 key={j}>{inline(block.slice(3))}</h3>
                ) : (
                  <p key={j}>{inline(block)}</p>
                ),
              )
          ),
        )}
    </div>
  )
}
export function Reader({
  initialBody,
  planet,
  object,
  group,
  back,
  catalog,
  match,
  related,
  open,
}: {
  initialBody: string
  planet: Planet
  object: ReturnType<typeof target>
  group: string
  back: () => void
  catalog: boolean
  match: string
  related: Planet[]
  open: (index: number, readTop: number) => void
}) {
  const [body, update] = useState(initialBody),
    [failed, fail] = useState(false),
    [attempt, retry] = useState(0),
    [copied, copy] = useState('复制链接'),
    [manual, showManual] = useState(false)
  const article = useRef<HTMLElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const retryButton = useRef<HTMLButtonElement>(null)
  const shareButton = useRef<HTMLButtonElement>(null)
  const address = useRef<HTMLInputElement>(null)
  function closeAddress() {
    showManual(false)
    copy('复制链接')
    shareButton.current?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    if (manual) address.current?.focus({ preventScroll: true })
  }, [manual])
  const paper = useRef<HTMLDivElement>(null)
  const note = useRef<HTMLDivElement>(null)
  const pendingView = useRef<{ element: Element; top: number } | null>(null)
  const progress = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const reader = article.current
    const bar = progress.current
    if (!reader || !bar || !paper.current) return
    let width = reader.clientWidth
    let height = reader.clientHeight
    let anchor: ReturnType<typeof readingAnchor>
    let atEnd = false
    let control: Element | null = null
    const sync = () => {
      const range = reader.scrollHeight - reader.clientHeight
      const fraction = range > 0 ? reader.scrollTop / range : 0
      bar.style.transform = `scaleX(${Math.max(0, Math.min(1, fraction))})`
      // 旋转时浏览器可能先裁剪 scrollTop，保留重排前的段落到尺寸通知时。
      if (reader.clientWidth !== width || reader.clientHeight !== height) return
      const content = reader.querySelector('[data-body]')
      const frame = reader.getBoundingClientRect()
      atEnd = range > 0 && reader.scrollTop >= range - 1
      const active = paper.current?.querySelector(
        ':is(a, button, input, pre, select, textarea):focus',
      )
      const rect = active?.getBoundingClientRect()
      const top = bar.parentElement?.getBoundingClientRect().bottom ?? frame.top
      control =
        active && rect && rect.bottom > top && rect.top < frame.bottom
          ? active
          : null
      anchor =
        fraction > 0 &&
        !atEnd &&
        !control &&
        content &&
        content.getBoundingClientRect().top <= frame.top + frame.height / 2
          ? readingAnchor(reader, true)
          : undefined
    }
    const observer = new ResizeObserver(() => {
      if (reader.clientWidth !== width || reader.clientHeight !== height) {
        const reflow = reader.clientWidth !== width
        width = reader.clientWidth
        height = reader.clientHeight
        if (reflow && atEnd) reader.scrollTop = reader.scrollHeight
        else if (reflow && anchor) restoreAnchor(reader, anchor)
        if (!reflow && !control) keepHitVisible(reader)
        if (control && document.activeElement === control) {
          const rect = control.getBoundingClientRect()
          const frame = reader.getBoundingClientRect()
          const top =
            bar.parentElement?.getBoundingClientRect().bottom ?? frame.top
          if (rect.top < top || rect.bottom > frame.bottom)
            control.scrollIntoView({ block: 'center', inline: 'nearest' })
        }
      }
      sync()
    })
    observer.observe(reader)
    observer.observe(paper.current)
    reader.addEventListener('scroll', sync, { passive: true })
    reader.addEventListener('focusin', sync)
    sync()
    return () => {
      observer.disconnect()
      reader.removeEventListener('scroll', sync)
      reader.removeEventListener('focusin', sync)
    }
  }, [])
  useLayoutEffect(() => {
    const reader = article.current
    if (!body || !reader) return
    if (initialBody) resumeReadingMode(reader)
    const key = 'lab:reading-history'
    type Position = {
      entry: string
      id: string
      top: number
      width: number
      height: number
      anchor?: ReturnType<typeof readingAnchor>
    }
    const positions = (): Position[] => {
      const data = JSON.parse(sessionStorage.getItem(key) ?? '[]')
      return Array.isArray(data) ? data : []
    }
    // 同一篇文章可能出现在多个历史条目中。离开时再写历史状态已经太晚。
    const entry =
      history.state?.readingKey ??
      `${performance.timeOrigin}-${performance.now()}`
    try {
      if (!history.state?.readingKey)
        history.replaceState({ ...history.state, readingKey: entry }, '')
      const recent = positions()
      const saved = recent.find((p) => p?.entry === entry && p.id === planet.id)
      if (saved && Number.isFinite(saved.top)) {
        reader.scrollTop = saved.top
        if (
          saved.top > 0 &&
          saved.anchor &&
          (saved.width !== reader.clientWidth ||
            saved.height !== reader.clientHeight)
        ) {
          restoreAnchor(reader, saved.anchor)
        }
        // 返回相关文章入口时保留焦点。之后若已滚到别处，别再拉回旧链接。
        if (history.state?.relatedLink && history.state.readTop !== saved.top)
          history.replaceState({ ...history.state, relatedLink: undefined }, '')
        sessionStorage.setItem(
          key,
          JSON.stringify(recent.filter((p) => p?.entry !== entry)),
        )
      }
    } catch {
      // 浏览器禁用标签页存储时仍可正常阅读。
    }
    if (initialBody) resumePublishedReading(reader)
    const remember = () => {
      try {
        const recent = positions()
          .filter((p) => p?.entry !== entry)
          .slice(-31)
        recent.push({
          entry,
          id: planet.id,
          top: reader.scrollTop,
          width: reader.clientWidth,
          height: reader.clientHeight,
          anchor: readingAnchor(reader, true),
        })
        sessionStorage.setItem(key, JSON.stringify(recent))
      } catch {
        // 存储空间不足时跳过本次记录。
      }
    }
    window.addEventListener('pagehide', remember)
    return () => {
      window.removeEventListener('pagehide', remember)
      // 站内切换时地址已变，在阅读器移出 DOM 前按原历史条目保存。
      remember()
    }
  }, [body, planet.id, initialBody])
  useLayoutEffect(() => {
    if (failed && attempt && document.activeElement === title.current)
      retryButton.current?.focus()
  }, [attempt, failed])
  useLayoutEffect(() => {
    const view = pendingView.current
    if (body && view && article.current?.contains(view.element)) {
      pendingView.current = null
      article.current.scrollTop +=
        view.element.getBoundingClientRect().top - view.top
      return
    }
    if (!body) return
    const relatedLink = returningPost('relatedLink')
    if (!relatedLink) return
    // 等待正文期间用户已移到其他控件时，保留当前焦点。
    const active = document.activeElement
    if (active && active !== document.body && active.id !== 'back') return
    const link = Array.from(article.current?.querySelectorAll('a') ?? []).find(
      (el) => el.getAttribute('href') === relatedLink,
    )
    if (link && article.current) {
      article.current.scrollTop = history.state?.readTop ?? 0
      link.focus({ preventScroll: true })
      link.scrollIntoView({ block: 'nearest' })
    }
  }, [body])
  useEffect(() => {
    const summary = document
      .querySelector('[data-body] p')
      ?.textContent?.trim()
      .replace(/\s+/g, ' ')
    describePage(
      `/posts/${planet.id}/`,
      planet.title,
      summary || planet.title,
      'article',
    )
  }, [planet.id, planet.title, body])
  useEffect(() => {
    if (initialBody) return
    const request = new AbortController()
    get<{ body: string }>(
      'planets/' + encodeURIComponent(planet.id),
      request.signal,
    )
      .then((data) => {
        if (request.signal.aborted) return
        if (!data.body?.trim()) throw Error()
        // 正文插入观测资料之前。优先保留等待期间读者正在查看的内容。
        const reader = article.current
        const footer = note.current
        if (reader && footer) {
          const selection = window.getSelection()
          const start = selection?.anchorNode
          const selected =
            !selection?.isCollapsed && start && paper.current?.contains(start)
              ? start instanceof Element
                ? start
                : start.parentElement
              : null
          const active = document.activeElement
          const focused =
            active &&
            paper.current?.contains(active) &&
            active !== title.current
          if (selected || focused || reader.scrollTop > 0) {
            const element = selected ?? (focused ? active : footer)
            if (element)
              pendingView.current = {
                element,
                top: element.getBoundingClientRect().top,
              }
          }
        }
        update(data.body)
      })
      .catch(() => {
        if (!request.signal.aborted) fail(true)
      })
    return () => request.abort()
  }, [planet.id, attempt, initialBody])
  const shareUrl = shareAddress(`/posts/${planet.id}/`)
  return (
    <article ref={article} className={s.reader} aria-labelledby="post-title">
      <div
        className={s.tools}
        onBlur={(event) => {
          if (manual && !event.currentTarget.contains(event.relatedTarget)) {
            showManual(false)
            copy('复制链接')
          }
        }}
        onKeyDown={(event) => {
          if (manual && event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            closeAddress()
          }
        }}
      >
        <button autoFocus id="back" onClick={back}>
          ← 返回{catalog ? '目录' : '星系'}
        </button>
        {body && import.meta.env.PROD && (
          <a
            href={`/posts/${planet.id}/?read=plain`}
            onClick={(e) => markReadingMode(e.nativeEvent, article.current!)}
          >
            切换到静态版
          </a>
        )}
        <button
          ref={shareButton}
          aria-live="polite"
          onClick={async () => {
            const result = await copyText(shareUrl)
            if (result === 'stale') return
            if (result === 'copied') {
              showManual(false)
              copy('已复制')
            } else {
              copy('重试复制')
              showManual(true)
              address.current?.focus({ preventScroll: true })
            }
          }}
        >
          {copied}
        </button>
        <i ref={progress} aria-hidden="true" />
        {manual && (
          <div className={s.manual}>
            <label htmlFor="article-address">请手动复制文章链接</label>
            <button onClick={closeAddress}>收起</button>
            <input
              id="article-address"
              ref={address}
              readOnly
              value={shareUrl}
              onFocus={(e) => e.currentTarget.select()}
              onClick={(e) => e.currentTarget.select()}
            />
          </div>
        )}
      </div>
      <div ref={paper} className={s.paper}>
        <small>
          {group}　／　{planet.name}
        </small>
        <h2 ref={title} id="post-title" tabIndex={-1}>
          {planet.title}
        </h2>
        {body ? (
          <>
            <div className={s.meta}>
              御坂实验室　·　约 {Math.ceil(body.length / 400)} 分钟阅读
            </div>
            <Experiment id={planet.id} />
            <Body text={body} match={match} />
          </>
        ) : failed ? (
          <div role="status">
            <button
              ref={retryButton}
              onClick={() => {
                title.current?.focus({ preventScroll: true })
                fail(false)
                retry(attempt + 1)
              }}
            >
              正文读取失败，点击重试
            </button>
            　
            {import.meta.env.PROD && (
              <a href={`/posts/${planet.id}/?read=plain`}>直接阅读静态版</a>
            )}
          </div>
        ) : (
          <p role="status">正在读取手记…</p>
        )}
        <div ref={note} className={s.note}>
          {object.note}{' '}
          <a href={object.source} target="_blank" rel="noreferrer">
            观测资料 ↗
          </a>
        </div>
        <h3>同一主题的手记</h3>
        {related.map(
          (p, i) =>
            p.id !== planet.id && (
              <a
                key={p.id}
                className={s.link}
                href={`/posts/${p.id}/`}
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
                  e.preventDefault()
                  open(i, article.current?.scrollTop ?? 0)
                }}
              >
                {p.title}
                <span>↗</span>
              </a>
            ),
        )}
      </div>
    </article>
  )
}
