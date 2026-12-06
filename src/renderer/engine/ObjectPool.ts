type U8 = Uint8Array<ArrayBuffer>
type F32 = Float32Array<ArrayBuffer>

/**
 * 按长度缓存 TypedArray。只在设置变化（FFT 大小、柱数）时调用，
 * 帧循环里绝不 acquire/release。
 */
export class ObjectPool {
  private readonly u8 = new Map<number, U8[]>()
  private readonly f32 = new Map<number, F32[]>()

  acquireU8(size: number): U8 {
    return this.u8.get(size)?.pop() ?? new Uint8Array(size)
  }

  releaseU8(buffer: U8): void {
    const list = this.u8.get(buffer.length)
    if (list) list.push(buffer)
    else this.u8.set(buffer.length, [buffer])
  }

  acquireF32(size: number): F32 {
    return this.f32.get(size)?.pop() ?? new Float32Array(size)
  }

  releaseF32(buffer: F32): void {
    const list = this.f32.get(buffer.length)
    if (list) list.push(buffer)
    else this.f32.set(buffer.length, [buffer])
  }

  clear(): void {
    this.u8.clear()
    this.f32.clear()
  }
}
