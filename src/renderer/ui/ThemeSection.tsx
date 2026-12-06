import type { SettingsPatch, ThemeId } from '../../shared/settings'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import { THEMES, themePatch } from '../../shared/themes'
import type { SectionProps } from './sections'
import { SectionHead } from './sections'

/**
 * 主题分区。
 *
 * 与「形态」「外观」的关系：
 *   形态 / 配色 / 背景是正交参数，适合微调；
 *   主题是「已调好的整套」，适合一键接近参考效果。
 * 应用主题会覆盖外观与特效参数，之后再改任何一项都算自定义，
 * 想回到标准值用各分区的「重置」。
 */
export function ThemeSection({ settings, onPatch }: SectionProps) {
  const apply = (id: ThemeId): void => {
    const patch = themePatch(id)
    // 记录当前主题 id：各分区的「重置」据此回到该主题，而不是出厂默认。
    patch.appearance = { ...(patch.appearance ?? {}), theme: id }
    const merged: SettingsPatch = {}
    if (patch.appearance) {
      const { particles, gradient, background, edge, ...rest } = patch.appearance
      merged.appearance = {
        ...rest,
        ...(particles ? { particles } : {}),
        ...(gradient ? { gradient } : {}),
        ...(background ? { background } : {}),
        ...(edge ? { edge } : {})
      }
      if (patch.effects) merged.appearance.effects = patch.effects
    }
    /*
     * 应用主题时清掉自定义壁纸。
     *
     * 壁纸的绘制优先级高于主题背景：不清理的话，
     * 用户选了主题却仍然只看到自己的照片，主题自带的底色永远不出现。
     * 壁纸文件本身不会被删除，随时可以在壁纸分区切回来。
     */
    merged.appearance = {
      ...merged.appearance,
      // 必须合并而不是替换：背景对象里还有主题自己的 stage / 透明度，
      // 直接覆盖成 { customImage: null } 会把主题背景一起抹掉
      background: { ...(merged.appearance?.background ?? {}), customImage: null }
    }
    onPatch(merged)
  }

  /**
   * 不使用主题：回到出厂默认的一套参数。
   *
   * 主题是可选的 —— 很多人只想在桌面上放一条干净的频谱，
   * 不想被某套配色和背景绑住。这里把外观与特效恢复默认，
   * 并把 theme 置空，之后各分区重置也会回到出厂值而不是某个主题。
   */
  const clearTheme = (): void => {
    onPatch({
      appearance: {
        theme: null,
        shape: DEFAULT_SETTINGS.appearance.shape,
        barStyle: DEFAULT_SETTINGS.appearance.barStyle,
        layoutMode: DEFAULT_SETTINGS.appearance.layoutMode,
        mirror: DEFAULT_SETTINGS.appearance.mirror,
        barWidth: DEFAULT_SETTINGS.appearance.barWidth,
        barGap: DEFAULT_SETTINGS.appearance.barGap,
        barRadius: DEFAULT_SETTINGS.appearance.barRadius,
        edgeFade: DEFAULT_SETTINGS.appearance.edgeFade,
        scale: DEFAULT_SETTINGS.appearance.scale,
        gradient: { ...DEFAULT_SETTINGS.appearance.gradient },
        effects: { ...DEFAULT_SETTINGS.appearance.effects },
        /*
         * 背景必须一起重置。
         *
         * 主题会改 background.stage（纸面 / 玻璃 / 钴蓝），
         * 只重置形态和配色的话，那层底色会留下来 ——
         * 用户看到的就是"说好的透明背景怎么还有白底"。
         * 自定义壁纸保留：那是用户自己传的，不属于主题。
         */
        background: {
          ...DEFAULT_SETTINGS.appearance.background,
          customImage: settings.appearance.background.customImage
        }
      }
    })
  }

  return (
    <section className="section">
      <SectionHead title="主题" onReset={() => undefined} />

      <button
        type="button"
        className={`theme-plain${settings.appearance.theme === null ? ' is-active' : ''}`}
        aria-pressed={settings.appearance.theme === null}
        onClick={clearTheme}
      >
        <span className="theme-plain__dot" />
        <span className="theme-plain__text">
          <strong>不使用主题</strong>
          <small>恢复出厂的形态、配色与特效，背景保持透明</small>
        </span>
      </button>

      <div className="theme-grid">
        {THEMES.map(theme => (
          <button
            key={theme.id}
            type="button"
            className={`theme-card${settings.appearance.theme === theme.id ? ' is-active' : ''}`}
            aria-pressed={settings.appearance.theme === theme.id}
            onClick={() => apply(theme.id)}
          >
            <span className={`theme-card__preview theme-card__preview--${theme.id}`} />
            <span className="theme-card__name">{theme.name}</span>
            <span className="theme-card__note">{theme.note}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
