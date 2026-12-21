/**
 * 语义契约覆盖自测：检查「忠于原话、术语少而准、增强不膨胀、快速短输出」是否真的落进系统提示词。
 * 跑：node scripts/coverage.mjs
 */
import { __test__ } from '../lib/index.js'

const { SYSTEMS, LEVELS, OUTPUT_BUDGET } = __test__
const TIERS = ['term', 'wild']

const SEEDS = [
  { key: '术语准确少而准', re: /术语|专业词汇/, levels: ['term', 'wild'] },
  { key: '不堆术语', re: /不堆砌|行话堆砌/, levels: ['term', 'wild'] },
  { key: '忠于原意不做大任务', re: /忠于原意|同一需求|原提示词是唯一事实来源/, levels: ['term', 'wild'] },
  { key: '参考土豆姐 poteto reframe', re: /土豆姐（poteto）的 reframe skill/, levels: ['term', 'wild'] },
  { key: 'reframe 只在内部', re: /内部/, levels: ['term', 'wild'] },
  { key: '保留原目标对象范围', re: /保留原目标、对象、范围|原目标、对象、范围/, levels: ['term', 'wild'] },
  { key: '不新增功能/交互', re: /不新增功能|新增功能、交互/, levels: ['term', 'wild'] },
  { key: '不编造细节', re: /不编造|不擅自加数字|不编造场景/, levels: ['term', 'wild'] },
  { key: '不按产品惯例脑补', re: /跟随系统、手动切换入口、记住偏好/, levels: ['term', 'wild'] },
  { key: '只输出提示词正文', re: /只输出.*提示词正文/, levels: ['term', 'wild'] },
  { key: '不要标题/教程/解释/围栏', re: /不要标题|不输出 Markdown 标题|代码围栏/, levels: ['term', 'wild'] },
  { key: '简单需求短预算', re: /约 40–110 汉字|约 80–220 汉字/, levels: ['term', 'wild'] },
  { key: '定位克制的精修/增强器', re: /克制的提示词精修器|克制的提示词增强器/, levels: ['term', 'wild'] },
  { key: '内部先完成术语精修', re: /先在内部完成术语档同等的精修/, levels: ['wild'] },
  { key: '最小必要增强', re: /最小必要的增强/, levels: ['wild'] },
  { key: '不是写长篇方案', re: /不是写长篇方案/, levels: ['wild'] },
  { key: '四类只补真正缺失', re: /目标与精确动作[\s\S]*关键约束[\s\S]*交付：[\s\S]*验收：/, levels: ['wild'] },
  { key: '删除无必要性自检', re: /删掉它会让原需求更难被正确完成吗/, levels: ['wild'] },
  { key: '不把做快点改成10倍', re: /不把“做快点”自行改成“提速 10 倍”/, levels: ['wild'] },
  { key: '不把别算错变绝对零错误', re: /不把“别算错”改成绝对零错误保证/, levels: ['wild'] },
  { key: '不替用户增加新动作', re: /不替用户增加新动作/, levels: ['wild'] },
  { key: '不套模板不写标题', re: /不套固定模板，不输出 Markdown 标题/, levels: ['wild'] },
  { key: '不写空话', re: /高标准、高质量、最佳实践、全面优化、极致体验、赋能、闭环/, levels: ['wild'] },
  { key: '增强不等于更长', re: /增强不等于更长/, levels: ['wild'] },
  { key: '硬上限300汉字', re: /硬上限 300 汉字/, levels: ['wild'] },
  { key: '长原话不多节', re: /不得写成多节文档/, levels: ['wild'] },
]

let hit = 0
let total = 0
console.log('语义种子 × 档位（只有两档：术语 / 增强；内部 id term / wild）\n')
for (const seed of SEEDS) {
  const cells = TIERS.map((level) => {
    const should = seed.levels.includes(level)
    const has = seed.re.test(SYSTEMS[level])
    const good = should === has
    total += 1
    if (good) hit += 1
    return (has ? '●' : '○') + (good ? ' ' : '✗')
  })
  console.log(`  ${seed.key.padEnd(24, ' ')} ${cells.join('      ')}`)
}

const lens = { term: SYSTEMS.term.length, wild: SYSTEMS.wild.length }
const ladder = lens.term < lens.wild
const twoTiersOnly = LEVELS.length === 2 && LEVELS.join(',') === 'term,wild' && SYSTEMS.forge === undefined
const shortBudgets = OUTPUT_BUDGET.term === 1200 && OUTPUT_BUDGET.wild === 2400
const forbiddenInTerm = /狂想|提速 10 倍|零错误保证|属性测试|垂直切片/.test(SYSTEMS.term)
const forbiddenInWildOutputTemplate = /## 任务与狂想目标|## 大胆解法要求|## 垂直切片|约 500–1200 汉字/.test(SYSTEMS.wild)
function maxRepeat(text) {
  const seen = new Map()
  for (const line of text.split('\n').map((l) => l.trim()).filter((l) => l.length > 12)) seen.set(line, (seen.get(line) ?? 0) + 1)
  return Math.max(0, ...seen.values())
}
const repeats = { term: maxRepeat(SYSTEMS.term), wild: maxRepeat(SYSTEMS.wild) }
const noPadding = Object.values(repeats).every((n) => n <= 1)
const good = hit === total && ladder && twoTiersOnly && shortBudgets && !forbiddenInTerm && !forbiddenInWildOutputTemplate && noPadding

console.log('\n档位与长度约束')
console.log(`  系统提示词  term ${lens.term} < wild ${lens.wild} → ${ladder ? '增强要求更多但只多一些 ✓' : '不递增 ✗'}`)
console.log(`  仅两档 ${LEVELS.join(' / ')}；旧 forge ${SYSTEMS.forge === undefined ? '已下线 ✓' : '仍在 ✗'}`)
console.log(`  输出安全阀  term ${OUTPUT_BUDGET.term} / wild ${OUTPUT_BUDGET.wild} → ${shortBudgets ? '已收紧 ✓' : '不合适 ✗'}`)
console.log(`  术语档无狂想口号 ${!forbiddenInTerm ? '✓' : '✗'}；增强档无旧长文模板 ${!forbiddenInWildOutputTemplate ? '✓' : '✗'}`)
console.log(`  句重复 term ${repeats.term} / wild ${repeats.wild} → ${noPadding ? '无堆砌 ✓' : '有堆砌 ✗'}`)
console.log(`\n种子覆盖率 ${hit}/${total} = ${Math.round((hit / total) * 100)}%`)
console.log(good ? '\nCOVERAGE OK' : '\nCOVERAGE FAILED')
if (!good) process.exitCode = 1
