export type CaptureErrorKind =
  | 'gesture'
  | 'permission'
  | 'unsupported'
  | 'no-audio-track'
  | 'device-unavailable'
  | 'aborted'
  | 'unknown'

export class CaptureError extends Error {
  constructor(
    readonly kind: CaptureErrorKind,
    message: string
  ) {
    super(message)
    this.name = 'CaptureError'
  }
}

export function classifyError(err: unknown): CaptureErrorKind {
  if (err instanceof CaptureError) return err.kind
  const name = err instanceof Error ? err.name : ''
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'permission'
    case 'InvalidStateError':
      return 'gesture'
    case 'NotFoundError':
    case 'NotSupportedError':
    case 'TypeError':
      return 'unsupported'
    case 'NotReadableError':
      return 'device-unavailable'
    case 'AbortError':
      return 'aborted'
    default:
      return 'unknown'
  }
}
