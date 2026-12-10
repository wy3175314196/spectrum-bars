#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * 频谱条启动器：双击入口（启动频谱条.cmd / .vbs）最终都走到这里。
 * 职责是让"直接双击就能跑起来"成立：缺什么补什么，补不了就给出可照做的提示。
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

const argv = process.argv.slice(2)
const wantDev = argv.includes('--dev')
const forceRebuild = argv.includes('--rebuild')
const preflightOnly = argv.includes('--check')
const passthrough = argv.filter(arg => !['--dev', '--rebuild', '--check'].includes(arg))

const PREFLIGHT_FAIL = 1

function log(message) {
  console.log(`[launch] ${message}`)
}

function fail(message, hint) {
  console.error(`[launch] ${message}`)
  if (hint) console.error(`[launch] ${hint}`)
  process.exit(PREFLIGHT_FAIL)
}

function electronBinary() {
  try {
    const resolved = require('electron')
    return typeof resolved === 'string' && existsSync(resolved) ? resolved : null
  } catch {
    return null
  }
}

/** 递归取目录内最新修改时间，用来判断 out/ 是否落后于 src/ */
function newestMtime(dir, skip = new Set(['node_modules', 'out', 'dist', '.git', '.verify'])) {
  if (!existsSync(dir)) return 0
  let newest = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) newest = Math.max(newest, newestMtime(full, skip))
    else newest = Math.max(newest, statSync(full).mtimeMs)
  }
  return newest
}

function buildStale() {
  const built = join(root, 'out', 'main', 'index.js')
  if (!existsSync(built)) return true
  const builtAt = statSync(built).mtimeMs
  const sources = Math.max(
    newestMtime(join(root, 'src')),
    statSync(join(root, 'package.json')).mtimeMs,
    statSync(join(root, 'electron.vite.config.ts')).mtimeMs
  )
  return sources > builtAt
}

function runNpm(script) {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  log(`执行 npm run ${script} …`)
  const result = spawnSync(npm, ['run', script], {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32'
  })
  return result.status === 0
}

function main() {
  // Electron 45 在 ELECTRON_RUN_AS_NODE=1 时以纯 Node 模式启动，app 会是 undefined。
  // 部分终端和 IDE 会预置该变量，必须在传给子进程前清掉。
  const env = { ...process.env }
  if (env.ELECTRON_RUN_AS_NODE) {
    log('检测到 ELECTRON_RUN_AS_NODE，已忽略（否则 Electron 会退化成 Node）')
    delete env.ELECTRON_RUN_AS_NODE
  }

  const electron = electronBinary()
  if (!electron) {
    fail('找不到 Electron 运行时，node_modules/electron 未安装完整', '请先在项目目录执行：npm install')
  }

  const sidecar = join(root, 'sidecar', 'loopback', 'dist', 'loopback-capture.exe')
  if (!existsSync(sidecar)) {
    const hasDotnet = spawnSync('dotnet', ['--version'], { stdio: 'ignore' }).status === 0
    if (hasDotnet) {
      log('原生采集组件缺失，正在构建（npm run build:sidecar）…')
      if (!runNpm('build:sidecar')) {
        fail('原生采集组件构建失败', '可稍后重试，或先以 npm run start -- --mock 查看界面')
      }
    } else {
      log('未检测到 dotnet，跳过原生采集组件；将回退到 Electron 内置 loopback')
    }
  }

  // 已打包时直接运行 exe，无需 node_modules 与构建步骤
  if (existsSync(join(root, 'out', 'main', 'index.js'))) {
    if (wantDev) {
      log('开发模式启动（electron-vite dev）')
      const result = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'dev'], {
        cwd: root,
        stdio: 'inherit',
        shell: process.platform === 'win32',
        env
      })
      process.exit(result.status ?? 0)
    }
    if (forceRebuild || buildStale()) {
      log(forceRebuild ? '按要求重新构建' : '源码比构建产物新，正在构建 …')
      if (!runNpm('build')) fail('构建失败', '请检查上方 TypeScript 报错后重试')
    }
  } else {
    log('尚未构建，正在构建 …')
    if (!runNpm('build')) fail('构建失败', '请检查上方 TypeScript 报错后重试')
  }

  if (preflightOnly) {
    log(`自检通过。Electron: ${electron}`)
    log(`原生采集组件: ${existsSync(sidecar) ? '可用' : '不可用（将回退）'}`)
    process.exit(0)
  }

  log('启动频谱条 …')
  /*
   * 冒烟验证会往设置里注入补丁（SPECTRUM_SMOKE_EVAL），
   * 还会和用户正在跑的实例抢单实例锁 —— 必须用独立的 userData，
   * 否则验证一次就把用户的真实配置覆盖掉了。
   */
  const smoke = Boolean(process.env.SPECTRUM_SMOKE_SHOT)
  const isolated = passthrough.some(arg => arg.startsWith('--user-data-dir'))
  const extraArgs = smoke && !isolated ? [`--user-data-dir=${join(root, '.verify', 'userdata')}`] : []
  if (extraArgs.length > 0) log('冒烟模式：改用隔离的 userData（.verify/userdata），不会动你的真实设置')
  const child = spawn(electron, ['.', ...passthrough, ...extraArgs], {
    cwd: root,
    stdio: 'inherit',
    env
  })
  child.on('error', err => fail(`启动失败：${err.message}`))
  child.on('exit', (code, signal) => {
    if (signal) log(`已退出（信号 ${signal}）`)
    process.exit(code ?? 0)
  })
}

main()
