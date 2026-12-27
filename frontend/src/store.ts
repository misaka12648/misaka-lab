import { create } from 'zustand'
export const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
export const useView = create(() => ({
  level: -1,
  detail: -1,
  paused: reduced,
  search: false,
}))
export const cameraState = {
  redraw: undefined as (() => void) | undefined,
  angle: 0,
  pitch: 0,
  dragging: false,
  time: 0,
  flight: reduced ? 0 : 1,
}
const saved = new Map<number, number>()
export function navigate(level: number) {
  saved.set(useView.getState().level, cameraState.angle)
  cameraState.angle = saved.get(level) ?? 0
  cameraState.pitch = 0
  useView.setState({ level, detail: -1 })
}
