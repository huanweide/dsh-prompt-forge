/**
 * 表述覆盖率自测：数的是「用户给的语义种子，有多少真的落进了提示词」。
 *
 * 两档口径（v0.2.0 起只有两档）：
 * 1. 种子覆盖 —— 狂想四线 + 土豆姐方法论 + 术语翻译，是否各自命中对应档位；
 * 2. 档位阶梯 —— term ⊂ wild：wild 必须覆盖 term 的语义种子，并明显更厚；
 * 3. 表述冗余 —— 同一句要求不得在档内重复两次以上（防堆砌充数）。
 *
 * 跑：node scripts/coverage.mjs
 */
import { __test__ } from '../lib/index.js'

const { SYSTEMS, LEVELS } = __test__
const TIERS = ['term', 'wild']

/** 用户口述与土豆姐方法论里必须被覆盖的语义种子。 */
const SEEDS = [
  { key: '术语翻译', re: /术语/, levels: ['term', 'wild'] },
  { key: '术语白话括号', re: /括号白话解释/, levels: ['term', 'wild'] },
  { key: '保留原目标与约束', re: /保留原目标与约束/, levels: ['term'] },
  { key: 'term 参考 poteto reframe', re: /土豆姐（poteto）的 reframe skill/, levels: ['term'] },
  { key: '歧义先列候选问题', re: /可能指向多个问题/, levels: ['term'] },
  { key: '术语 8–12 条按影响排序', re: /8–12 个[\s\S]*按改变实现的程度从高到低/, levels: ['term'] },
  { key: '术语带白话/原话/实例/请求', re: /术语表[\s\S]*一句大白话解释[\s\S]*对应原话[\s\S]*公开项目、论文或系统，附链接[\s\S]*向 agent 提出什么更准确的要求/, levels: ['term'] },
  { key: '邻近领域迁移与失效', re: /邻近领域[\s\S]*什么能迁移[\s\S]*类比在哪里失效/, levels: ['term'] },
  { key: '未提但该在意的事', re: /你没提但该在意的事/, levels: ['term'] },
  { key: '用新术语重写', re: /用新术语重写/, levels: ['term'] },
  { key: '不编造引用', re: /不要编造 URL、论文名或引用/, levels: ['term'] },
  { key: '融入 xAI 土豆姐', re: /xAI 土豆姐/, levels: ['wild'] },
  { key: '先复述目标与问题', re: /先复述目标与问题/, levels: ['wild'] },
  { key: '需求变选择题', re: /把说不清的变成选择题/, levels: ['wild'] },
  { key: '写深不写大', re: /写深不写大/, levels: ['wild'] },
  { key: '垂直切片', re: /垂直切片/, levels: ['wild'] },
  { key: '验证先行', re: /验证先行/, levels: ['wild'] },
  { key: '一句话版', re: /一句话版/, levels: ['wild'] },
  { key: '目标', re: /目标/, levels: ['term', 'wild'] },
  { key: '约束', re: /约束/, levels: ['term', 'wild'] },
  { key: '假设逐条', re: /假设：/, levels: ['wild'] },
  { key: '快 100 倍', re: /快 100 倍/, levels: ['wild'] },
  { key: '删掉一半代码库', re: /删掉一半代码库/, levels: ['wild'] },
  { key: 'bug → 属性测试', re: /每一个 bug 都变成属性测试/, levels: ['wild'] },
  { key: '隐式不变量 / 反例', re: /隐式不变量[\s\S]{0,80}反例/, levels: ['wild'] },
  { key: '逐条可判定', re: /逐条可判定/, levels: ['wild'] },
  { key: '字数预算', re: /不超过 1800 汉字/, levels: ['wild'] },
]

let hit = 0
let total = 0
console.log('种子 × 档位 覆盖矩阵（只有两档：术语 / 狂想）\n')
console.log('  ' + '种子'.padEnd(18, ' ') + TIERS.map((t) => t.padEnd(8, ' ')).join(' '))
for (const seed of SEEDS) {
  const cells = TIERS.map((level) => {
    const should = seed.levels.includes(level)
    const has = seed.re.test(SYSTEMS[level])
    const good = should === has
    total += 1
    if (good) hit += 1
    return (has ? '●' : '○') + (good ? ' ' : '✗')
  })
  console.log(`  ${seed.key.padEnd(18, ' ')} ${cells.join('      ')}`)
}
console.log('\n  ● 命中  ○ 未含  ✗ 与预期不符')

// 阶梯：wild 必须更厚，且两档都存在
const lens = { term: SYSTEMS.term.length, wild: SYSTEMS.wild.length }
const ladder = typeof SYSTEMS.term === 'string' && typeof SYSTEMS.wild === 'string' && lens.term < lens.wild
const twoTiersOnly = LEVELS.length === 2 && LEVELS.join(',') === 'term,wild' && SYSTEMS.forge === undefined

// 冗余：同一句话不得重复多次
function maxRepeat(text) {
  const seen = new Map()
  for (const line of text.split('\n').map((l) => l.trim()).filter((l) => l.length > 12)) {
    seen.set(line, (seen.get(line) ?? 0) + 1)
  }
  return Math.max(0, ...seen.values())
}
const repeats = { term: maxRepeat(SYSTEMS.term), wild: maxRepeat(SYSTEMS.wild) }
const noPadding = Object.values(repeats).every((n) => n <= 1)

console.log('\n档位与冗余')
console.log(`  字符数  term ${lens.term} < wild ${lens.wild}  → ${ladder ? '递增 ✓' : '不递增 ✗'}`)
console.log(`  仅两档  ${LEVELS.join(' / ')}（旧 forge ${SYSTEMS.forge === undefined ? '已下线 ✓' : '仍在 ✗'}）`)
console.log(`  句重复  term ${repeats.term} / wild ${repeats.wild}  → ${noPadding ? '无堆砌 ✓' : '有堆砌 ✗'}`)

const pct = Math.round((hit / total) * 100)
console.log(`\n种子覆盖率 ${hit}/${total} = ${pct}%`)
const allGood = hit === total && ladder && twoTiersOnly && noPadding
console.log(allGood ? '\nCOVERAGE OK' : '\nCOVERAGE FAILED')
if (!allGood) process.exitCode = 1
