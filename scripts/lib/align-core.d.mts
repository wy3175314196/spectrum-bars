export const HOP_MS: number

export function computeEnvelope(pcm: Float32Array, sampleRate: number): Float32Array

export function detectOnsets(
  env: Float32Array,
  options?: { refractoryMs?: number; minRise?: number }
): number[]

export function activeSpan(env: Float32Array, options?: { floorRatio?: number }): { startMs: number; endMs: number } | null

export function alignLines(options: {
  lineCount: number
  span: { startMs: number; endMs: number } | null
  onsets: number[]
  snapMs?: number
  minGapMs?: number
}): number[]

export function formatTimestamp(ms: number): string

export function parseTextLines(text: string): string[]
