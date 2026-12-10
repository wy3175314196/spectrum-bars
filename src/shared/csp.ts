/**
 * 内容安全策略。
 *
 * 两处使用：主进程在打包后用响应头注入（对 http(s) 加载有效），
 * 构建时再写进 index.html 的 meta —— 打包版走的是 file://，
 * Electron 的 webRequest 不拦截它，只有 meta 才真正生效。
 */
export const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'"
