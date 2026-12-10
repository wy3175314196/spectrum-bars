# 扩展点

新增功能前先看这里，避免把代码塞进错误的位置。
每一节都说明了「改哪些文件」和「为什么在那里」。

## 新增一个频谱形态

1. 在 `src/renderer/render/shapes/` 新建文件，导出一个 `ShapePainter`
2. 在 `SpectrumRenderer.ts` 的 `SHAPE_PAINTERS` 表里注册
3. 在 `shared/settings.ts` 的 `SPECTRUM_SHAPES` 加名字，`SHAPE_LABELS` 加中文
4. 在 `shared/shapeCapability.ts` 归类（极坐标 / 柱状 / 有没有柱顶）
5. 在 `renderer/ui/sections.tsx` 的 `SHAPE_HINTS` 补一句说明
6. 跑 `npm run check`：能力表测试会强制你分类，漏了会失败

绘制器拿到的 `ShapeContext` 已包含所有需要的数据，**不要再传 `this`**。
新增字段就改 `ShapeContext.ts` 一处，所有绘制器自动可用。

## 新增一个特效

1. `shared/settings.ts` 的 `EffectSettings` 加布尔开关
2. 若要细调，`EffectTuning` 加参数（依次改 5 处：类型、默认值、merge、LIMITS、schema）
3. `shared/shapeCapability.ts` 的 `effectApplicability` 声明它在哪些形态成立
4. 渲染器里用 `tune?.xxx ?? 1` 读取，**带默认值**，旧配置才能正常读

注意：开关只决定「有没有」，`tuning` 决定「多大」。两者分开。

## 新增一个设置项

任何设置都必须同步改这 5 处，漏一处就会出现「重启后恢复默认」：

```
shared/settings.ts        类型 + LIMITS + DEFAULT_SETTINGS + mergeSettings
shared/settingsSchema.ts  zod 校验（每个叶子都要 .catch，避免一个坏值毁掉整块）
renderer/ui/...           界面
主进程读取                 settings.get().xxx
tests/                    至少一条读写测试
```

**校验务必逐项过滤而不是整块 `.catch`** —— 历史上 `searchDirs` 和 `offsetOverrides`
都因为整块回落，导致用户辛苦调的配置被一个坏值清空。

## 新增一个设置分区

1. `renderer/ui/` 新建 `XxxSection.tsx`，导出接受 `SectionProps` 的组件
2. `SettingsPanel.tsx` 的 `TABS` 加一项（含 icon）
3. 同文件 `SEARCH_INDEX` 补上该分区所有字段标题
4. `panel__body` 的条件渲染加一行

`SEARCH_INDEX` 是手工维护的。加了字段忘了加索引 → 搜不到，但功能正常。

## 新增一个舞台背景

1. `StageBackground.ts` 的 `paintXxx` 加一个方法
2. `switch` 里加分支
3. `shared/settings.ts` 的 `STAGE_BACKGROUNDS` 和 `STAGE_BACKGROUND_LABELS` 加名字

背景画在离屏画布上缓存，只有尺寸/预设/透明度变化才重绘。
**逐帧只做 drawImage**，不要在 `draw()` 里加实时计算。

## 新增一个音频输入源

`src/renderer/capture/` 下实现 provider，参考 `NativeWasapiProvider`。
必须实现 `readBins` / `dispose` / 状态回调三板斧。
主进程侧若需要外部进程（如 WASAPI 侧车），放 `src/main/system/`。

## 性能约束（渲染层）

- **不要在 render 循环里分配对象**：粒子颜色、渐变都复用实例
- **不要每帧 `createRadialGradient`**：除非数量很小（辉光是每柱一个，已验证可接受）
- **每帧开头 `setTransform` 重置**：任何漏掉的 `restore` 会逐帧累积
- 粒子池有上限，新增粒子类型要加配额，否则会挤掉已有类型

## 文件规模约定

**新增文件**控制在 300 行以内；函数 15 行以内；参数超过 4 个用参数对象（参考 `ShapeContext`）。

现存超标文件是历史遗留，处理原则是「改动时顺手拆，不为拆而拆」：

| 文件 | 行数 | 保留理由 |
| --- | --- | --- |
| SpectrumRenderer.ts | 1362 | 渲染编排 + 特效门控，拆开会让帧循环跨文件跳转 |
| settings.ts | 1211 | 类型 / 默认值 / 合并 / 常量同源，拆开反而增加查找成本 |
| sections.tsx | 1201 | 设置项表单，按分区拆过一轮后剩下的都是共用的 |
| ParticleField.ts | 1021 | 粒子池是单一数据结构，拆分要跨文件共享并行数组 |
| Effects.ts | 735 | 各特效共享同一份 ctx 和时间基准 |

判断标准不是行数，而是**「读这个功能要跳几个文件」**：
一个概念散在 5 个文件里比一个 800 行文件更难维护。

## 验证要求

不要只说「代码写好了」。能用像素验证的就验证：

- 视觉改动 → 截图 + 像素统计
- 设置改动 → 读写测试
- 性能改动 → 前后 fps/p95 对比
