import { useRef, useState } from 'react'
import { orbit } from './orbit.js'
import s from './Experiments.module.scss'

function OrbitDemo() {
  const [pitch, set] = useState(0)
  const point = orbit(Math.PI * 0.7, 108, 61, -0.16, pitch)
  return (
    <>
      <svg
        viewBox="-150 -110 300 220"
        role="img"
        aria-label="金色轨道随倾角变化，蓝点保留原轨道，白点始终跟随光带"
      >
        <g transform="rotate(-9.167)">
          <ellipse
            rx="108"
            ry="61"
            stroke="#91b7ea"
            fill="none"
            strokeDasharray="3 5"
          />
          <ellipse
            rx="108"
            ry={61 * (1 + pitch * 3)}
            fill="none"
            stroke="#ffbc5c"
            strokeWidth="9"
            opacity=".28"
          />
          <ellipse
            rx="108"
            ry={61 * (1 + pitch * 3)}
            fill="none"
            stroke="#ffdd9e"
          />
          <circle r="23" fill="#000" stroke="#f4d098" />
          <circle
            cx={108 * Math.cos(Math.PI * 0.7)}
            cy={61 * Math.sin(Math.PI * 0.7)}
            r="6"
            fill="#91b7ea"
          />
        </g>
        <circle cx={point.x} cy={point.y} r="4" fill="white" />
      </svg>
      <label>
        改变盘面倾角
        <input
          type="range"
          min="-14"
          max="14"
          value={Math.round(pitch * 100)}
          onChange={(e) => set(Number(e.target.value) / 100)}
        />
      </label>
      <output>
        蓝点固定在旧轨道上，白点跟随金色光带。两点在图中相距{' '}
        {Math.abs(61 * Math.sin(Math.PI * 0.7) * pitch * 3).toFixed(1)} 个单位。
      </output>
    </>
  )
}
function Batch() {
  const [side, set] = useState(1024),
    [count, batch] = useState(1)
  const pixels = side * side * count
  const ratio = pixels / 1024 ** 2
  const rounded = Number(ratio.toFixed(2))
  return (
    <>
      <label>
        正方形边长 · {side} 像素
        <input
          type="range"
          min="512"
          max="1536"
          step="128"
          value={side}
          onChange={(e) => set(+e.target.value)}
        />
      </label>
      <label>
        同时生成 · {count} 张
        <input
          type="range"
          min="1"
          max="4"
          value={count}
          onChange={(e) => batch(+e.target.value)}
        />
      </label>
      <div className={s.frames}>
        {Array.from({ length: count }, (_, i) => (
          <i key={i} style={{ width: `${(side / 1536) * 23}%` }} />
        ))}
      </div>
      <output>
        共 {pixels.toLocaleString('zh-CN')} 像素，
        {rounded === ratio ? '为' : '约为'}单张 1024 × 1024 的 {rounded}{' '}
        倍。这里只比较像素量，显存峰值还取决于模型和推理方式。
      </output>
    </>
  )
}
function Files() {
  const version = useRef(0)
  const [details, setDetails] = useState<
    { name: string; size: number; digest: string }[]
  >([])
  const [result, show] = useState(
    '选两个文件，比对内容是否一致。文件只在本机读取，每个不超过 16 MiB。',
  )
  return (
    <>
      <label>
        选择两个文件
        <input
          multiple
          type="file"
          onChange={async (e) => {
            const n = ++version.current
            setDetails([])
            const files = Array.from(e.target.files ?? [])
            if (
              files.length !== 2 ||
              files.some((f) => f.size > 16 * 1024 ** 2)
            ) {
              show('请选两个不超过 16 MiB 的文件。')
              return
            }
            if (!window.crypto?.subtle?.digest) {
              show(
                window.isSecureContext
                  ? '当前浏览器不支持 SHA-256，请换用新版浏览器。'
                  : '请通过 HTTPS 或本机回环地址打开页面，浏览器才能计算 SHA-256。',
              )
              return
            }
            show('正在计算…')
            try {
              const hashes = await Promise.all(
                files.map(async (f) => {
                  const bytes = new Uint8Array(
                    await crypto.subtle.digest(
                      'SHA-256',
                      await f.arrayBuffer(),
                    ),
                  )
                  return Array.from(bytes, (b) =>
                    b.toString(16).padStart(2, '0'),
                  ).join('')
                }),
              )
              if (version.current !== n) return
              setDetails(
                files.map(({ name, size }, i) => ({
                  name,
                  size,
                  digest: hashes[i],
                })),
              )
              show(
                hashes[0] === hashes[1]
                  ? '两份文件的 SHA-256 摘要一致。'
                  : 'SHA-256 摘要不同，两份文件内容有差异。',
              )
            } catch {
              if (version.current === n)
                show('比对失败，请检查文件是否仍可读取，再重新选择。')
            }
          }}
        />
      </label>
      <output>{result}</output>
      {details.length > 0 && (
        <dl className={s.digests}>
          {details.map(({ name, size, digest }, i) => (
            <div key={i}>
              <dt>
                <bdi>{name}</bdi> · {size.toLocaleString('zh-CN')} 字节
              </dt>
              <dd>
                <code>{digest}</code>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </>
  )
}
function Recall() {
  const [current, set] = useState(false)
  return (
    <>
      示例资料中，旧笔记写着「预览端口 5173」，新笔记写着「构建预览改用
      4173，开发仍用 5173」。问助手，构建预览用哪个端口？
      <div>
        {[false, true].map((flag) => (
          <button
            key={String(flag)}
            aria-pressed={flag === current}
            onClick={() => set(flag)}
          >
            {flag ? '补入更正记录' : '只看旧笔记'}
          </button>
        ))}
      </div>
      <output>
        {current
          ? '4173。更正限定了使用场景，开发端口保持不变。'
          : '旧笔记只提到 5173，无法确认它是否适用于构建预览。'}
      </output>
    </>
  )
}
const demos: Record<string, [string, () => React.JSX.Element]> = {
  'memory-4': ['纠正一次召回', Recall],
  'local-5': ['估算生成规模', Batch],
  'ops-4': ['比对本地文件', Files],
  'design-5': ['重现星环偏移', OrbitDemo],
}
export const hasDemo = (id: string) => Object.hasOwn(demos, id)
export const demoTitle = (id: string) => (hasDemo(id) ? demos[id][0] : '')
export function Experiment({ id }: { id: string }) {
  if (!hasDemo(id)) return null
  const [title, Demo] = demos[id]
  return (
    <section className={s.experiment} aria-label={title}>
      <h3>{title}</h3>
      <Demo />
    </section>
  )
}
