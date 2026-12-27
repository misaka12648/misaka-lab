import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
const host = '127.0.0.1'
const proxy = { '/api': process.env.API_TARGET || 'http://127.0.0.1:8080' }
export default defineConfig(({ command }) => {
  // 交互路由、接口和资源均使用根路径。静态生成器仍可独立生成带前缀的订阅。
  const site = process.env.SITE_URL
  if (command === 'build' && site && new URL(site).pathname !== '/') {
    throw new Error('整站构建的 SITE_URL 必须使用站点根地址，不能包含子目录。')
  }
  return {
    plugins: [
      react(),
      {
        name: 'preload-interactive-page',
        apply: 'build',
        transformIndexHtml(_, { bundle }) {
          // 在轻量入口到达前并行请求交互资源，静态阅读不预取。
          const app = Object.values(bundle ?? {}).find(
            (item) => item.type === 'chunk' && item.name === 'App',
          )
          if (!app || app.type !== 'chunk') return
          const files = [app.fileName, ...(app.viteMetadata?.importedCss ?? [])]
          return [
            {
              tag: 'script',
              // 放在样式表之前，否则浏览器会等 CSS 下载完才执行预加载。
              injectTo: 'head-prepend',
              children: `if(new URLSearchParams(location.search).get('read')!=='plain'){
            for(const file of ${JSON.stringify(files)}){
              const link=document.createElement('link');
              link.rel=file.endsWith('.css')?'preload':'modulepreload';
              if(link.rel==='preload')link.as='style';
              link.crossOrigin='anonymous';link.href='/'+file;document.head.append(link)
            }
          }`,
            },
          ]
        },
      },
    ],
    server: { host, port: 5173, proxy, strictPort: true },
    preview: { host, port: 4173, proxy, strictPort: true },
  }
})
