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
  { key: '保留原目标对象与范围', re: /保留用户本来要的东西、对象和范围/, levels: ['term'] },
  { key: 'term 参考 poteto reframe', re: /土豆姐（poteto）的 reframe skill/, levels: ['term'] },
  { key: '定位提示词优化器', re: /提示词优化器/, levels: ['term'] },
  { key: 'reframe 只在内部', re: /内部检查（不要写到输出里）/, levels: ['term'] },
  { key: '选最可能的问题', re: /选最可能的一个/, levels: ['term'] },
  { key: '准确术语与动词', re: /换成准确的领域术语和动词/, levels: ['term'] },
  { key: '补齐约束与成功标准', re: /补齐关键约束与成功标准/, levels: ['term'] },
  { key: '只输出改写后正文', re: /只输出改写后的提示词正文/, levels: ['term'] },
  { key: '不输出教学清单建议', re: /不要标题、前言、解释、教学、术语清单、来源链接、建议、追问或代码围栏/, levels: ['term'] },
  { key: '控制篇幅', re: /20–80 汉字[\s\S]*80–250 汉字[\s\S]*不扩写成长文/, levels: ['term'] },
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
