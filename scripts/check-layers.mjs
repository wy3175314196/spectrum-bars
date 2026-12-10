import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * 分层约束（无第三方依赖）：
 * - capture / processor / render 三层只能引用自己和 shared
 * - state 只能引用自己和 shared
 * - preview 只能引用 render 和 shared
 * - ui 只能引用 shared、state、preview 和自己
 * - 只有 engine 与渲染进程根目录（App.tsx / main.tsx）可以引用三层
 */
const rendererRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../src/renderer')
const sharedRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../src/shared')

const ALLOWED = {
  capture: ['capture'],
  processor: ['processor'],
  render: ['render'],
  state: ['state'],
  preview: ['preview', 'render'],
  export: ['export'],
  ui: ['ui', 'state', 'preview']
}

/** 编排层：允许引用任意层 */
const UNRESTRICTED_DIRS = new Set(['engine'])
/** 渲染进程根目录只放这几个入口文件 */
const ROOT_FILES = new Set(['App.tsx', 'main.tsx', 'env.d.ts'])

const IMPORT_RE = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]/g

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) yield* walk(full)
    else if (/\.(ts|tsx)$/.test(name)) yield full
  }
}

const violations = []
for (const file of walk(rendererRoot)) {
  const rel = relative(rendererRoot, file)
  const parts = rel.split(sep)
  const top = parts[0]

  // 新增顶层目录必须先在 ALLOWED 里登记：以前是「不认识就跳过」，
  // 等于新目录从第一天起就不受任何约束
  if (parts.length === 1) {
    if (!ROOT_FILES.has(top)) {
      violations.push(`${rel}（渲染进程根目录只允许 ${[...ROOT_FILES].join(' / ')}）`)
    }
    continue
  }
  if (UNRESTRICTED_DIRS.has(top)) continue
  const allowed = ALLOWED[top]
  if (!allowed) {
    violations.push(`${rel}（顶层目录 ${top} 没有登记分层规则，请在 ALLOWED 里补上）`)
    continue
  }

  const source = readFileSync(file, 'utf8')
  for (const match of source.matchAll(IMPORT_RE)) {
    const spec = match[1] ?? match[2]
    if (!spec.startsWith('.')) continue
    const target = resolve(dirname(file), spec)
    if (target.startsWith(sharedRoot + sep)) continue
    if (!target.startsWith(rendererRoot + sep)) continue
    const targetTop = relative(rendererRoot, target)
      .split(sep)[0]
      .replace(/\.(ts|tsx)$/, '')
    if (!allowed.includes(targetTop)) {
      violations.push(`${rel} -> ${spec}（${top} 层不允许引用 ${targetTop} 层）`)
    }
  }
}

if (violations.length > 0) {
  console.error('分层检查失败：')
  for (const line of violations) console.error(`  ${line}`)
  process.exit(1)
}
console.log('分层检查通过')
