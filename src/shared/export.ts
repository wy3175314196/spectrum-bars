/** 导出文件的两种形态：静态截图与录屏 */
export type ExportExt = 'png' | 'webm'

export function isExportExt(value: unknown): value is ExportExt {
  return value === 'png' || value === 'webm'
}

/**
 * 导出文件名：频谱条-YYYYMMDD-HHMMSS.ext。
 *
 * 用本地时间而不是 ISO：用户按文件名找图时，认的是自己电脑上的钟。
 */
export function exportFileName(ext: ExportExt, now: Date = new Date()): string {
  const pad = (v: number): string => String(v).padStart(2, '0')
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `频谱条-${stamp}.${ext}`
}
