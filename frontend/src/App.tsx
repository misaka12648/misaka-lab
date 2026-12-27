import { createRoot } from 'react-dom/client'
import { preload } from 'react-dom'
import { skyTextures } from './skyTextures'
import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent,
} from 'react'
import { motion } from 'motion/react'
import { get, type Galaxy } from './api'
import { cameraState as camera, navigate, reduced, useView } from './store'
import { track, tilt } from './orbit.js'
import { hosts, target } from './atlas'
import styles from './App.module.scss'
import { Reader } from './Reader'
import { rememberPost, returningPost } from './postFocus'
import { capturePublishedReading } from './readingMode'
import { describePage, shareAddress } from './metadata'
import { copyText } from './clipboard'
import { normalize, excerpt, useSearch } from './useSearch'
import { hasDemo, demoTitle } from './Experiments'
function createSpace(retry = false) {
  return lazy(async () => {
    const scene = import('./Space')
    // 与 Three 的 ImageLoader 使用相同的跨域模式，复用已发出的请求。
    for (const url of Object.values(skyTextures))
      preload(url, { as: 'image', crossOrigin: 'anonymous' })
    const module = await scene
    if (retry) module.clearSkyTextures()
    return module
  })
}
const set = useView.setState
class Boundary extends Component<
  { children: ReactNode; fallback: () => void },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    this.props.fallback()
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}
function restore(groups: Galaxy[]) {
  const path = location.pathname.replace(/\/$/, '')
  const search = path === '/explore'
  const level = search
    ? (history.state?.origin ?? -1)
    : groups.findIndex(
        (g) =>
          path === `/sky-map/${g.id}` ||
          g.planets.some((p) => path === `/posts/${p.id}`),
      )
  const detail =
    groups[level]?.planets.findIndex((p) => path === `/posts/${p.id}`) ?? -1
  navigate(level)
  set({ detail, search })
}
// 记录筛选和阅读位置失败时，当前页仍可操作。
function saveEntry(state: object, path?: string) {
  try {
    history.replaceState(state, '', path)
  } catch (error) {
    if (!(error instanceof DOMException)) throw error
  }
}
function directoryTopic() {
  return (
    history.state?.topic ??
    (new URLSearchParams(location.search).get('mode') === 'live' ? 'live' : '')
  )
}
// 连续输入只登记一次历史条目，避免耗尽浏览器的导航写入次数。
const draftKey = 'lab:directory-drafts'
function drafts(): [string, string][] {
  const items = JSON.parse(sessionStorage.getItem(draftKey) ?? '[]')
  return Array.isArray(items) ? items : []
}
function directoryQuery(): string {
  const state = history.state
  try {
    if (state?.draft) {
      const value = drafts().find(([id]) => id === state.draft)?.[1]
      if (typeof value === 'string') return value
    }
  } catch {
    // 存储不可用时读取历史条目中的查询。
  }
  return state?.query ?? ''
}
let nextQueryWrite = 0
let lastQueryState: unknown
let pendingQueryWrite: number | undefined
function saveQuery(query: string) {
  window.clearTimeout(pendingQueryWrite)
  const state = history.state
  let draft = state?.draft ?? `${performance.timeOrigin}-${performance.now()}`
  try {
    const recent = drafts()
      .filter(([id]) => id !== draft)
      .slice(-31)
    recent.push([draft, query])
    sessionStorage.setItem(draftKey, JSON.stringify(recent))
    if (state?.draft) return
  } catch {
    draft = undefined
  }
  const save = () => {
    // 点击结果、切换主题或后退后，不能覆盖新的历史条目。
    if (history.state !== state || !useView.getState().search) return
    try {
      history.replaceState(
        {
          ...state,
          draft,
          query: draft ? '' : query,
          selected: undefined,
          scroll: 0,
        },
        '',
      )
      if (!draft) {
        lastQueryState = history.state
        nextQueryWrite = performance.now() + 500
      }
    } catch {
      // 浏览器禁止保存时仍可在当前页搜索。
    }
  }
  // 禁用标签页存储时合并密集按键，给打开文章和切换主题留出导航次数。
  const delay = nextQueryWrite - performance.now()
  if (!draft && state === lastQueryState && delay > 0)
    pendingQueryWrite = window.setTimeout(save, delay)
  else save()
}
type PublishedPost = { id: string; body: string }
function CopyFeed() {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle')
  const url = shareAddress('/feed.xml')
  const button = useRef<HTMLButtonElement>(null)
  const address = useRef<HTMLInputElement>(null)
  const manual = state === 'manual'
  async function copy() {
    const result = await copyText(url)
    if (result === 'stale') return
    setState(result)
    if (result === 'manual') address.current?.select()
  }
  return (
    <span
      className={styles.feedCopy}
      onKeyDown={(event) => {
        if (!manual || event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        setState('idle')
        button.current?.focus({ preventScroll: true })
      }}
      onBlur={(event) => {
        if (manual && !event.currentTarget.contains(event.relatedTarget))
          setState('idle')
      }}
    >
      {manual && (
        <input
          ref={address}
          autoFocus
          aria-label="手动复制订阅地址"
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          onClick={(e) => e.currentTarget.select()}
        />
      )}
      <button
        ref={button}
        aria-label={manual ? '重试复制订阅地址' : '复制订阅地址'}
        onClick={copy}
      >
        <span role="status">
          {manual ? '重试' : state === 'copied' ? '已复制地址' : '复制订阅地址'}
        </span>
      </button>
    </span>
  )
}

function Lab({ groups, post }: { groups: Galaxy[]; post?: PublishedPost }) {
  const { level, detail, paused, search } = useView()
  const [saveData, deferMap] = useState(() =>
    Boolean(
      (navigator as Navigator & { connection?: { saveData?: boolean } })
        .connection?.saveData,
    ),
  )
  const [Space, setSpace] = useState(() => createSpace())
  const [unsupported] = useState(
    () => !document.createElement('canvas').getContext('webgl2'),
  )
  // 从目录或分享链接开始阅读时，等第一次进入星图再加载场景。已打开的场景保留天体近景。
  const onMap = !search && detail < 0
  const [visitedMap, setVisitedMap] = useState(onMap)
  useEffect(() => {
    if (onMap) setVisitedMap(true)
  }, [onMap])
  const lightweight = saveData || (!visitedMap && !onMap)
  const simple = unsupported || lightweight
  const [mapReady, setMapReady] = useState(false)
  const stage = useRef<HTMLElement>(null)
  useEffect(() => {
    const root = stage.current
    if (!root || simple) return
    let timer: number | undefined
    const cancel = () => window.clearTimeout(timer)
    const lost = (event: Event) => {
      if (event.target !== root.querySelector('canvas')) return
      cancel()
      // 给浏览器时间恢复短暂中断，超时后沿用文字模式和手动重载入口。
      timer = window.setTimeout(() => deferMap(true), 2000)
    }
    const restored = () => {
      cancel()
      camera.redraw?.()
    }
    root.addEventListener('webglcontextlost', lost, true)
    root.addEventListener('webglcontextrestored', restored, true)
    return () => {
      cancel()
      root.removeEventListener('webglcontextlost', lost, true)
      root.removeEventListener('webglcontextrestored', restored, true)
    }
  }, [simple])
  const loadingMap = !simple && !mapReady && onMap
  const pendingPlanet = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (!onMap || level < 0) pendingPlanet.current = undefined
    if (loadingMap || pendingPlanet.current === undefined) return
    const index = pendingPlanet.current
    const frame = requestAnimationFrame(() => {
      pendingPlanet.current = undefined
      if (document.activeElement === document.body)
        document
          .querySelectorAll<HTMLButtonElement>('#map button')
          [index]?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [onMap, loadingMap, level])
  const [query, filter] = useState<string>(directoryQuery)
  const dialog = useRef<HTMLDialogElement>(null),
    topics = useRef<HTMLDivElement>(null),
    list = useRef<HTMLElement>(null),
    scroll = useRef<number>(history.state?.scroll ?? 0)
  const [topic, selectTopic] = useState<string>(directoryTopic)
  function changePage(path: string, state: object, replace = false) {
    try {
      if (replace) history.replaceState(state, '', path)
      else history.pushState(state, '', path)
    } catch (error) {
      if (!(error instanceof DOMException)) throw error
    }
    // 浏览器也可能静默忽略历史写入。只在地址已切换后更新站内视图。
    if (location.href === new URL(path, location.href).href) restore(groups)
    else if (replace) location.replace(path)
    else location.assign(path)
  }
  function go(path: string, replace = false, match = '') {
    if (search && !replace) {
      saveEntry({
        ...history.state,
        draft: undefined,
        query,
        topic,
        scroll: scroll.current,
        selected: path,
      })
      rememberPost('selected', path)
    }
    if (replace) return changePage(path, { match }, true)
    changePage(path, {
      lab: true,
      origin: level,
      fromCatalog: search,
      match,
      trigger: path.includes('mode=live') ? 'experiments' : 'catalog',
    })
  }
  function openRelated(index: number, readTop: number) {
    const path = `/posts/${group.planets[index].id}/`
    const state = history.state
    saveEntry({ ...state, relatedLink: path, readTop })
    rememberPost('relatedLink', path)
    changePage(path, {
      lab: state?.lab,
      fromCatalog: state?.fromCatalog,
      relatedDepth: (state?.relatedDepth ?? 0) + 1,
      firstDetail: state?.firstDetail ?? detail,
    })
  }
  function leave(path: string) {
    if (history.state?.lab) history.go(-1 - (history.state.relatedDepth ?? 0))
    else go(path, true)
  }
  function closeDirectory() {
    leave('/')
  }
  const group = groups[level],
    entries = group?.planets ?? groups
  const drag = useRef<{
      id: number
      x: number
      y: number
      angle: number
      grip: ReturnType<typeof track> | null
      pitch: number
    } | null>(null),
    moved = useRef(false)
  const up = () => {
    leave('/')
    requestAnimationFrame(() =>
      document
        .querySelectorAll<HTMLButtonElement>('#map button')
        [level]?.focus(),
    )
  }
  function back() {
    if (!history.state?.lab)
      pendingPlanet.current = history.state?.firstDetail ?? detail
    leave(`/sky-map/${group.id}`)
  }
  useEffect(() => {
    const pop = () => {
      const before = useView.getState()
      const previousDetail = firstDetail.current ?? before.detail
      restore(groups)
      const next = useView.getState()
      if (next.search) {
        filter(directoryQuery())
        selectTopic(directoryTopic())
        scroll.current = history.state?.scroll ?? 0
      }
      if (!next.search && next.detail < 0) {
        if (before.detail >= 0 && next.level >= 0) {
          pendingPlanet.current = previousDetail
          return
        }
        requestAnimationFrame(() => {
          if (before.search)
            document.getElementById(dialogTrigger.current)?.focus()
          else
            document
              .querySelectorAll<HTMLButtonElement>('#map button')
              [before.detail >= 0 ? previousDetail : before.level]?.focus()
        })
      }
    }
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [groups])
  useEffect(() => {
    if (detail >= 0) return
    if (search) {
      describePage(
        '/explore/',
        topic === 'live' ? '互动实验' : '探索目录',
        '按主题浏览御坂实验室的手记，探索长期记忆、本地生成、智能运维与设计体系。',
      )
    } else if (group) {
      describePage(
        `/sky-map/${group.id}`,
        group.name,
        group.planets.map((p) => p.title).join('、'),
      )
    } else {
      describePage(
        '/',
        '',
        '从长期记忆到智能运维，探索一个人借助人工智能能走多远。',
      )
    }
  }, [group, detail, search, topic])
  const firstDetail = useRef<number | undefined>(undefined)
  firstDetail.current = history.state?.firstDetail
  const dialogTrigger = useRef('catalog')
  const pendingResult = useRef<string | undefined>(undefined)
  function cancelResultRestore() {
    pendingResult.current = undefined
  }
  useEffect(() => {
    const row = topics.current
    if (!search || !row) return
    // 紧凑布局会把多行主题收成一行。只移动主题栏，保留结果列表的位置。
    const observer = new ResizeObserver(() => {
      if (row.scrollWidth <= row.clientWidth) return
      const target =
        row.querySelector('button:focus') ??
        row.querySelector('[aria-pressed="true"]')
      if (!target) return
      const frame = row.getBoundingClientRect()
      const rect = target.getBoundingClientRect()
      if (rect.left < frame.left) row.scrollLeft += rect.left - frame.left
      else if (rect.right > frame.right)
        row.scrollLeft += rect.right - frame.right
    })
    observer.observe(row)
    return () => observer.disconnect()
  }, [search, topic])
  useEffect(() => {
    const panel = dialog.current
    if (!search || !panel) return
    const viewport = window.visualViewport
    const fit = () => {
      // 软键盘可能只改变可视区域。双指缩放时保留浏览器原生平移。
      const visible = viewport?.scale === 1 ? viewport : null
      const height = Math.min(innerHeight, visible?.height ?? innerHeight)
      panel.toggleAttribute(
        'data-compact',
        height < 360 || (height < 560 && height < innerHeight - 60),
      )
      panel.style.setProperty('--visible-height', `${height}px`)
      panel.style.setProperty('--visible-top', `${visible?.offsetTop ?? 0}px`)
    }
    fit()
    const results = list.current
    if (!results) return
    let width = results.clientWidth
    let height = results.clientHeight
    let selected: Element | null = null
    // 方向键先聚焦再滚动，不能用聚焦瞬间的旧位置判断可见性。
    const remember = () => {
      selected = results.querySelector('button:focus')
    }
    // 用户滚离焦点后不拉回。换屏造成的滚动可能先于尺寸通知到达。
    const onScroll = () => {
      if (width !== results.clientWidth || height !== results.clientHeight)
        return
      remember()
      if (!selected) return
      const rect = selected.getBoundingClientRect()
      const frame = results.getBoundingClientRect()
      if (rect.top >= frame.bottom || rect.bottom <= frame.top) selected = null
    }
    const observer = new ResizeObserver(() => {
      width = results.clientWidth
      height = results.clientHeight
      if (selected && selected === document.activeElement)
        selected.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
    observer.observe(results)
    results.addEventListener('focusin', remember)
    results.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', fit)
    viewport?.addEventListener('resize', fit)
    viewport?.addEventListener('scroll', fit)
    return () => {
      observer.disconnect()
      results.removeEventListener('focusin', remember)
      results.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', fit)
      viewport?.removeEventListener('resize', fit)
      viewport?.removeEventListener('scroll', fit)
    }
  }, [search])
  useEffect(() => {
    if (search) {
      dialogTrigger.current = history.state?.trigger ?? 'catalog'
      dialog.current?.showModal()
      const selected = returningPost('selected')
      const previous = Array.from(
        list.current?.querySelectorAll('button') ?? [],
      ).find((el) => el.dataset.post === selected)
      const focusTarget =
        previous ??
        dialog.current?.querySelector<HTMLElement>(
          directoryTopic() === 'live' ? 'section button' : 'input',
        )
      if (list.current) list.current.scrollTop = scroll.current
      focusTarget?.focus({ preventScroll: true })
      previous?.scrollIntoView({ block: 'nearest' })
      // 初始聚焦完成后才等待索引，之后的用户操作优先于历史位置。
      pendingResult.current = previous ? undefined : selected
    } else dialog.current?.close()
  }, [search])
  function release() {
    drag.current = null
    camera.dragging = false
    camera.redraw?.()
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (search) return
      if (e.key === 'Escape') {
        e.preventDefault()
        if (detail >= 0) back()
        else if (group) up()
      } else if (detail < 0 && ['ArrowRight', 'ArrowLeft'].includes(e.key)) {
        camera.angle +=
          ((e.key === 'ArrowRight' ? 1 : -1) * Math.PI * 2) / entries.length
        camera.redraw?.()
      }
    }
    window.addEventListener('keydown', key)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', release)
    }
  })
  function start(e: PointerEvent) {
    if (!e.isPrimary) return
    moved.current = false
    const el = (e.target as Element).closest('#map button,#map,#core')
    if (!el || simple || e.button !== 0) return
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      angle: camera.angle,
      grip:
        el.id === 'core' || e.shiftKey
          ? null
          : track(
              e.currentTarget.clientWidth,
              e.currentTarget.clientHeight,
              level,
              e.clientX,
              e.clientY,
              camera.pitch,
              el.tagName === 'BUTTON',
            ),
      pitch: camera.pitch,
    }
    camera.dragging = true
    el.setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent) {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y
    if (
      !moved.current &&
      Math.hypot(dx, dy) < (e.pointerType === 'mouse' ? 2 : 4)
    )
      return
    moved.current = true
    if (d.grip) {
      for (const point of e.nativeEvent.getCoalescedEvents?.() ?? [])
        d.grip(point.clientX, point.clientY)
      camera.angle = d.angle + d.grip(e.clientX, e.clientY)
      camera.redraw?.()
      return
    }
    camera.pitch = tilt(
      dy +
        (Math.atanh(Math.min(0.999, Math.max(-0.999, d.pitch / 0.14))) *
          e.currentTarget.clientHeight) /
          4.5,
      e.currentTarget.clientHeight,
    )
    camera.redraw?.()
  }
  function end(e: PointerEvent) {
    if (e.pointerId === drag.current?.id) {
      if (e.type === 'pointerup' && moved.current) move(e)
      release()
    }
  }
  const term = normalize(query).toLowerCase()
  const { index, failed, retry } = useSearch(groups, search && !!term)
  // 刷新文章后，正文搜索结果要等索引返回才会挂载。用户已改动筛选时保留新焦点。
  useEffect(() => {
    if (!search || !index || !pendingResult.current || !list.current) return
    const target = Array.from(list.current.querySelectorAll('button')).find(
      (el) => el.dataset.post === pendingResult.current,
    )
    pendingResult.current = undefined
    if (!target) return
    list.current.scrollTop = scroll.current
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'nearest' })
  }, [index, search])
  const results = groups
    .flatMap((g, i) => g.planets.map((p, j) => ({ g, i, p, j })))
    .filter(
      ({ g, p }) =>
        !topic || g.id === topic || (topic === 'live' && hasDemo(p.id)),
    )
    .map(({ g, p, i, j }) => {
      const direct =
        !term ||
        [
          g.name,
          p.name,
          p.title,
          hosts[i],
          target(i, j).name,
          demoTitle(p.id),
        ].some((field) => normalize(field).toLowerCase().includes(term))
      return {
        g,
        p,
        i,
        j,
        direct,
        hit: direct ? null : excerpt(index?.[p.id], term),
      }
    })
    .filter((row) => row.direct || row.hit)
    .sort((a, b) => Number(b.direct) - Number(a.direct))
  return (
    <main
      ref={stage}
      className={`${styles.stage} ${simple ? 'simple' : ''} ${lightweight ? 'lightweight' : ''} ${detail >= 0 ? 'reading' : ''}`}
      onPointerDown={start}
      onPointerMove={move}
      onPointerCancel={end}
      onPointerUp={end}
      onLostPointerCapture={end}
      onClickCapture={(e) => {
        if (moved.current && e.detail) {
          e.preventDefault()
          e.stopPropagation()
          moved.current = false
        }
      }}
    >
      {!simple && (
        <Boundary
          fallback={() => {
            // React.lazy 和贴图加载器都会保留失败结果，下一次手动加载时重新请求。
            deferMap(true)
            setSpace(() => createSpace(true))
          }}
        >
          <Suspense fallback={null}>
            <Space groups={groups} onReady={setMapReady} />
          </Suspense>
        </Boundary>
      )}
      {loadingMap && (
        <aside>
          <span role="status">正在载入星图…</span>
          <button onClick={() => deferMap(true)}>先用文字浏览</button>
        </aside>
      )}
      <nav
        key={simple ? 'text' : 'space'}
        id="map"
        aria-label="星图"
        inert={loadingMap}
      >
        {entries.map((entry, i) => (
          <button
            key={entry.id}
            onClick={() => {
              if (group) go(`/posts/${entry.id}/`)
              else {
                go(`/sky-map/${entry.id}`)
                requestAnimationFrame(() =>
                  document.getElementById('up')?.focus(),
                )
              }
            }}
          >
            <span>{entry.name}</span>
          </button>
        ))}
      </nav>
      <button
        id="core"
        hidden={!!group || simple || loadingMap}
        aria-label="奇点，重播穿越"
        onClick={() => {
          camera.flight = 1
          set({ paused: false })
        }}
      >
        奇点
      </button>
      <header>
        <strong>
          <img src="/star.svg" alt="" />
          御坂实验室
        </strong>
        {saveData && !unsupported && detail < 0 && (
          <button onClick={() => deferMap(false)}>加载三维星图</button>
        )}
        <div hidden={loadingMap}>
          <button
            id="reset"
            onClick={() => {
              camera.angle = camera.pitch = 0
              camera.redraw?.()
            }}
          >
            归位
          </button>
          <button
            id="pause"
            onClick={() => {
              camera.flight = 0
              set({ paused: !paused })
            }}
          >
            {paused ? '▷　播放' : 'Ⅱ　暂停'}
          </button>
        </div>
      </header>
      <motion.h1
        key={level}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: reduced ? 0 : 0.35 }}
      >
        {group ? (
          <>
            {hosts[level]}
            <small>
              {group.name} ·{' '}
              {simple
                ? '选择天体'
                : level === 0
                  ? '日心方位，距离已压缩'
                  : '天体与结构示意'}
            </small>
          </>
        ) : (
          <>
            有了人工智能，
            <br />
            <em>一个人能走多远？</em>
          </>
        )}
      </motion.h1>
      <footer>
        {group ? (
          <button id="up" onClick={up}>
            ← 返回宇宙
          </button>
        ) : (
          <span hidden={loadingMap}>
            {simple ? '选择主题，开始探索' : '沿环旋转　·　拖动奇点倾斜'}
          </span>
        )}
        <div className={styles.shortcuts}>
          {!group && (
            <button
              id="experiments"
              onClick={() => {
                filter('')
                scroll.current = 0
                selectTopic('live')
                go('/explore/?mode=live')
              }}
            >
              互动实验
            </button>
          )}
          <button
            id="catalog"
            onClick={() => {
              filter('')
              scroll.current = 0
              selectTopic('')
              go('/explore/')
            }}
          >
            全部探索　▦
          </button>
        </div>
      </footer>
      {detail >= 0 && (
        <Reader
          key={group.planets[detail].id}
          initialBody={post?.id === group.planets[detail].id ? post.body : ''}
          related={group.planets}
          open={openRelated}
          group={`${hosts[level]} · ${target(level, detail).name}`}
          object={target(level, detail)}
          planet={group.planets[detail]}
          back={back}
          catalog={!!history.state?.fromCatalog}
          match={history.state?.match ?? ''}
        />
      )}
      <dialog
        ref={dialog}
        aria-labelledby="directory"
        onFocus={cancelResultRestore}
        onPointerDown={cancelResultRestore}
        onWheel={cancelResultRestore}
        onKeyDown={(e) => {
          cancelResultRestore()
          if (
            e.nativeEvent.isComposing ||
            e.keyCode === 229 ||
            e.altKey ||
            e.metaKey ||
            e.ctrlKey ||
            e.shiftKey
          )
            return
          const input = e.currentTarget.querySelector('input')
          if (e.target === input && e.key === 'Enter' && term) {
            e.preventDefault()
            if (!e.repeat) list.current?.querySelector('button')?.click()
            return
          }
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
          const items = Array.from(
            list.current?.querySelectorAll('button') ?? [],
          )
          const current = items.indexOf(e.target as HTMLButtonElement)
          if (current < 0 && e.target !== input) return
          if (e.target === input && (e.key === 'ArrowUp' || !items.length))
            return
          e.preventDefault()
          const next = current + (e.key === 'ArrowDown' ? 1 : -1)
          const target = next < 0 ? input : items[next]
          target?.focus({ preventScroll: true })
          target?.scrollIntoView({ block: 'nearest' })
        }}
        onCancel={(e) => {
          e.preventDefault()
          closeDirectory()
        }}
      >
        <div>
          <h2 id="directory">{topic === 'live' ? '互动实验' : '全部探索'}</h2>
          <button id="close" onClick={closeDirectory}>
            关闭　×
          </button>
        </div>
        <p className={styles.intro}>
          {topic === 'live'
            ? '选一个实验，亲手改变参数或比对结果。数据只在当前浏览器里处理。'
            : '我从前端开发出发，记录和人工智能一起做过的实验，也写下那些没能一次解决的问题。'}
        </p>
        <input
          type="search"
          enterKeyHint="search"
          aria-keyshortcuts="ArrowDown Enter"
          aria-label="搜索标题、正文、主题或天体"
          value={query}
          placeholder="搜索标题、正文、主题或天体"
          onChange={(e) => {
            pendingResult.current = undefined
            scroll.current = 0
            filter(e.target.value)
            if (list.current) list.current.scrollTop = 0
            saveQuery(e.target.value)
          }}
        />
        <div ref={topics} className={styles.topics}>
          {[
            { id: '', name: '全部' },
            { id: 'live', name: '可体验' },
            ...groups,
          ].map((g) => (
            <button
              key={g.id}
              aria-pressed={topic === g.id}
              onClick={() => {
                pendingResult.current = undefined
                selectTopic(g.id)
                saveEntry(
                  {
                    ...history.state,
                    draft: undefined,
                    topic: g.id,
                    scroll: 0,
                    query,
                    selected: undefined,
                  },
                  g.id === 'live' ? '/explore/?mode=live' : '/explore/',
                )
                if (list.current) list.current.scrollTop = 0
              }}
            >
              {g.name}
            </button>
          ))}
        </div>
        {term && failed && (
          <button
            className={styles.retry}
            onClick={() => {
              dialog.current?.querySelector('input')?.focus()
              retry()
            }}
          >
            正文搜索暂不可用，点击重试
          </button>
        )}
        <section
          ref={list}
          className={topic === 'live' ? 'interactive' : undefined}
        >
          {results.length ? (
            results.map(({ g, i, p, j, hit }) => (
              <button
                key={p.id}
                data-post={`/posts/${p.id}/`}
                onClick={() => {
                  scroll.current = list.current?.scrollTop ?? 0
                  go(`/posts/${p.id}/`, false, hit ? term : '')
                }}
              >
                <small>
                  {g.name} · {target(i, j).name}
                </small>
                {topic === 'live' ? demoTitle(p.id) : p.title}
                {hasDemo(p.id) && (
                  <em>{topic === 'live' ? '　↗' : '　可体验'}</em>
                )}
                {hit && (
                  <span className={styles.snippet}>
                    {hit.before}
                    <mark>{hit.match}</mark>
                    {hit.after}
                  </span>
                )}
              </button>
            ))
          ) : (
            <span role="status">
              {!index && !failed
                ? '正在检索正文…'
                : '没有匹配的手记，请换个关键词或切换主题。'}
            </span>
          )}
        </section>
        <div className={styles.refs}>
          <a href="/feed.xml">订阅手记</a>
          {search && <CopyFeed />}
          <a
            href="https://old.blog.misaka12648.eu.org/"
            target="_blank"
            rel="noreferrer"
          >
            旧博客归档 ↗
          </a>
        </div>
        <small>
          行星纹理来自{' '}
          <a
            href="https://www.solarsystemscope.com/textures/"
            target="_blank"
            rel="noreferrer"
          >
            Solar System Scope
          </a>
          ，按{' '}
          <a
            href="https://creativecommons.org/licenses/by/4.0/"
            target="_blank"
            rel="noreferrer"
          >
            CC BY 4.0
          </a>{' '}
          缩放转码。
        </small>
      </dialog>
    </main>
  )
}
// 构建版先展示已送达的目录和正文。接口失败时保留原有链接和阅读位置。
async function start(manual = false) {
  const root = document.getElementById('root')!
  const published = root.querySelector('#publish-content')
  // 样式表丢失或返回空内容时，保留可用的静态导航和正文。
  if (
    published &&
    getComputedStyle(document.body).getPropertyValue('--lab-layout').trim() !==
      'ready'
  )
    return
  if (!published) root.textContent = '正在载入星图…'
  try {
    const groups = await get<Galaxy[]>('galaxies')
    if (!Array.isArray(groups) || !groups.length) throw Error()
    const source = published?.querySelector<HTMLTemplateElement>(
      'template[data-post-source]',
    )
    const id = source?.dataset.postSource
    const body = source?.content.textContent
    const post = id && body?.trim() ? { id, body } : undefined
    const activate = () => {
      if (post) capturePublishedReading()
      restore(groups)
      createRoot(root).render(<Lab groups={groups} post={post} />)
    }
    const selection = window.getSelection()
    if (
      !manual &&
      published &&
      (window.scrollY > 0 ||
        published.contains(document.activeElement) ||
        (selection &&
          !selection.isCollapsed &&
          published.contains(selection.anchorNode)))
    ) {
      const button = document.createElement('button')
      button.textContent = '切换到交互版'
      button.addEventListener('click', activate, { once: true })
      published.append(button)
      return
    }
    activate()
  } catch {
    if (!published) root.replaceChildren()
    const retry = document.createElement('button')
    retry.textContent = '星图加载失败，点击重试'
    retry.addEventListener(
      'click',
      () => {
        retry.remove()
        void start(true)
      },
      { once: true },
    )
    if (published && window.scrollY > 0) published.append(retry)
    else (published ?? root).prepend(retry)
  }
}
void start()
