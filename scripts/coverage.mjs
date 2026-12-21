/**
 * 表述覆盖率自测：数的是「用户给的语义种子，有多少真的落进了提示词」。
 *
 * 两档口径：
 * 1. 种子覆盖 —— 两档各自的语义契约是否落进系统提示词；
 * 2. 档位阶梯 —— wild 必须比 term 更厚；
 * 3. 表述冗余 —— 同一句要求不得重复两次以上。
 *
 * 跑：node scripts/coverage.mjs
 */
import { __test__ } from '../lib/index.js'

const { SYSTEMS, LEVELS } = __test__
const TIERS = ['term', 'wild']

/** 用户口述与土豆姐方法论里必须被覆盖的语义种子。 */
const SEEDS = [
  { key: '术语', re: /术语/, levels: ['term', 'wild'] },
  { key: '白话括号', re: /括号白话解释|白话解释/, levels: ['term', 'wild'] },
  { key: '保留原目标对象范围', re: /保留用户本来要的东西、对象和范围/, levels: ['term'] },
  { key: 'term 参考 poteto reframe', re: /土豆姐（poteto）的 reframe skill/, levels: ['term'] },
  { key: '定位提示词优化器', re: /提示词优化器/, levels: ['term'] },
  { key: 'reframe 只在内部', re: /内部检查（不要写到输出里）/, levels: ['term'] },
  { key: '选最可能的问题', re: /选最可能的一个/, levels: ['term'] },
  { key: '准确术语与动词', re: /换成准确的领域术语和动词/, levels: ['term'] },
  { key: '补齐约束与成功标准', re: /补齐关键约束与成功标准/, levels: ['term', 'wild'] },
  { key: '只输出改写后正文', re: /只输出改写后的提示词正文/, levels: ['term'] },
  { key: '不输出教学清单建议', re: /不要标题、前言、解释、教学、术语清单、来源链接、建议、追问或代码围栏/, levels: ['term'] },
  { key: '控制篇幅', re: /20–80 汉字[\s\S]*80–250 汉字[\s\S]*不扩写成长文/, levels: ['term'] },
  { key: 'wild 参考 xAI 土豆姐', re: /xAI 土豆姐/, levels: ['wild'] },
  { key: '在术语优化基础上升级', re: /先在内部完成术语档同等的优化/, levels: ['wild'] },
  { key: '狂想本质', re: /会迫使方案质变的量级/, levels: ['wild'] },
  { key: '大胆目标：提速 10 倍', re: /提速 10 倍/, levels: ['wild'] },
  { key: '大胆目标：零错误/零回归', re: /关键路径零未处理错误、零回归/, levels: ['wild'] },
  { key: '不套固定四条', re: /不机械套固定条目/, levels: ['wild'] },
  { key: '目标必须改变解法', re: /结构、算法或架构改变/, levels: ['wild'] },
  { key: '禁止假装达标', re: /放宽口径、删验收、堆资源、隐瞒失败/, levels: ['wild'] },
  { key: '工程底线', re: /关键不变量、边界输入、并发、故障与降级路径/, levels: ['wild'] },
  { key: '验证先行', re: /验证先行，先写会失败的测试或验收脚本/, levels: ['wild'] },
  { key: '不达目标不虚报', re: /报告可达上界与证据，不编造数字/, levels: ['wild'] },
  { key: '假设逐条', re: /假设：/, levels: ['wild'] },
  { key: '写深不写大', re: /写深不写大/, levels: ['wild'] },
  { key: '垂直切片', re: /## 垂直切片/, levels: ['wild'] },
  { key: '一句话版', re: /一句话版/, levels: ['wild'] },
  { key: '目标', re: /目标/, levels: ['term', 'wild'] },
  { key: '约束', re: /约束/, levels: ['term', 'wild'] },
  { key: '字数预算', re: /约 500–1200 汉字、绝不超过 1600 汉字/, levels: ['wild'] },
  { key: '只输出正文', re: /只输出一条可直接交给执行 agent 的强提示词正文/, levels: ['wild'] },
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
