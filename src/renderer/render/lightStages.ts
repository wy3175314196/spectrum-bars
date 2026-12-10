/**
 * 浅色舞台集合。
 *
 * 相加混合（lighter）在浅底上会迅速烧成白色：亮核、整体柔光、呼吸光晕
 * 在这些舞台上必须换混合模式或直接跳过。两处判定必须一致，
 * 否则会出现「主画面按浅色处理、背景层仍按深色叠光」的烧白。
 */
const LIGHT_STAGES = new Set(['glass', 'paper', 'mono', 'inkpaper'])

export function isLightStage(stage: string | null | undefined): boolean {
  return stage != null && LIGHT_STAGES.has(stage)
}
