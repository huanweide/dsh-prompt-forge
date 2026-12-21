/**
 * 让另一个模型匿名盲评最新版首轮输出：重点看原意忠实、术语精准、有效补全、精简、可执行。
 * 密钥优先环境变量 SILICONFLOW_API_KEY，其次本机 ~/.dsh/.credentials.yaml；不写进任何文件。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'docs', 'eval', 'latest');
function readKey() {
  if (process.env.SILICONFLOW_API_KEY) return process.env.SILICONFLOW_API_KEY;
  let cred = '';
  try { cred = fs.readFileSync(path.join(os.homedir(), '.dsh', '.credentials.yaml'), 'utf8'); } catch { /* fall through */ }
  let k = (new RegExp('^\\s{2}SILICONFLOW_API_KEY:\\s*(.+?)\\s*$', 'm').exec(cred) || [])[1] || '';
  if ((k.startsWith('"') && k.endsWith('"')) || (k.startsWith("'") && k.endsWith("'"))) k = k.slice(1, -1);
  if (!k) throw new Error('Set SILICONFLOW_API_KEY');
  return k;
}
const key = readKey();
const tasks = [
  { id: 'login', raw: '帮我把这个登录页做快点' },
  { id: 'grades', raw: '帮我写个学生成绩统计脚本，别算错分，也别改坏原始表格' },
  { id: 'script', raw: '帮我把这个脚本整理一下，看着太乱了' },
  { id: 'dark', raw: '帮我给博客加个夜间模式，别改现有布局，手机也要能用' },
];
const orderByTask = { login: ['wild', 'term'], grades: ['term', 'wild'], script: ['wild', 'term'], dark: ['term', 'wild'] };
const map = {};
const review = [];
let n = 0;
for (const t of tasks) {
  const outputs = [];
  for (const level of orderByTask[t.id]) {
    n += 1;
    const id = 'P' + n;
    map[id] = [t.id, level];
    const file = `${t.id}-${level}.md`;
    outputs.push({ id, text: fs.readFileSync(path.join(DIR, file), 'utf8').trim() });
  }
  review.push({ raw: t.raw, outputs });
}
const rubric = `你是严格的提示词改写评测员。下面每个原始需求配有几条匿名改写稿。只评改写稿是否更好服务原话，不猜作者、不看长度偏好。不要因为更长、标题更多、术语更密或要求更多就给高分；也不要因为简短就扣分。

五个维度，每项整数 0–4：
- intent_fidelity 原意忠实：是否只增强原需求，保留目标、对象、范围、已有限制；有没有擅自增加功能、动作、场景、数字、指标或把任务拔高。4=完全忠于原话；0=明显换题或严重加戏。
- term_precision 术语精准：专业术语、动词是否准确必要且易懂；不是堆大词、黑话或同义反复。
- useful_enrichment 有效补全：新增的约束、交付、验收是否直接服务原目标、必要且有用。注意：术语档只负责精修、增强档负责适度补全，按各自定位评；不要求术语档加清单，也不奖励增强档堆内容。
- concision 精简克制：是否无空话、套话、重复、模板化长文，篇幅与原话相称。短而清楚得高分；为显得专业而扩写扣分。
- executability 可执行验收：动作、交付、检查是否足够明确，执行者能照做；同时不过度规定原话未要求的实现细节。

只返回严格 JSON（不要 Markdown 代码块），形如 {"items":[{"id":"P1","scores":{"intent_fidelity":0,"term_precision":0,"useful_enrichment":0,"concision":0,"executability":0},"reason":"不超过70字"}]}。必须包含 ${Object.keys(map).join('、')}。`;
const content = review.map((t, i) => `需求 ${i + 1}：${t.raw}\n\n` + t.outputs.map((o) => `【${o.id}】\n${o.text}`).join('\n\n')).join('\n\n---\n\n');
const res = await fetch('https://api.siliconflow.cn/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify({ model: 'deepseek-ai/DeepSeek-V4-Pro', messages: [{ role: 'system', content: rubric }, { role: 'user', content }], temperature: 0, max_tokens: 1800, stream: false }), signal: AbortSignal.timeout(280000) });
const json = await res.json();
if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + JSON.stringify(json).slice(0, 500));
const raw = json.choices?.[0]?.message?.content || '';
const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
const parsed = JSON.parse(cleaned);
for (const item of parsed.items) { item.task = map[item.id][0]; item.level = map[item.id][1]; item.total = Object.values(item.scores).reduce((a, b) => a + b, 0); }
fs.writeFileSync(path.join(DIR, 'quality-judge.json'), JSON.stringify({ judge: 'deepseek-ai/DeepSeek-V4-Pro', temperature: 0, rubric, mapping: map, scope: '每个任务的第一轮输出，共8条；效率含全部采样', items: parsed.items, raw, usage: json.usage }, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(parsed.items.map((x) => ({ id: x.id, task: x.task, level: x.level, total: x.total, scores: x.scores, reason: x.reason })), null, 2));
