import { createRoot } from 'react-dom/client'
import { App } from './App'
import { SettingsPanel } from './ui/SettingsPanel'
import './styles/app.css'

/**
 * 一个构建产物，两种视图：
 * 主窗口（频谱）和独立设置窗口共用同一份 renderer，
 * 用 `?view=settings` 区分。这样不用维护两套入口和两份构建配置。
 */
const view = new URLSearchParams(window.location.search).get('view')

const container = document.getElementById('root')
if (!container) throw new Error('找不到 #root 挂载点')

if (view === 'settings') {
  // 设置窗口不是透明部件：给它一块实心背景，避免文字飘在桌面上看不清
  document.documentElement.dataset.view = 'settings'
  createRoot(container).render(<SettingsPanel />)
} else {
  createRoot(container).render(<App />)
}
