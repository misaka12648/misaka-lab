let latest = 0

function selectedRange() {
  const selection = window.getSelection()
  return selection && !selection.isCollapsed && selection.rangeCount
    ? selection.getRangeAt(0)
    : undefined
}

// 系统授权框可能迟迟没有答复。读者已开始下一步时，不再改变焦点或选区。
export async function copyText(text: string) {
  const request = ++latest
  const focus = document.activeElement
  const selected = selectedRange()
  const interrupt = () => {
    if (latest === request) latest++
    detach()
  }
  const events = ['pointerdown', 'keydown', 'focusin', 'wheel', 'pagehide']
  function detach() {
    for (const event of events)
      window.removeEventListener(event, interrupt, true)
  }
  for (const event of events) window.addEventListener(event, interrupt, true)
  let copied = false
  try {
    await navigator.clipboard.writeText(text)
    copied = true
  } catch {
    // 权限被拒或浏览器缺少剪贴板接口时，仍可手动复制。
  } finally {
    detach()
  }
  if (
    request !== latest ||
    document.activeElement !== focus ||
    selectedRange() !== selected
  )
    return 'stale'
  return copied ? 'copied' : 'manual'
}
