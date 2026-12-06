/**
 * 自启态下第二个实例是否应该把窗口唤出来。
 *
 * 开机时 Windows 可能先后拉起多个自启项（用户重复勾选、旧版本残留），
 * 每次都会触发 Electron 的 second-instance。若无条件 show()，
 * 表现为"设了开机自启却开机就弹窗"—— 这曾是真实出现过的 bug。
 *
 * 用 includes 而不是按位置解析：开发模式与打包后的 argv 结构不同。
 */
export function shouldRevealOnSecondInstance(argv: string[]): boolean {
  return !argv.includes('--autostart')
}
