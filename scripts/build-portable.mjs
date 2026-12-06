#!/usr/bin/env node
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * 离线便携版打包：直接用 node_modules/electron 自带的发行包拼出可双击的 exe 目录。
 * electron-builder 打包需要联网下载 winCodeSign / nsis 等二进制，网络受限时会失败；
 * 这里不依赖网络，产物与 electron-builder 的 win-unpacked 布局一致：
 *   dist-portable/SpectrumBars/
 *     SpectrumBars.exe
 *     resources/app/{package.json, out/**}
 *     resources/loopback-capture.exe
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

const APP_NAME = 'SpectrumBars'
const outDir = join(root, 'dist-portable')
const stageDir = join(outDir, APP_NAME)

function log(message) {
  console.log(`[portable] ${message}`)
}

function die(message) {
  console.error(`[portable] ${message}`)
  process.exit(1)
}

function sizeOf(dir) {
  let total = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    total += entry.isDirectory() ? sizeOf(full) : statSync(full).size
  }
  return total
}

function main() {
  let _electronDist
  try {
    _electronDist = dirname(require.resolve('electron'))
  } catch {
    die('找不到 Electron，请先执行 npm install')
  }
  const distDir = join(root, 'node_modules', 'electron', 'dist')
  if (!existsSync(join(distDir, 'electron.exe'))) die('node_modules/electron/dist 不完整，请重新 npm install')

  if (!existsSync(join(root, 'out', 'main', 'index.js'))) die('缺少构建产物，请先执行 npm run build')

  log(`清理 ${outDir}`)
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(stageDir, { recursive: true })

  log('复制 Electron 运行时 …')
  cpSync(distDir, stageDir, { recursive: true })

  // 去掉开发用的默认应用，否则 Electron 会优先加载它
  rmSync(join(stageDir, 'resources', 'default_app.asar'), { force: true })

  log('写入应用资源 …')
  const appDir = join(stageDir, 'resources', 'app')
  mkdirSync(appDir, { recursive: true })
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  writeFileSync(
    join(appDir, 'package.json'),
    JSON.stringify(
      {
        name: pkg.name,
        version: pkg.version,
        description: pkg.description,
        main: './out/main/index.js'
      },
      null,
      2
    )
  )
  cpSync(join(root, 'out'), join(appDir, 'out'), { recursive: true })

  const sidecar = join(root, 'sidecar', 'loopback', 'dist', 'loopback-capture.exe')
  if (existsSync(sidecar)) {
    cpSync(sidecar, join(stageDir, 'resources', 'loopback-capture.exe'))
    log('已包含原生 WASAPI 采集组件')
  } else {
    log('警告：未找到原生采集组件，运行时将回退到内置 loopback')
  }

  // 托盘图标必须放在 resources/ 根下：主进程用 process.resourcesPath 拼绝对路径找它。
  // 漏了这一步托盘会创建失败并静默回退成"无托盘"模式，用户只能通过任务栏关闭。
  const iconNames = ['icon-tray-32.png', 'icon-tray-16.png', 'icon.png']
  let copiedIcons = 0
  for (const name of iconNames) {
    const source = join(root, 'build', name)
    if (!existsSync(source)) continue
    cpSync(source, join(stageDir, 'resources', name))
    copiedIcons++
  }
  if (copiedIcons > 0) {
    log(`已包含托盘图标 ${copiedIcons} 个`)
  } else {
    log('警告：未找到托盘图标，打包后不会有托盘')
  }

  // 程序目录下的歌词文件夹：用户直接把 .lrc 丢进来即可，
  // 不必去 %APPDATA% 里翻（运行时 lyricsDir() 也指向这里）。
  const lyricsDir = join(stageDir, 'lyrics')
  if (!existsSync(lyricsDir)) mkdirSync(lyricsDir, { recursive: true })
  // 把当前已有的歌词一起带上，避免用户升级后以为歌词丢了
  const sourceLyrics = join(root, 'lyrics')
  let copiedLyrics = 0
  if (existsSync(sourceLyrics)) {
    for (const name of readdirSync(sourceLyrics)) {
      if (!/\.lrc$/i.test(name)) continue
      try {
        copyFileSync(join(sourceLyrics, name), join(lyricsDir, name))
        copiedLyrics++
      } catch {
        // 单个失败不影响打包
      }
    }
    // pending 子目录：只有歌名、还没补时间轴的占位歌词。
    // 不带上它们，那 28 首歌在便携版里会连歌名都不显示。
    const pendingSrc = join(sourceLyrics, 'pending')
    if (existsSync(pendingSrc)) {
      const pendingDst = join(lyricsDir, 'pending')
      if (!existsSync(pendingDst)) mkdirSync(pendingDst, { recursive: true })
      for (const name of readdirSync(pendingSrc)) {
        if (!/\.lrc$/i.test(name)) continue
        try {
          copyFileSync(join(pendingSrc, name), join(pendingDst, name))
        } catch {
          // 同上
        }
      }
    }
  }
  log(`已创建 lyrics 文件夹（含 ${copiedLyrics} 个歌词）`)

  renameSync(join(stageDir, 'electron.exe'), join(stageDir, `${APP_NAME}.exe`))

  // 附带一个启动入口：某些终端/IDE 会预置 ELECTRON_RUN_AS_NODE=1，
  // 那会让 Electron 退化成 Node 并静默退出（表现为"双击没反应"）。
  // 这个 cmd 先清掉变量再启动，是更稳妥的双击方式。
  const launcherSource = join(root, 'scripts', 'portable-launcher.cmd')
  if (existsSync(launcherSource)) {
    const target = join(stageDir, '启动频谱条.cmd')
    copyFileSync(launcherSource, target)
    log('已添加启动入口 启动频谱条.cmd')
  }

  const mb = (sizeOf(stageDir) / 1024 / 1024).toFixed(1)
  log(`完成：${join(stageDir, `${APP_NAME}.exe`)}（${mb} MB）`)
  log('双击该 exe 或「启动频谱条.cmd」即可运行，无需 Node.js 与 npm')
}

main()
