import { useEffect, useState } from 'react'
import { get, type Galaxy } from './api'

export const normalize = (text: string) =>
  text.normalize('NFKC').replace(/\s+/g, ' ').trim()

export function useSearch(groups: Galaxy[], active: boolean) {
  const [index, setIndex] = useState<Record<string, string>>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!active || index || failed) return
    let current = true
    const controller = new AbortController()
    get<Record<string, string>>('search-index', controller.signal)
      .then((data) => {
        if (!current) return
        const rows = groups.flatMap((group) =>
          group.planets.map(({ id }) => {
            if (typeof data?.[id] !== 'string') throw Error()
            return [
              id,
              normalize(
                data[id].replace(/^```.*$/gm, '').replace(/^## |`/gm, ''),
              ),
            ]
          }),
        )
        setIndex(Object.fromEntries(rows))
      })
      .catch(() => {
        if (current) setFailed(true)
      })
    return () => {
      current = false
      controller.abort()
    }
  }, [active, groups, index, failed])
  return { index, failed, retry: () => setFailed(false) }
}

export function excerpt(text: string | undefined, term: string) {
  if (!text || !term) return null
  const at = text.toLowerCase().indexOf(term)
  if (at < 0) return null
  const end = at + term.length
  // 粘贴长段落时只缩短目录摘录，阅读器仍按完整查询定位。
  const match = Array.from(text.slice(at, end))
  if (match.length > 56) {
    return {
      before: at ? '…' : '',
      match: match.slice(0, 34).join('') + '…' + match.slice(-16).join(''),
      after: end < text.length ? '…' : '',
    }
  }
  return {
    before: (at > 14 ? '…' : '') + text.slice(Math.max(0, at - 14), at),
    match: text.slice(at, end),
    after: text.slice(end, end + 22) + (end + 22 < text.length ? '…' : ''),
  }
}
