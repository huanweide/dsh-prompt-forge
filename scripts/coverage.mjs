/**
 * 表述覆盖率自测：数的是「用户给的语义种子，有多少真的落进了提示词」。
 *
 * 三个口径：
 * 1. 种子覆盖 —— 四条狂想线 + 术语翻译 + 结构化五块，是否各自命中对应档位；
 * 2. 档位阶梯 —— term ⊂ forge ⊂ wild 的强度是否递增（字符数与要求条数都递增）；
 * 3. 表述冗余 —— 同一句要求不得在档内重复三遍以上（防堆砌充数）。
 *
 * 跑：node scripts/coverage.mjs
 */
import { __test__ } from '../lib/index.js'

const { SYSTEMS } = __test__

/** 用户口述里必须被覆盖的语义种子。 */
const SEEDS = [
  { key: '快 100 倍', re: /快 100 倍/, levels: ['wild'] },
  { key: '删掉一半代码库', re: /删掉一半代码库/, levels: ['wild'] },
  { key: 'bug → 属性测试', re: /bug 都变成属性测试/, levels: ['wild'] },
  { key: '隐式不变量 / 反例', re: /隐式不变量[\s\S]{0,40}反例/, levels: ['wild'] },
  { key: '术语翻译', re: /术语/, levels: ['term', 'forge', 'wild'] },
  { key: '目标', re: /目标/, levels: ['forge', 'wild'] },
  { key: '约束', re: /约束/, levels: ['term', 'forge', 'wild'] },
  { key: '验收标准', re: /验收标准/, levels: ['forge', 'wild'] },
  { key: '非目标', re: /非目标/, levels: ['forge', 'wild'] },
  { key: '交付物', re: /交付物/, levels: ['forge', 'wild'] },
  { key: '狂想一层', re: /狂想 \+1 层/, levels: ['forge', 'wild'] },
  { key: '狂想二层', re: /狂想 \+2 层/, levels: ['wild'] },
]

let hit = 0
let total = 0
console.log('种子 × 档位 覆盖矩阵\n')
for (const seed of SEEDS) {
  const cells = ['term', 'forge', 'wild'].map((level) => {
    const should = seed.levels.includes(level)
    const has = seed.re.test(SYSTEMS[level])
    const good = should === has
    total += 1
    if (good) hit += 1
    return (has ? '●' : '○') + (good ? ' ' : '✗')
  })
  console.log(`  ${seed.key.padEnd(18, ' ')} ${cells.join('  ')}`)
}
console.log('\n  ● 命中  ○ 未含  ✗ 与预期不符')

// 阶梯：强度必须递增
const lens = { term: SYSTEMS.term.length, forge: SYSTEMS.forge.length, wild: SYSTEMS.wild.length }
const ladder = lens.term < lens.forge && lens.forge < lens.wild
const steps = ['term', 'forge', 'wild'].map((l) => (SYSTEMS[l].match(/狂想 \+[12] 层/g) ?? []).length)
const stepsUp = (steps[0] ?? 0) <= (steps[1] ?? 0) && (steps[1] ?? 0) <= (steps[2] ?? 0)

// 冗余：同一句话不得重复三次
function maxRepeat(text) {
  const seen = new Map()
  for (const line of text.split('\n').map((l) => l.trim()).filter((l) => l.length > 12)) {
    seen.set(line, (seen.get(line) ?? 0) + 1)
  }
  return Math.max(0, ...seen.values())
}
const repeats = { term: maxRepeat(SYSTEMS.term), forge: maxRepeat(SYSTEMS.forge), wild: maxRepeat(SYSTEMS.wild) }
const noPadding = Object.values(repeats).every((n) => n <= 1)

console.log('\n档位阶梯')
console.log(`  字符数  term ${lens.term} < forge ${lens.forge} < wild ${lens.wild}  → ${ladder ? '递增 ✓' : '不递增 ✗'}`)
console.log(`  狂想层  ${steps.join(' → ')}  → ${stepsUp ? '不倒退 ✓' : '倒退 ✗'}`)
console.log(`  句重复  term ${repeats.term} / forge ${repeats.forge} / wild ${repeats.wild}  → ${noPadding ? '无堆砌 ✓' : '有堆砌 ✗'}`)

const pct = Math.round((hit / total) * 100)
console.log(`\n种子覆盖率 ${hit}/${total} = ${pct}%`)
const allGood = hit === total && ladder && stepsUp && noPadding
console.log(allGood ? '\nCOVERAGE OK' : '\nCOVERAGE FAILED')
if (!allGood) process.exitCode = 1