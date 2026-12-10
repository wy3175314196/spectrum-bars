import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs'
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { app, dialog, nativeImage } from 'electron'

/**
 * 壁纸库。
 *
 * 为什么做成"库"而不是"一张图"：
 *   用户上传壁纸是为了**快速切换风格**——配不同形态的频谱。
 *   如果只留一张，每次换风格都要重新选文件，等于没省事。
 *
 * 存储约定：
 *   - 一个文件一张壁纸，都在 userData/wallpapers/ 下
 *   - 设置里只存"当前用哪张"的路径，不存图片数据
 *   - 文件名带时间戳前缀，避免重名覆盖别人的图
 *   - 列表以文件系统为准，设置丢了也能自愈
 */

const MAX_BYTES = 24 * 1024 * 1024
const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif']

export interface WallpaperEntry {
  /** 绝对路径，也是唯一标识 */
  path: string
  /** 展示用名字（去掉时间戳前缀和扩展名） */
  name: string
  /** 缩略图；原图不进列表，按需用 readWallpaper 读 */
  thumbUrl: string
}

/** 缩略图宽度：列表里一格约 150 CSS 像素，留出高分屏的余量 */
const THUMB_WIDTH = 320

function wallpaperDir(): string {
  const dir = join(app.getPath('userData'), 'wallpapers')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

/**
 * 路径必须落在壁纸目录内。
 *
 * 不能用 startsWith：`<userData>/wallpapers-evil/x.png` 也会通过前缀匹配，
 * 而删除与读取都是渲染进程传进来的字符串。
 */
function isInsideWallpaperDir(target: string): boolean {
  const dir = wallpaperDir()
  // Windows 路径不区分大小写，比较前统一成小写
  const rel = relative(dir.toLowerCase(), resolve(target).toLowerCase())
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

function mimeOf(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.png':
      return 'image/png'
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    case '.webp':
      return 'image/webp'
    case '.bmp':
      return 'image/bmp'
    case '.gif':
      return 'image/gif'
    default:
      return 'application/octet-stream'
  }
}

function toDataUrl(file: string): string | null {
  try {
    if (statSync(file).size > MAX_BYTES) return null
    const buf = readFileSync(file)
    return `data:${mimeOf(extname(file))};base64,${buf.toString('base64')}`
  } catch {
    return null
  }
}

/** 缩略图缓存：按「大小 + 修改时间」失效，列表刷新时不必重新解码每张 4K 图 */
const thumbCache = new Map<string, { key: string; url: string }>()

function thumbUrl(file: string): string | null {
  try {
    const stat = statSync(file)
    if (stat.size > MAX_BYTES) return null
    const key = `${stat.size}:${stat.mtimeMs}`
    const hit = thumbCache.get(file)
    if (hit && hit.key === key) return hit.url
    const image = nativeImage.createFromPath(file)
    if (image.isEmpty()) return null
    const url = image.resize({ width: THUMB_WIDTH, quality: 'good' }).toDataURL()
    thumbCache.set(file, { key, url })
    return url
  } catch {
    return null
  }
}

/** 文件名 → 展示名：去掉时间戳前缀与扩展名 */
function displayName(file: string): string {
  const base = basename(file, extname(file))
  return base.replace(/^\d{13}-?/, '') || base
}

/** 列出壁纸库里所有可用图片，按加入时间倒序（新的在前） */
export function listWallpapers(): WallpaperEntry[] {
  const dir = wallpaperDir()
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return []
  }
  const out: WallpaperEntry[] = []
  const seen = new Set<string>()
  for (const name of names) {
    if (!IMAGE_EXTS.includes(extname(name).toLowerCase())) continue
    const full = join(dir, name)
    const thumb = thumbUrl(full)
    if (!thumb) continue
    seen.add(full)
    out.push({ path: full, name: displayName(name), thumbUrl: thumb })
  }
  // 删掉的图不再留在缓存里
  for (const key of thumbCache.keys()) if (!seen.has(key)) thumbCache.delete(key)
  // 文件名带时间戳，按名字倒序就是"最新的在前"
  out.sort((a, b) => (a.path < b.path ? 1 : a.path > b.path ? -1 : 0))
  return out
}

/** 加入一张新壁纸，返回它的条目；取消或失败返回 null */
export async function addWallpaper(): Promise<WallpaperEntry | null> {
  const result = await dialog.showOpenDialog({
    title: '添加壁纸',
    properties: ['openFile'],
    filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] }]
  })
  if (result.canceled || result.filePaths.length === 0) return null

  const source = result.filePaths[0]
  const ext = extname(source).toLowerCase()
  if (!IMAGE_EXTS.includes(ext)) return null
  try {
    if (statSync(source).size > MAX_BYTES) return null
    const target = join(wallpaperDir(), `${Date.now()}${ext}`)
    copyFileSync(source, target)
    const thumb = thumbUrl(target)
    if (!thumb) return null
    return { path: target, name: displayName(target), thumbUrl: thumb }
  } catch {
    return null
  }
}

/** 删除一张壁纸 */
export function removeWallpaper(path: string): void {
  // 只允许删壁纸目录里的文件，避免被传入任意路径
  if (!isInsideWallpaperDir(path)) return
  try {
    if (existsSync(path)) unlinkSync(path)
  } catch {
    // 文件被占用时忽略，下次启动还能看到
  }
}

/** 读取指定路径的图片数据；用于恢复上次选择 */
export function readWallpaper(path: string): string | null {
  if (!isInsideWallpaperDir(path)) return null
  return existsSync(path) ? toDataUrl(path) : null
}

export const WALLPAPER_MAX_BYTES = MAX_BYTES
