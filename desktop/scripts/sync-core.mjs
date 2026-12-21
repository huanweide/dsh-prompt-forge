/** 把插件唯一权威提示词内核原样复制进桌面工程，保证打包后的 EXE 不依赖仓库兄弟目录。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE = path.resolve(ROOT, '..', 'lib', 'index.js')
const TARGET = path.join(ROOT, 'vendor', 'lib', 'index.js')

export function syncCore() {
  const canonical = fs.readFileSync(SOURCE, 'utf8')
  const banner = '// AUTO-GENERATED from ../lib/index.js by scripts/sync-core.mjs — 请改上游 lib/index.js 后同步，不要手改本副本。\n'
  const content = banner + canonical
  fs.mkdirSync(path.dirname(TARGET), { recursive: true })
  let previous = ''
  try { previous = fs.readFileSync(TARGET, 'utf8') } catch { /* 首次同步 */ }
  if (previous !== content) fs.writeFileSync(TARGET, content, 'utf8')
  return { source: SOURCE, target: TARGET, changed: previous !== content, bytes: Buffer.byteLength(content) }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const done = syncCore()
  process.stdout.write(`[sync-core] ${done.changed ? '已同步' : '已是最新'}：${done.bytes} bytes → ${done.target}\n`)
}
