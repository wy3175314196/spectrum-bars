const HEX = /^#([0-9a-fA-F]{6})$/

export function hexToRgba(hex: string, alpha: number): string {
  const match = HEX.exec(hex)
  if (!match) return `rgba(11, 16, 32, ${alpha})`
  const value = parseInt(match[1], 16)
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`
}
