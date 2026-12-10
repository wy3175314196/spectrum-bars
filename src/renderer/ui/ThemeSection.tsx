import type { SettingsPatch, ThemeId } from '../../shared/settings'
import { cloneAppearance, DEFAULT_SETTINGS, snapshotCustom } from '../../shared/settings'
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
    /*
     * 套主题前把用户当前的自定义外观存成快照。
     *
     * 主题会整体覆盖形态 / 配色 / 背景 / 特效，没有快照的话，
     * 点「不使用主题」只能回到出厂默认 —— 用户调好的那套就永久丢了。
     * 只有当前不在主题里才写快照：已经在主题里再点另一个主题，
     * 不该把上一套主题的参数当成"用户自己调的东西"存下来。
     */
    const custom =
      settings.appearance.theme === null ? snapshotCustom(settings.appearance) : settings.presets.custom
    onPatch({ ...merged, presets: { custom, activeId: null } })
  }

  /**
   * 不使用主题：优先还原套主题前用户自己调好的那套外观。
   *
   * 主题是可选的 —— 很多人只想在桌面上放一条干净的频谱，
   * 不想被某套配色和背景绑住。有快照就还原快照（这才是用户真正在用的东西），
   * 从没套过主题才退回出厂默认。
   * 壁纸以「当前选中的」为准：套主题后新传的图片不该被快照里的旧图盖掉。
   */
  const clearTheme = (): void => {
    const saved = settings.presets.custom
    const wallpaper = settings.appearance.background.customImage
    if (saved) {
      const restored = cloneAppearance(saved)
      restored.theme = null
      restored.background = {
        ...restored.background,
        customImage: wallpaper ?? restored.background.customImage
      }
      onPatch({ appearance: restored, presets: { activeId: null } })
      return
    }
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
      <SectionHead title="主题" />

      <button
        type="button"
        className={`theme-plain${settings.appearance.theme === null ? ' is-active' : ''}`}
        aria-pressed={settings.appearance.theme === null}
        onClick={clearTheme}
      >
        <span className="theme-plain__dot" />
        <span className="theme-plain__text">
          <strong>不使用主题</strong>
          <small>
            {settings.presets.custom
              ? '还原你套主题前调好的那套外观'
              : '恢复出厂的形态、配色与特效，背景保持透明'}
          </small>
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
