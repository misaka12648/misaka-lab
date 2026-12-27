export type Planet = { id: string; name: string; title: string }
export type Galaxy = { id: string; name: string; planets: Planet[] }
export async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  if (signal?.aborted) cancel()
  else signal?.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(cancel, 12000)
  try {
    const r = await fetch('/api/' + path, { signal: controller.signal })
    if (!r.ok) throw Error('读取失败')
    // 读取响应体期间仍需支持超时和离开页面时取消。
    return await r.json()
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}
