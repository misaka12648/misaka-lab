const initialHits = new WeakMap<HTMLElement, { range: Range; top: number }>()

function positionHit(reader: HTMLElement, rect: DOMRect, initial = false) {
  const frame = reader.getBoundingClientRect()
  const tools = reader.querySelector('#back')?.parentElement
  // 手机星图在工具栏上方留有空白，滚动后只需预留吸顶时占用的高度。
  const inset = tools ? parseFloat(getComputedStyle(tools).top) || 0 : 0
  const top = inset + (tools?.offsetHeight ?? 0)
  if (!initial && rect.top >= frame.top + top && rect.bottom <= frame.bottom)
    return
  const offset = Math.max(
    top + 4,
    Math.min(reader.clientHeight * 0.38, reader.clientHeight - rect.height - 4),
  )
  reader.scrollTop += rect.top - frame.top - offset
}

export function keepHitVisible(reader: HTMLElement) {
  const hit = initialHits.get(reader)
  if (!hit || hit.top !== reader.scrollTop) return
  const rect = hit.range.getClientRects()[0]
  if (rect) {
    positionHit(reader, rect)
    hit.top = reader.scrollTop
  }
}

// 将搜索时合并的空白、全角字符还原为浏览器里的文字范围，保留行内代码和段落结构。
export function readerMatch(root: HTMLElement, term: string) {
  if (!term) return
  const offsets: { node: Text; offset: number; end: number }[] = []
  let flat = ''
  for (const block of root.children) {
    if (!block.matches('p, h3, pre')) continue
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
    let node: Node | null
    while ((node = walker.nextNode())) {
      let offset = 0
      for (const char of (node as Text).data) {
        let value = char.normalize('NFKC').toLowerCase()
        if (/^\s+$/.test(value)) value = flat.endsWith(' ') ? '' : ' '
        flat += value
        for (let i = 0; i < value.length; i++) {
          offsets.push({
            node: node as Text,
            offset,
            end: offset + char.length,
          })
        }
        offset += char.length
      }
    }
    if (offsets.length && !flat.endsWith(' ')) {
      flat += ' '
      offsets.push(offsets[offsets.length - 1])
    }
  }
  const ranges: Range[] = []
  for (
    let i = flat.indexOf(term);
    i >= 0;
    i = flat.indexOf(term, i + term.length)
  ) {
    const start = offsets[i],
      end = offsets[i + term.length - 1]
    const range = document.createRange()
    range.setStart(start.node, start.offset)
    range.setEnd(end.node, end.end)
    ranges.push(range)
  }
  const first = ranges[0]
  if (!first) return
  const article = root.closest('article')
  const block = first.startContainer.parentElement?.closest('p, h3, pre')
  if (!article || !block) return
  const rect = first.getClientRects()[0] ?? block.getBoundingClientRect()
  positionHit(article, rect, true)
  if (block instanceof HTMLPreElement)
    block.scrollLeft += rect.left - block.getBoundingClientRect().left - 24
  initialHits.set(article, { range: first, top: article.scrollTop })
  const highlighted = typeof Highlight === 'function' && CSS.highlights
  if (highlighted) {
    CSS.highlights.set('search-hit', new Highlight(...ranges))
  } else block.setAttribute('data-match', '')
  return () => {
    initialHits.delete(article)
    if (highlighted) CSS.highlights.delete('search-hit')
    else block.removeAttribute('data-match')
  }
}
