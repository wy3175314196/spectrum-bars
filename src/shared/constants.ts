/**
 * 分析器字节数据对应的 dB 量程，固定不变。
 * AnalyserNode 的字节输出是按 [minDecibels, maxDecibels] 线性映射到 0..255 的，
 * 所以"灵敏度增益"可以直接按 dB 偏移来算。
 */
export const MIN_DECIBELS = -100
export const MAX_DECIBELS = -30
export const DB_RANGE = MAX_DECIBELS - MIN_DECIBELS

export const FFT_SIZES = [512, 1024, 2048, 4096, 8192] as const

/** 0 表示不限制，跟随显示器刷新率 */
export const FPS_LIMITS = [30, 60, 0] as const

/**
 * 柱数上限，防止极小柱宽时画出上千根柱。
 *
 * 这个上限直接决定「柱宽调到最小时能铺多宽」：
 * 1920 屏、2px 柱宽理论上要 944 根，上限 256 时只能填满 27%，
 * 右边会空出一大片。用户调小柱宽本来就是为了更密，
 * 所以上限要跟着放宽到能铺满 4K 的量级。
 */
export const MAX_BARS = 1024

/** 画布四周留白（CSS px） */
export const HORIZONTAL_PADDING = 16
export const VERTICAL_PADDING = 24
