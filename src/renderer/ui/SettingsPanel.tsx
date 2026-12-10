import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { AppSettings, SettingsPatch } from '../../shared/settings'
import type { EngineStatus } from '../../shared/status'
import { SettingsStore } from '../state/settingsStore'
import { EffectsSection } from './EffectsSection'
import { PresetSection } from './PresetSection'
import { PreviewStage } from './PreviewStage'
import { AppearanceSection, AudioSection, LyricsSection, SystemSection } from './sections'
import { ThemeSection } from './ThemeSection'
import { WallpaperSection } from './WallpaperSection'

/**
 * 独立的设置面板。
 *
 * 布局按「左侧导航 + 右侧内容」组织，而不是把所有分组堆成一条长滚动：
 * 设置项已经有四十多个，长列表里找一个开关要滚很久；
 * 分组导航能让每个区块都一目了然，也符合常见桌面应用的设置习惯。
 */
type TabId = 'theme' | 'presets' | 'appearance' | 'effects' | 'wallpaper' | 'audio' | 'lyrics' | 'system'

interface TabDef {
  id: TabId
  label: string
  hint: string
  icon: string
}

const TABS: TabDef[] = [
  {
    id: 'theme',
    label: '主题',
    hint: '一键套用整套风格',
    icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z'
  },
  {
    id: 'presets',
    label: '预设',
    hint: '保存与切换你自己的风格',
    icon: 'M6 4h12v16l-6-4-6 4z'
  },
  { id: 'appearance', label: '外观', hint: '形态与配色', icon: 'M4 16c3-8 5 8 8 0s5 8 8 0' },
  {
    id: 'effects',
    label: '特效',
    hint: '光效、粒子与细调',
    icon: 'M12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M6 18l2-2M16 8l2-2'
  },
  { id: 'wallpaper', label: '壁纸', hint: '背景画面与不透明度', icon: 'M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4' },
  { id: 'audio', label: '音频', hint: '采集与频率映射', icon: 'M3 12h3l2-6 3 12 3-9 2 3h5' },
  { id: 'lyrics', label: '歌词', hint: '显示与歌词库', icon: 'M4 6h16M4 12h10M4 18h7' },
  { id: 'system', label: '系统', hint: '启动、窗口与性能', icon: 'M12 8v8M8 12h8M5 5h14v14H5z' }
]

/**
 * 搜索索引：每个分区有哪些可搜索的字段标题。
 *
 * 有了它，搜索才能跨分区工作 —— 否则搜「辉光」时如果停在外观页，
 * 结果会是空白，用户只会以为搜索坏了。
 * 新增字段时把标题加进来即可（匹配时统一转小写）。
 */
const SEARCH_INDEX: Record<TabId, string[]> = {
  theme: ['午夜玻璃', '光环', '银线', '主题'],
  presets: ['预设', '保存当前外观', '导出', '导入', '改名', '删除'],
  appearance: [
    '整体透明度',
    '水平偏移',
    '垂直偏移',
    '柱体宽度',
    '柱体间距',
    '圆角半径',
    '边缘渐隐范围',
    '频谱形态',
    '叠加形态',
    '叠加层透明度',
    '柱体轮廓',
    '上下对称',
    '主色调',
    '色标',
    '热点配色',
    '边缘色',
    '粒子',
    '粒子强度',
    '粒子大小',
    '喷射速度',
    '存活时长',
    '扩散范围',
    '重力',
    '粒子亮度'
  ],
  effects: [
    '柱顶辉光',
    '整体柔光',
    '柔光范围',
    '柔光亮度',
    '鼓点冲击',
    '峰值保持',
    '随频率变色',
    '背景光晕',
    '柱内流光',
    '声波曲线',
    '立体纵深',
    '景深模糊',
    '特效总强度',
    '随音乐情绪调节',
    '节拍涟漪',
    '纵向渐变',
    '柱体回弹',
    '辉光大小',
    '辉光亮度',
    '峰值保持时长',
    '峰值下落速度',
    '冲击波大小',
    '冲击波持续',
    '冲击波数量',
    '光晕亮度',
    '光晕范围',
    '回弹力度'
  ],
  wallpaper: ['舞台背景', '舞台不透明度', '背景画面', '背景不透明度', '跟随频谱配色', '透明'],
  audio: [
    '输入源',
    'FFT 采样点数',
    '柱数',
    '最低频率',
    '最高频率',
    '灵敏度',
    '平滑',
    '静音阈值',
    '自动降级',
    '帧率上限'
  ],
  lyrics: [
    '显示歌词',
    '字号',
    '位置',
    '时间轴微调',
    '对齐方式',
    '颜色',
    '发光',
    '发光颜色',
    '显示歌曲名称',
    '歌曲名称字号',
    '歌名与歌词间距',
    '当前歌曲',
    '歌词文件',
    '呼吸幅度',
    '颜色漂移'
  ],
  system: ['占屏比例', '显示屏幕', '锁定窗口', '开机自启', '本窗口透明度', '自动降级']
}

/** 主窗口还没上报状态时的占位，避免各区拿到 null */
const PENDING_STATUS: EngineStatus = {
  state: 'idle',
  message: null,
  notice: null,
  sources: [],
  selectable: false,
  providerId: 'native',
  barCount: 0,
  fps: 0,
  frameTimeP95: 0,
  quality: 0,
  degraded: false,
  pcmBacklog: 0
}

export function SettingsPanel() {
  const [store, setStore] = useState<SettingsStore | null>(null)
  const [status, setStatus] = useState<EngineStatus>(PENDING_STATUS)
  const [tab, setTab] = useState<TabId>('appearance')
  /** 搜索关键词：有内容时按关键词在右侧定位并高亮，不切换分区 */
  const [query, setQuery] = useState('')

  // 设置窗口是独立渲染进程，要自己拉一份设置并维护 store
  useEffect(() => {
    let cancelled = false
    let created: SettingsStore | null = null
    void window.spectrum.settings.get().then(settings => {
      if (cancelled) return
      created = new SettingsStore(settings)
      setStore(created)
    })
    return () => {
      cancelled = true
      // 必须 dispose：store 在构造时注册了 IPC 监听，
      // 面板重挂载时旧监听不注销会一直累积。
      created?.dispose()
    }
  }, [])

  // 自己没有 Engine，向主进程要主窗口上报的最新状态（柱数、采集是否正常）
  useEffect(() => {
    let alive = true
    const poll = (): void => {
      void window.spectrum.status
        .latest()
        .then(next => {
          // 状态没变就不动 state：主窗口只在状态/画质变化时才上报，
          // 每秒轮询拿回来的往往是同一份内容，没必要整棵树重渲染一遍
          if (alive && next) setStatus(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
        })
        .catch(() => undefined)
    }
    poll()
    const timer = setInterval(poll, 1000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])

  // 设置窗口用普通键盘操作：Ctrl+W 关闭、数字键跳转分组
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null
      const typing = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA'

      if (event.ctrlKey && event.key.toLowerCase() === 'w') {
        event.preventDefault()
        window.close()
        return
      }

      // Ctrl+F 聚焦搜索框：40 多个设置项，翻找不如直接搜
      if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        document.querySelector<HTMLInputElement>('.panel__search')?.focus()
        return
      }

      // Esc 清空搜索并失焦：退出"搜索模式"最直觉的方式
      if (event.key === 'Escape') {
        setQuery('')
        ;(document.activeElement as HTMLElement | null)?.blur()
        return
      }

      // 正在输入时不要抢数字键，否则搜「1920」会跳分区
      if (typing) return

      const index = Number(event.key) - 1
      if (!Number.isNaN(index) && index >= 0 && index < TABS.length && !event.ctrlKey && !event.altKey) {
        setTab(TABS[index].id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const onPatch = useCallback(
    (patch: SettingsPatch) => {
      if (store) void store.patch(patch)
    },
    [store]
  )

  if (!store) return <div className="panel panel--loading">加载设置…</div>

  return (
    <SettingsPanelBody
      store={store}
      status={status}
      tab={tab}
      onTab={setTab}
      onPatch={onPatch}
      query={query}
      onQuery={setQuery}
    />
  )
}

function SettingsPanelBody({
  store,
  status,
  tab,
  onTab,
  onPatch,
  query,
  onQuery
}: {
  store: SettingsStore
  status: EngineStatus
  tab: TabId
  onTab: (id: TabId) => void
  onPatch: (patch: SettingsPatch) => void
  query: string
  onQuery: (q: string) => void
}) {
  const settings = useSyncExternalStore<AppSettings>(store.subscribe, store.get, store.get)

  /*
   * 搜索过滤。
   *
   * CSS 没法根据输入框的值选元素，所以用 useEffect 直接扫 DOM：
   * 给每个 .field 打 is-match。字段数量在几十的量级，一次性扫描开销可以忽略。
   */
  /*
   * 搜索是全分区范围的。
   *
   * 只过滤「当前分区」会被理解成"搜索坏了"：例如搜「辉光」，
   * 它明明存在，但当前停在外观页，结果一片空白。
   * 所以先找第一个有命中的分区并自动切过去，再在那一页里过滤。
   */
  useEffect(() => {
    const q = query.trim().toLowerCase()
    if (!q) return
    const target = TABS.find(t => {
      const keys = SEARCH_INDEX[t.id] ?? []
      return keys.some(k => k.toLowerCase().includes(q))
    })
    if (target && target.id !== tab) onTab(target.id)
  }, [query, onTab, tab])

  /*
   * 依赖必须带 tab：上面的 effect 命中后会自动切分区，
   * 新挂载的分区里所有控件都还没打过 is-match，会被搜索态的 CSS 整片藏掉，
   * 表现为「搜到了、跳过去了、内容区却是空的」。
   */
  // biome-ignore lint/correctness/useExhaustiveDependencies: tab 不在函数体里读，但分区切换必须重扫
  useEffect(() => {
    const q = query.trim().toLowerCase()
    const fields = document.querySelectorAll<HTMLElement>('.panel__body .field')
    fields.forEach(el => {
      const label = el.dataset.label ?? ''
      const hit = q === '' || label.includes(q)
      el.classList.toggle('is-match', hit)
    })
    // 细调项是包着若干 .field 的容器：父容器 display:none 会连命中项一起吃掉，
    // 所以容器自己也要按「内部有没有命中」打标记
    document.querySelectorAll<HTMLElement>('.panel__body .tuning-field').forEach(el => {
      el.classList.toggle('is-match', q === '' || el.querySelector('.field.is-match') !== null)
    })
    // 分区级：整个分区一个都没命中就整体隐藏，避免留一堆空标题
    document.querySelectorAll<HTMLElement>('.panel__body .section').forEach(sec => {
      const any = sec.querySelector('.field.is-match') !== null
      sec.classList.toggle('is-match', q === '' || any)
    })
  }, [query, tab])
  const active = TABS.find(t => t.id === tab) ?? TABS[0]

  return (
    <div className="panel">
      <nav className="panel__nav">
        <div className="panel__brand">
          <span className="panel__brand-mark" />
          频谱条
        </div>
        <div className="panel__tabs">
          {TABS.map(item => (
            <button
              key={item.id}
              type="button"
              className={`panel__tab${item.id === tab ? ' is-active' : ''}`}
              onClick={() => onTab(item.id)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={item.icon} />
              </svg>
              <span>{item.label}</span>
            </button>
          ))}
        </div>
        <div className="panel__foot">
          <span className="panel__saved">修改即时生效并自动保存</span>
        </div>
      </nav>

      <main className="panel__main">
        <header className="panel__head">
          <div className="panel__head-text">
            <h1>{active.label}</h1>
            <p>{active.hint}</p>
          </div>
          <input
            className="panel__search"
            type="search"
            placeholder="搜索设置项…"
            value={query}
            onChange={e => onQuery(e.target.value)}
          />
        </header>
        <PreviewStage appearance={settings.appearance} />
        <div className={`panel__body${query.trim() ? ' is-searching' : ''}`}>
          {tab === 'theme' && <ThemeSection settings={settings} onPatch={onPatch} />}
          {tab === 'presets' && <PresetSection settings={settings} onPatch={onPatch} />}
          {tab === 'appearance' && <AppearanceSection settings={settings} onPatch={onPatch} />}
          {tab === 'effects' && <EffectsSection settings={settings} onPatch={onPatch} />}
          {tab === 'wallpaper' && <WallpaperSection settings={settings} onPatch={onPatch} />}
          {tab === 'audio' && <AudioSection settings={settings} status={status} onPatch={onPatch} />}
          {tab === 'lyrics' && <LyricsSection settings={settings} onPatch={onPatch} />}
          {tab === 'system' && <SystemSection settings={settings} status={status} onPatch={onPatch} />}
        </div>
      </main>
    </div>
  )
}
