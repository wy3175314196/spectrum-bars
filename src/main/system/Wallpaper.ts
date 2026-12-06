import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { app, dialog } from 'electron'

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
  /** 直接可用的图片数据 */
  dataUrl: string
}

function wallpaperDir(): string {
  const dir = join(app.getPath('userData'), 'wallpapers')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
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
  for (const name of names) {
    if (!IMAGE_EXTS.includes(extname(name).toLowerCase())) continue
    const full = join(dir, name)
    const dataUrl = toDataUrl(full)
    if (!dataUrl) continue
    out.push({ path: full, name: displayName(name), dataUrl })
  }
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
    const dataUrl = toDataUrl(target)
    if (!dataUrl) return null
    return { path: target, name: displayName(target), dataUrl }
  } catch {
    return null
  }
}

/** 删除一张壁纸 */
export function removeWallpaper(path: string): void {
  // 只允许删壁纸目录里的文件，避免被传入任意路径
  const dir = wallpaperDir()
  if (!path.startsWith(dir)) return
  try {
    if (existsSync(path)) unlinkSync(path)
  } catch {
    // 文件被占用时忽略，下次启动还能看到
  }
}

/** 读取指定路径的图片数据；用于恢复上次选择 */
export function readWallpaper(path: string): string | null {
  const dir = wallpaperDir()
  if (!path.startsWith(dir)) return null
  return existsSync(path) ? toDataUrl(path) : null
}

export const WALLPAPER_MAX_BYTES = MAX_BYTES
