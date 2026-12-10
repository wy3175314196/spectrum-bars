import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { CSP } from './src/shared/csp'

/**
 * 打包版走 file:// 加载，Electron 的 webRequest 不拦截它，
 * 响应头里的 CSP 形同虚设 —— 只有写进 HTML 的 meta 才真正生效。
 *
 * 只在 build 时注入：dev 下 vite 会插入内联的 HMR 脚本，
 * 严格 CSP 会把它们拦掉，热更新直接失效。
 */
function cspMetaPlugin() {
  return {
    name: 'spectrum-csp-meta',
    apply: 'build' as const,
    transformIndexHtml(html: string): string {
      return html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`)
    }
  }
}

export default defineConfig({
  // 主进程与 preload 只外部化 Electron 自身：zod 等纯 JS 依赖必须内联，
  // 否则便携版只带 out/ 时会因为找不到 node_modules 而起不来。
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['zod'] })]
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['zod'] })]
  },
  renderer: {
    plugins: [react(), cspMetaPlugin()]
  }
})
