import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { exportFileName, isExportExt } from '../../shared/export'

/** 单次导出上限：60 秒的 WebM 也就几十 MB，超出视为异常数据 */
const MAX_EXPORT_BYTES = 256 * 1024 * 1024

/** 导出目录：图片目录下的 SpectrumBars/，不存在就建 */
export function exportDir(): string {
  const dir = join(app.getPath('pictures'), 'SpectrumBars')
  mkdirSync(dir, { recursive: true })
  return dir
}

/**
 * 把渲染进程交回的二进制数据落盘。
 *
 * 数据与扩展名都来自渲染进程，必须校验：类型不对、长度为 0、超限一律拒绝。
 * 返回写入的绝对路径，失败返回 null。
 */
export function saveExport(data: unknown, ext: unknown): string | null {
  if (!(data instanceof ArrayBuffer) || data.byteLength === 0) return null
  if (data.byteLength > MAX_EXPORT_BYTES) return null
  if (!isExportExt(ext)) return null
  try {
    const file = join(exportDir(), exportFileName(ext))
    writeFileSync(file, Buffer.from(data))
    return file
  } catch (err) {
    console.error('[export] 写入失败', err)
    return null
  }
}
