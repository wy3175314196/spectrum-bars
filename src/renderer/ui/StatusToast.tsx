import type { EngineStatus } from '../../shared/status'

interface StatusToastProps {
  status: EngineStatus
  onRetry: () => void
}

export function StatusToast({ status, onRetry }: StatusToastProps) {
  const problem = status.state === 'error' || status.state === 'needs-gesture'
  const busy = status.state === 'starting' || status.state === 'recovering'
  const text = problem ? status.message : busy ? (status.message ?? '正在连接系统音频…') : status.notice
  if (!text) return null

  return (
    <div className={`toast${status.state === 'error' ? ' toast--error' : ''}`} role="status">
      <span className="toast__dot" />
      <span className="toast__text">{text}</span>
      {status.state === 'error' && (
        <button type="button" className="toast__action" onClick={onRetry}>
          重试
        </button>
      )}
    </div>
  )
}
