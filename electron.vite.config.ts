import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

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
    plugins: [react()]
  }
})
