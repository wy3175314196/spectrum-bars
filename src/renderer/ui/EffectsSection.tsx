import type { SpectrumShape } from '../../shared/settings'
import { DEFAULT_SETTINGS, LIMITS } from '../../shared/settings'
import { effectApplicability, effectInapplicableReason } from '../../shared/shapeCapability'
import { themeEffects } from '../../shared/themes'
import { SwitchField } from './controls/Fields'
import { Slider } from './controls/Slider'
import type { SectionProps } from './sections'
import { SectionHead } from './sections'

/**
 * 特效分区。
 *
 * 从「外观」里拆出来单独成页：形态/配色是"长什么样"，
 * 特效是"动起来什么样"，两者调起来是两种心态，堆在一起太长。
 */
export function EffectsSection({ settings, onPatch }: SectionProps) {
  const a = settings.appearance
  const tun = a.effects.tuning
  const applicable = (effect: string): boolean => effectApplicability(a.shape)[effect] !== false
  const applyReason = (effect: string, shape: SpectrumShape, normal: string): string =>
    applicable(effect) ? normal : `不适用：${effectInapplicableReason(effect, shape)}`

  return (
    <section className="section">
      <SectionHead
        title="特效"
        onReset={() =>
          onPatch({
            appearance: {
              // 套了主题就回到该主题的特效，否则回到出厂默认
              effects: {
                ...(themeEffects(a.theme) ?? DEFAULT_SETTINGS.appearance.effects),
                tuning: {
                  ...((themeEffects(a.theme) ?? DEFAULT_SETTINGS.appearance.effects).tuning ??
                    DEFAULT_SETTINGS.appearance.effects.tuning)
                }
              }
            }
          })
        }
      />{' '}
      <div className="section__sub">光效与色彩</div>
      <SwitchField
        label="柱顶辉光"
        hint={applyReason('bloom', a.shape, '越响越亮，霓虹质感')}
        checked={a.effects.bloom}
        disabled={!applicable('bloom')}
        onChange={v => onPatch({ appearance: { effects: { bloom: v } } })}
      />
      <SwitchField
        label="整体柔光"
        hint="整幅画面晕开一层光，柱子之间互相晕染（浅色背景自动跳过）"
        checked={a.effects.glow}
        onChange={v => onPatch({ appearance: { effects: { glow: v } } })}
      />
      <SwitchField
        label="峰值保持"
        hint={applyReason('peakHold', a.shape, '柱顶短暂停留的白色亮块')}
        checked={a.effects.peakHold}
        disabled={!applicable('peakHold')}
        onChange={v => onPatch({ appearance: { effects: { peakHold: v } } })}
      />
      <SwitchField
        label="颜色随频率"
        hint="低频偏蓝紫，高频偏青绿"
        checked={a.effects.spectrumColor}
        onChange={v => onPatch({ appearance: { effects: { spectrumColor: v } } })}
      />
      <SwitchField
        label="背景光晕"
        hint="底部中央自下而上的呼吸光"
        checked={a.effects.aura}
        onChange={v => onPatch({ appearance: { effects: { aura: v } } })}
      />
      <SwitchField
        label="能量流光"
        hint={applyReason('energyFlow', a.shape, '柱内上下流动的高光带')}
        checked={a.effects.energyFlow}
        disabled={!applicable('energyFlow')}
        onChange={v => onPatch({ appearance: { effects: { energyFlow: v } } })}
      />
      <SwitchField
        label="声波曲线"
        hint={applyReason('waveform', a.shape, '叠加一条平滑波形，刚柔并济')}
        checked={a.effects.waveform}
        disabled={!applicable('waveform')}
        onChange={v => onPatch({ appearance: { effects: { waveform: v } } })}
      />
      <SwitchField
        label="景深压暗"
        hint="两侧渐暗，突出中间主体"
        checked={a.effects.depthBlur}
        onChange={v => onPatch({ appearance: { effects: { depthBlur: v } } })}
      />
      <SwitchField
        label="柱体回弹"
        hint="峰值时冲过头再弹回，画面更有动感"
        checked={a.effects.bounce}
        onChange={v => onPatch({ appearance: { effects: { bounce: v } } })}
      />
      <SwitchField
        label="节拍冲击波"
        hint={applyReason('ripple', a.shape, '检测到鼓点时从中心扩散光圈，大小随机')}
        checked={a.effects.ripple}
        disabled={!applicable('ripple')}
        onChange={v => onPatch({ appearance: { effects: { ripple: v } } })}
      />
      <SwitchField
        label="柱体纵向渐变"
        hint={applyReason('verticalGradient', a.shape, '顶部亮、底部暗，模拟上方光源的立体感')}
        checked={a.effects.verticalGradient}
        disabled={!applicable('verticalGradient')}
        onChange={v => onPatch({ appearance: { effects: { verticalGradient: v } } })}
      />
      <SwitchField
        label="随音乐情绪调节"
        hint="鼓点密集时更炫，安静段落自动收敛"
        checked={a.effects.adaptive}
        onChange={v => onPatch({ appearance: { effects: { adaptive: v } } })}
      />
      <Slider
        label="特效总强度"
        value={a.effects.intensity}
        min={LIMITS.effectIntensity.min}
        max={LIMITS.effectIntensity.max}
        step={0.01}
        display={`${Math.round(a.effects.intensity * 100)}%`}
        onChange={v => onPatch({ appearance: { effects: { intensity: v } } })}
      />
      <div className="section__sub">
        特效细调
        <button
          type="button"
          className="section__reset"
          onClick={() =>
            onPatch({
              appearance: { effects: { tuning: { ...DEFAULT_SETTINGS.appearance.effects.tuning } } }
            })
          }
        >
          恢复标准
        </button>
      </div>
      <TuningSlider
        label="辉光大小"
        hint="柱顶光晕的半径"
        value={tun.bloomSize}
        disabled={!a.effects.bloom || !applicable('bloom')}
        onChange={v => onPatch({ appearance: { effects: { tuning: { bloomSize: v } } } })}
      />
      <TuningSlider
        label="辉光亮度"
        hint="柱顶光晕的明亮程度"
        value={tun.bloomBright}
        disabled={!a.effects.bloom || !applicable('bloom')}
        onChange={v => onPatch({ appearance: { effects: { tuning: { bloomBright: v } } } })}
      />
      <TuningSlider
        label="柔光范围"
        hint="整幅光晕晕开多大"
        value={tun.glowSize}
        disabled={!a.effects.glow}
        onChange={v => onPatch({ appearance: { effects: { tuning: { glowSize: v } } } })}
      />
      <TuningSlider
        label="鼓点冲击"
        hint="命中鼓点时亮度与尺寸的额外抬升；0 等于不理会鼓点"
        value={tun.beatStrength}
        onChange={v => onPatch({ appearance: { effects: { tuning: { beatStrength: v } } } })}
      />
      <TuningSlider
        label="柔光亮度"
        hint="整幅光晕的明亮程度，鼓点会额外提亮"
        value={tun.glowStrength}
        disabled={!a.effects.glow}
        onChange={v => onPatch({ appearance: { effects: { tuning: { glowStrength: v } } } })}
      />
      <TuningSlider
        label="峰值保持时长"
        hint="柱顶亮块停留多久"
        value={tun.peakHold}
        disabled={!a.effects.peakHold || !applicable('peakHold')}
        onChange={v => onPatch({ appearance: { effects: { tuning: { peakHold: v } } } })}
      />
      <TuningSlider
        label="峰值下落速度"
        hint="越大落得越快"
        value={tun.peakFall}
        disabled={!a.effects.peakHold || !applicable('peakHold')}
        onChange={v => onPatch({ appearance: { effects: { tuning: { peakFall: v } } } })}
      />
      <TuningSlider
        label="冲击波大小"
        hint="光圈扩散的半径"
        value={tun.rippleSize}
        disabled={!a.effects.ripple || !applicable('ripple')}
        onChange={v => onPatch({ appearance: { effects: { tuning: { rippleSize: v } } } })}
      />
      <TuningSlider
        label="冲击波持续"
        hint="越大扩得越远、越慢"
        value={tun.rippleLife}
        disabled={!a.effects.ripple || !applicable('ripple')}
        onChange={v => onPatch({ appearance: { effects: { tuning: { rippleLife: v } } } })}
      />
      <TuningSlider
        label="冲击波数量"
        hint="每个节拍最多几根柱子放环（1–3）"
        value={tun.rippleCount}
        min={1}
        max={3}
        step={1}
        disabled={!a.effects.ripple || !applicable('ripple')}
        onChange={v => onPatch({ appearance: { effects: { tuning: { rippleCount: v } } } })}
      />
      <TuningSlider
        label="光晕亮度"
        hint="底部/中心背景光的强度"
        value={tun.auraStrength}
        disabled={!a.effects.aura}
        onChange={v => onPatch({ appearance: { effects: { tuning: { auraStrength: v } } } })}
      />
      <TuningSlider
        label="光晕范围"
        hint="背景光铺开的大小"
        value={tun.auraSize}
        disabled={!a.effects.aura}
        onChange={v => onPatch({ appearance: { effects: { tuning: { auraSize: v } } } })}
      />
      <TuningSlider
        label="回弹力度"
        hint="柱高冲过头的幅度"
        value={tun.bounceStrength}
        disabled={!a.effects.bounce}
        onChange={v => onPatch({ appearance: { effects: { tuning: { bounceStrength: v } } } })}
      />
    </section>
  )
}

function TuningSlider({
  label,
  hint,
  value,
  onChange,
  disabled = false,
  min = 0,
  max = 3,
  step = 0.05
}: {
  label: string
  hint: string
  value: number
  onChange: (v: number) => void
  disabled?: boolean
  min?: number
  max?: number
  step?: number
}): React.ReactElement {
  const isCount = step >= 1
  return (
    <div className="tuning-field">
      <Slider
        label={label}
        value={value}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        display={isCount ? String(Math.round(value)) : `${Math.round(value * 100)}%`}
        onChange={onChange}
      />
      <div className="tuning-field__hint">{hint}</div>
    </div>
  )
}
