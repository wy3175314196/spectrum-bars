import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * 分层约束（无第三方依赖）：
 * - capture / processor / render 三层只能引用自己和 shared
 * - state 只能引用自己和 shared
 * - ui 只能引用 shared、state 和自己
 * - 只有 engine 与渲染进程根目录（App.tsx / main.tsx）可以引用三层
 */
const rendererRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../src/renderer')
const sharedRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../src/shared')

const ALLOWED = {
  capture: ['capture'],
  processor: ['processor'],
  render: ['render'],
  state: ['state'],
  ui: ['ui', 'state']
}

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
  const top = rel.split(sep)[0]
  const allowed = ALLOWED[top]
  if (!allowed) continue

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
