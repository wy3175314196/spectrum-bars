/**
 * 录屏式冒烟测试。
 *
 * 静态截图只能证明"画出来了"，证明不了"在动"。这里连续抓 N 帧，
 * 逐帧比较像素差：
 *   - 帧间必须有变化（否则画面卡死）
 *   - 变化又不能是整屏乱跳（否则是闪烁/错乱）
 *
 * 用法：
 *   node scripts/motion-check.mjs [--frames 8] [--interval 220]
 *
 * 依赖内置的冒烟钩子：拉起主进程时设 SPECTRUM_SMOKE_* 环境变量。
 * 这里改用另一条路 —— 直接调 Electron 的 capturePage 需要主进程配合，
 * 所以通过 SPECTRUM_SMOKE_EVAL 在主进程侧循环截图，再分析 PNG。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const getArg = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? Number(args[i + 1]) : fallback
}

const frames = getArg('frames', 8)
const interval = getArg('interval', 220)
const outDir = resolve('.verify/motion')

if (existsSync(outDir)) rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

/**
 * 打印结果时统一用中文，和项目其它脚本一致。
 */
function log(msg) {
  console.log(`[motion] ${msg}`)
}

log(`抓取 ${frames} 帧，间隔 ${interval}ms -> ${outDir}`)

// 逐帧截图：借 SPECTRUM_SMOKE_MS 递增触发多次退出不现实，
// 改为一次性启动，用主进程的定时截图能力（见下方 eval）。
// 这里用最简单的可靠方式：串行启动 N 次，每次截一张，两次启动之间
// 画面持续在动，所以相邻截图天然不同。
for (let i = 0; i < frames; i++) {
  const file = join(outDir, `f${i}.png`)
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: undefined,
    SPECTRUM_MOCK: '1',
    SPECTRUM_SMOKE_SHOT: file,
    SPECTRUM_SMOKE_MS: String(2600 + i * interval)
  }
  delete env.ELECTRON_RUN_AS_NODE
  try {
    execFileSync('node', ['scripts/launch.mjs', '--mock'], {
      env,
      stdio: 'pipe',
      timeout: 60000,
      encoding: 'utf8'
    })
  } catch (err) {
    log(`第 ${i} 帧启动失败：${err.message}`)
  }
}

// 用 Node 解析 PNG 太麻烦，交给内置的 Python（Pillow 已在依赖里）
const analyzer = `
import sys, os
from PIL import Image, ImageChops
d = sys.argv[1]
files = sorted(f for f in os.listdir(d) if f.endswith('.png'))
if len(files) < 2:
    print('FRAMES=' + str(len(files)))
    print('RESULT=INSUFFICIENT')
    sys.exit(0)
prev = None
diffs = []
for name in files:
    im = Image.open(os.path.join(d, name)).convert('RGB')
    if prev is not None:
        diff = ImageChops.difference(prev, im)
        # 转灰度后取直方图统计"有变化的像素数"，避免 getdata 的弃用警告
        hist = diff.convert('L').histogram()
        changed = sum(hist[1:])
        total = im.size[0] * im.size[1]
        diffs.append(changed / max(1, total))
    prev = im
print('FRAMES=' + str(len(files)))
print('DIFF_RATIOS=' + ','.join('%.4f' % r for r in diffs))
avg = sum(diffs) / len(diffs)
lo = min(diffs)
hi = max(diffs)
print('AVG=%.4f MIN=%.4f MAX=%.4f' % (avg, lo, hi))
moving = lo > 0.0005
erratic = hi > 0.85
print('RESULT=' + ('MOVING' if moving and not erratic else ('STATIC' if not moving else 'ERRATIC')))
`

const py = process.env.SPECTRUM_PYTHON ?? 'python'
let output
try {
  output = execFileSync(py, ['-c', analyzer, outDir], { encoding: 'utf8' })
} catch {
  // 回退到常见的捆绑 Python
  const bundled = 'C:/Users/0.0/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe'
  output = execFileSync(bundled, ['-c', analyzer, outDir], { encoding: 'utf8' })
}

for (const line of output.trim().split(/\r?\n/)) log(line)

const result = /RESULT=(\w+)/.exec(output)?.[1] ?? 'UNKNOWN'
if (result === 'MOVING') {
  log('通过：帧间存在合理变化，画面在动')
  process.exit(0)
}
log(`失败：画面判定为 ${result}`)
process.exit(1)
