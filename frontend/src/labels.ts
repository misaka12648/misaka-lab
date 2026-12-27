export type Marker = { x: number; y: number; r: number; el: HTMLButtonElement }
export function placeLabels(markers: Marker[], w: number, h: number) {
  const labels: { x: number; y: number }[] = []
  for (const point of markers) {
    const el = point.el,
      label = el.querySelector('span')!
    let lx = point.x,
      ly = point.y,
      score = Infinity
    for (const offset of [0, -108, 108, -216, 216]) {
      const x = Math.max(56, Math.min(w - 56, point.x + offset))
      for (let k = 0; k < 26; k++) {
        const y =
          point.y + (k % 2 ? -1 : 1) * (point.r + 24 + Math.floor(k / 2) * 24)
        const d = Math.hypot(x - point.x, y - point.y)
        if (
          d >= score ||
          Math.hypot(x - w / 2, y - h * 0.52) < Math.min(w, h) * 0.2 ||
          y < 96 ||
          y > h - 80 ||
          markers.some(
            (b) => Math.abs(b.x - x) < 52 + b.r && Math.abs(b.y - y) < b.r + 20,
          ) ||
          labels.some((b) => Math.abs(b.x - x) < 106 && Math.abs(b.y - y) < 43)
        )
          continue
        lx = x
        ly = y
        score = d
        break
      }
    }
    labels.push({ x: lx, y: ly })
    label.style.left = `calc(50% + ${lx - point.x}px)`
    label.style.top = `calc(50% + ${ly - point.y}px)`
    label.style.bottom = 'auto'
    label.style.transform = 'translate(-50%,-50%)'
    el.style.setProperty(
      '--line',
      `${Math.hypot(lx - point.x, ly - point.y) - point.r}px`,
    )
    el.style.setProperty(
      '--bearing',
      `${Math.atan2(ly - point.y, lx - point.x)}rad`,
    )
  }
}
