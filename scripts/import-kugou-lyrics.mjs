/**
 * 把酷狗客户端下载并转好的 LRC 歌词导入程序的歌词目录。
 *
 * 酷狗播放时会实时把歌词下到本地（KRC），转成标准 LRC 后就是纯文本带时间轴的文件，
 * 程序直接能用。这里只做三件事：复制、跳过已存在的同名文件、去掉 UTF-8 BOM
 * （BOM 会让第一行的 [ti:]/[ar:] 标签解析不出来）。
 *
 * 用法：
 *   node scripts/import-kugou-lyrics.mjs --dry
 *   node scripts/import-kugou-lyrics.mjs
 *   node scripts/import-kugou-lyrics.mjs --source <目录> --lyrics <目录>
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

const args = process.argv.slice(2)
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const dry = args.includes('--dry')
const sourceDir = flag('source', 'E:\\酷狗下载\\Lyric_LRC')
const lyricsDir = flag('lyrics', join(root, 'lyrics'))

if (!existsSync(sourceDir)) {
  console.error(`[import] 找不到来源目录：${sourceDir}`)
  process.exit(1)
}

const names = readdirSync(sourceDir).filter(name => name.toLowerCase().endsWith('.lrc'))
let copied = 0
let skipped = 0
let failed = 0

for (const name of names) {
  const target = join(lyricsDir, name)
  if (existsSync(target)) {
    skipped++
    continue
  }
  if (dry) {
    copied++
    console.log(`  待导入 ${name}`)
    continue
  }
  try {
    const text = readFileSync(join(sourceDir, name), 'utf8')
    // 去掉 UTF-8 BOM：它会让首行的 [ti:]/[ar:] 匹配不上元信息标签
    writeFileSync(target, text.charCodeAt(0) === 0xfeff ? text.slice(1) : text, 'utf8')
    copied++
  } catch (err) {
    failed++
    console.error(`  失败 ${name}：${err instanceof Error ? err.message : String(err)}`)
  }
}

console.log(
  `[import] 来源 ${names.length} 个歌词：${dry ? '待导入' : '已导入'} ${copied}，已存在跳过 ${skipped}，失败 ${failed}`
)
