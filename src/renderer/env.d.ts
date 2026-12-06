import type { SpectrumApi } from '../shared/ipc'

declare global {
  interface Window {
    spectrum: SpectrumApi
  }
}
