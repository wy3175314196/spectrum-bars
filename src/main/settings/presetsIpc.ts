import { readFile, writeFile } from 'node:fs/promises'
import { dialog, ipcMain } from 'electron'
import { IPC } from '../../shared/ipc'
import type { PresetEntry } from '../../shared/settings'
import { parsePresetFile } from '../../shared/settingsSchema'
import type { SettingsRepository } from './SettingsRepository'

/**
 * 预设的导入导出。
 *
 * 走文件对话框而不是把 JSON 塞进剪贴板：预设可能有二十几套，
 * 剪贴板在跨设备、跨会话时很容易丢，用户也没法直接看到自己存了什么。
 */

/** 导出文件的格式标记：导入时不强制校验，但让人一眼看出这是什么东西 */
const FILE_KIND = 'spectrum-bars-presets'

export function registerPresetsIpc(repository: SettingsRepository): void {
  ipcMain.handle(IPC.presetsExport, async (): Promise<string | null> => {
    const result = await dialog.showSaveDialog({
      title: '导出频谱预设',
      defaultPath: 'spectrum-bars-presets.json',
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePath) return null
    const payload = {
      kind: FILE_KIND,
      version: 1,
      exportedAt: new Date().toISOString(),
      presets: repository.get().presets.list
    }
    try {
      await writeFile(result.filePath, JSON.stringify(payload, null, 2), 'utf8')
      return result.filePath
    } catch (err) {
      console.error('[presets] 导出失败', err)
      return null
    }
  })

  ipcMain.handle(IPC.presetsImport, async (): Promise<PresetEntry[]> => {
    const result = await dialog.showOpenDialog({
      title: '导入频谱预设',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    const file = result.canceled ? undefined : result.filePaths[0]
    if (!file) return []
    try {
      const raw: unknown = JSON.parse(await readFile(file, 'utf8'))
      return parsePresetFile(raw)
    } catch (err) {
      console.error('[presets] 导入失败', err)
      return []
    }
  })
}
