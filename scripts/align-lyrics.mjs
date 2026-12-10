/**
 * 给占位歌词补时间轴初稿。
 *
 * 占位歌词只有歌名，没有正文，更没有时间轴 —— 时间轴必须靠音频推出来，
 * 所以这个脚本需要两样东西：音频文件，以及**歌词正文**（纯文本，一行一句）。
 *
 * 正文来源（按优先级）：
 *   --text <文件>            显式指定
 *   <歌词目录>/pending/<音频名>.txt
 *   <歌词目录>/<音频名>.txt
 *
 * 用法：
 *   node scripts/align-lyrics.mjs --scan
 *       报告每个占位歌词：有音频吗、有正文吗、能不能对齐
 *   node scripts/align-lyrics.mjs --song "AE - Grille Lifee" --text a.txt
 *       对齐一首歌并写回 lyrics/pending/<名字>.lrc
 *   node scripts/align-lyrics.mjs --song "..." --text a.txt --dry
 *       只打印结果，不写盘
 *   node scripts/align-lyrics.mjs --all
 *       对所有「有音频 + 有正文」的占位歌词批量对齐
 *
 * 其它参数：--source <音频目录>  --lyrics <歌词目录>  --ffmpeg <ffmpeg 路径>
 */
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  activeSpan,
  alignLines,
  computeEnvelope,
  detectOnsets,
  formatTimestamp,
  parseTextLines
} from './lib/align-core.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

const args = process.argv.slice(2)
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const has = name => args.includes(`--${name}`)

const dry = has('dry')
const scan = has('scan')
const all = has('all')
const song = flag('song', '')
const sourceDir = flag('source', 'C:\\Users\\0.0\\Desktop\\mp3')
const lyricsDir = flag('lyrics', join(root, 'lyrics'))
const pendingDir = join(lyricsDir, 'pending')
const ffmpeg = flag('ffmpeg', 'ffmpeg')

const AUDIO_EXT = /\.(mp3|flac|wav|m4a|aac|ogg)$/i

/** 音频目录里与歌词同名的文件（大小写与空白不敏感） */
function findAudio(base) {
  const key = base.replace(/\s+/g, '').toLowerCase()
  let names
  try {
    names = readdirSync(sourceDir)
  } catch {
    return null
  }
  for (const name of names) {
    if (!AUDIO_EXT.test(name)) continue
    if (name.replace(/\s+/g, '').toLowerCase().replace(AUDIO_EXT, '') === key) return join(sourceDir, name)
  }
  return null
}

function findText(base) {
  const explicit = flag('text', '')
  if (explicit) return existsSync(explicit) ? explicit : null
  for (const candidate of [join(pendingDir, `${base}.txt`), join(lyricsDir, `${base}.txt`)]) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

/** 用 ffmpeg 解码成 16kHz 单声道 float32；ffmpeg 缺失或解码失败时抛错 */
function decodeAudio(file) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(ffmpeg, ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '1', '-ar', '16000', '-'], {
      windowsHide: true
    })
    const chunks = []
    let stderr = ''
    child.stdout.on('data', chunk => chunks.push(chunk))
    child.stderr.on('data', chunk => {
      stderr += chunk.toString('utf8')
    })
    child.on('error', err => reject(new Error(`无法启动 ffmpeg（${ffmpeg}）：${err.message}`)))
    child.on('close', code => {
      if (code !== 0) {
        reject(new Error(`ffmpeg 解码失败（${code}）：${stderr.trim().slice(0, 200)}`))
        return
      }
      const buffer = Buffer.concat(chunks)
      resolvePromise(new Float32Array(buffer.buffer, buffer.byteOffset, Math.floor(buffer.byteLength / 4)))
    })
  })
}

function readMeta(file) {
  const text = readFileSync(file, 'utf8')
  const ti = /^\[ti:(.*)\]$/m.exec(text)?.[1] ?? ''
  const ar = /^\[ar:(.*)\]$/m.exec(text)?.[1] ?? ''
  return { ti, ar }
}

function buildLrc({ ti, ar, lines, times }) {
  const head = [`[ti:${ti}]`, ...(ar ? [`[ar:${ar}]`] : []), '[by:自动对齐初稿]', '']
  const body = lines.map((line, i) => `${formatTimestamp(times[i])}${line}`)
  return `${[...head, ...body].join('\r\n')}\r\n`
}

async function alignOne(base) {
  const lrcPath = join(pendingDir, `${base}.lrc`)
  const audio = findAudio(base)
  const textPath = findText(base)
  if (!audio) return { base, status: 'no-audio' }
  if (!textPath) return { base, status: 'no-text' }

  const lines = parseTextLines(readFileSync(textPath, 'utf8'))
  if (lines.length === 0) return { base, status: 'empty-text' }

  const pcm = await decodeAudio(audio)
  const env = computeEnvelope(pcm, 16000)
  const span = activeSpan(env)
  if (!span) return { base, status: 'silent' }
  const onsets = detectOnsets(env)
  const times = alignLines({ lineCount: lines.length, span, onsets })

  const { ti, ar } = readMeta(lrcPath)
  const content = buildLrc({ ti: ti || base, ar, lines, times })
  if (!dry) writeFileSync(lrcPath, content, 'utf8')
  return { base, status: dry ? 'dry' : 'written', lines: lines.length, span, onsets: onsets.length, lrcPath }
}

function listPending() {
  try {
    return readdirSync(pendingDir)
      .filter(name => name.toLowerCase().endsWith('.lrc'))
      .map(name => name.slice(0, -4))
  } catch {
    return []
  }
}

async function main() {
  const pending = listPending()
  if (pending.length === 0) {
    console.log('[align] lyrics/pending 里没有占位歌词')
    return
  }

  if (scan) {
    let ready = 0
    for (const base of pending) {
      const audio = findAudio(base)
      const text = findText(base)
      const state = !audio ? '缺音频' : !text ? '缺正文' : '可对齐'
      if (audio && text) ready++
      console.log(`  ${state}  ${base}`)
    }
    console.log(`[align] 共 ${pending.length} 个占位歌词，其中 ${ready} 个可以对齐`)
    console.log('[align] 缺正文的歌：把纯文本歌词存成 lyrics/pending/<同名>.txt 再跑一次')
    return
  }

  const targets = all ? pending : song ? [song] : []
  if (targets.length === 0) {
    console.log('[align] 请指定 --song <名字>、--all 或 --scan')
    process.exitCode = 1
    return
  }

  for (const base of targets) {
    try {
      const result = await alignOne(base)
      if (result.status === 'no-audio') console.log(`  跳过 ${base}：在 ${sourceDir} 找不到音频`)
      else if (result.status === 'no-text') console.log(`  跳过 ${base}：没有歌词正文（--text 或同名 .txt）`)
      else if (result.status === 'empty-text') console.log(`  跳过 ${base}：正文里没有有效行`)
      else if (result.status === 'silent') console.log(`  跳过 ${base}：音频解码后没有可用的能量`)
      else {
        const span = `${(result.span.startMs / 1000).toFixed(1)}s–${(result.span.endMs / 1000).toFixed(1)}s`
        console.log(
          `  ${result.status === 'dry' ? '演练' : '已写'} ${base}：${result.lines} 行，活动区间 ${span}，起音 ${result.onsets} 个`
        )
      }
    } catch (err) {
      console.error(`  失败 ${base}：${err instanceof Error ? err.message : String(err)}`)
      process.exitCode = 1
    }
  }
}

// 被测试导入时不执行
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
