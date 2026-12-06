import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

/**
 * Electron 45 的 npm 包不再自带 postinstall，二进制需要显式安装。
 * 先走默认下载源；失败且用户没有指定 ELECTRON_MIRROR 时，退到 npmmirror 镜像重试。
 */
const require = createRequire(import.meta.url)
const installer = require.resolve('electron/install.js')

function run(mirror) {
  const env = { ...process.env }
  if (mirror) env.ELECTRON_MIRROR = mirror
  else delete env.ELECTRON_MIRROR
  const result = spawnSync(process.execPath, [installer], { stdio: 'inherit', env })
  return result.status ?? 1
}

let code = run(process.env.ELECTRON_MIRROR)
if (code !== 0 && !process.env.ELECTRON_MIRROR) {
  console.warn('[install-electron] 默认下载源失败，改用 npmmirror 镜像重试')
  code = run('https://npmmirror.com/mirrors/electron/')
}
process.exit(code)
