// 原生跳转时只在本条导航记录上保留文章路径，不保存搜索词或正文。
function navigationEntry() {
  return (
    window as Window & {
      navigation?: {
        currentEntry?: { getState(): { labPost?: string } | undefined }
        updateCurrentEntry(options: { state: object }): void
      }
    }
  ).navigation
}

type Source = 'selected' | 'relatedLink'

export function rememberPost(source: Source, path: string) {
  try {
    const nav = navigationEntry()
    const state = nav?.currentEntry?.getState()
    // 历史写入恢复正常时，清除同一条目上旧的备用路径。
    const labPost = history.state?.[source] === path ? undefined : path
    if (state?.labPost !== labPost)
      nav?.updateCurrentEntry({ state: { ...state, labPost } })
  } catch {
    // 导航记录也不可用时仍允许打开文章。
  }
}

export function returningPost(source: Source): string | undefined {
  try {
    const visit = performance.getEntriesByType('navigation')[0] as
      PerformanceNavigationTiming | undefined
    if (visit?.type === 'back_forward') {
      const path = navigationEntry()?.currentEntry?.getState()?.labPost
      if (path) return path
    }
  } catch {
    // 旧浏览器仍可从常规历史状态恢复。
  }
  return history.state?.[source]
}
