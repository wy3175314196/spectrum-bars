import { desktopCapturer, session } from 'electron'

/**
 * 让渲染进程的 getDisplayMedia 直接拿到系统输出音频：
 * 自动选一块屏幕充当（API 硬性要求的）视频源，音频返回 loopback。
 * 用户不会看到系统选择器，也不需要勾选"共享系统音频"。
 */
export function registerLoopbackSession(): void {
  const defaultSession = session.defaultSession

  defaultSession.setDisplayMediaRequestHandler(
    async (request, callback) => {
      console.info(
        `[loopback] 收到请求 videoRequested=${request.videoRequested} audioRequested=${request.audioRequested} userGesture=${request.userGesture}`
      )
      let answered = false
      const answer = (response: Parameters<typeof callback>[0]): void => {
        if (answered) return
        answered = true
        callback(response)
      }
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen'], fetchWindowIcons: false })
        const screen = sources[0]
        if (!screen) {
          answer({})
          return
        }
        console.info(`[loopback] 应答：屏幕源 ${screen.id}，音频 loopback`)
        answer({ video: screen, audio: 'loopback' })
      } catch (err) {
        console.error('[loopback] 选择屏幕源失败', err)
        answer({})
      }
    },
    { useSystemPicker: false }
  )

  // 只放行音频采集与屏幕捕获，其余权限一律拒绝
  defaultSession.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(permission === 'media' || permission === 'display-capture')
  })
}
