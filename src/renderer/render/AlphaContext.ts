/**
 * 给绘制上下文套一层「透明度倍率」。
 *
 * 叠加形态需要整体半透明，但形态绘制器内部到处直接给 globalAlpha 赋值
 * （每根柱一个值），外层设的透明度会被逐柱覆盖掉。
 *
 * 早先的做法是把叠加层画到离屏画布再整体合成 —— 正确，但每帧要多做
 * 「清空一整幅画布 + 一整幅 drawImage」，实测会把 p95 顶到 33ms 以上。
 * 这里改成用代理拦截 globalAlpha 的读写：绘制器以为自己在正常画，
 * 实际上每个透明度都被乘了倍率。省掉离屏层，也没有额外的合成开销。
 *
 * 绑定后的方法会缓存：代理每次 get 都新建一个绑定函数的话，
 * 每帧几千次调用会持续制造垃圾，违反渲染层「帧内不分配」的约束。
 */
export function createAlphaContext(ctx: CanvasRenderingContext2D, mul: number): CanvasRenderingContext2D {
  const k = Math.max(0, Math.min(1, mul))
  // 完全不透明时不需要代理，直接画
  if (k >= 0.999) return ctx

  const bound = new Map<string | symbol, unknown>()

  return new Proxy(ctx, {
    get(target, prop) {
      // 读要「除回去」：绘制器里的 `globalAlpha *= 0.55` 是读-改-写，
      // 读时乘一次、写时再乘一次就会连乘成 k²、k⁴，叠加层直接淡到看不见
      if (prop === 'globalAlpha') return k > 0 ? target.globalAlpha / k : 0
      const value = Reflect.get(target, prop, target) as unknown
      if (typeof value !== 'function') return value
      const cached = bound.get(prop)
      if (cached) return cached
      const fn = value.bind(target)
      bound.set(prop, fn)
      return fn
    },
    set(target, prop, value) {
      if (prop === 'globalAlpha') {
        target.globalAlpha = typeof value === 'number' ? value * k : (value as number)
        return true
      }
      return Reflect.set(target, prop, value, target)
    }
  })
}
