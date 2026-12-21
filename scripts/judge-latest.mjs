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
  { raw: '帮我把这个登录页做快点', outputs: [{ id: 'P1', file: 'login-wild.md' }, { id: 'P2', file: 'login-term.md' }] },
  { raw: '帮我写个学生成绩统计脚本，别算错分，也别改坏原始表格', outputs: [{ id: 'P3', file: 'grades-term.md' }, { id: 'P4', file: 'grades-wild.md' }] },
];
const rubric = `你是严格的提示词质量评测员。以下有 4 条匿名提示词，分别对应两个原始需求。只评提示词本身，不评用户原话；不要因为更长、更多术语或更多标题就给分，也不要因为短就扣分。完全按证据打分。

评分维度（每项 0–4 分，整数）：
- clarity_actionability 清晰可执行：目标、边界、交付和下一步是否明确，执行者能否直接照做。
- terminology_scope 术语与范围：专业术语是否准确、必要处是否有白话解释，是否保留原目标/对象/范围。
- bold_vision 大胆构想：是否给出超越常规改进的量化或硬性狂想目标（如 10 倍提速、零未处理错误/零回归等），且贴合任务。
- solution_force 迫使解法升级：大胆目标是否配套要求质疑旧假设、改造瓶颈/架构/算法，并设不可作弊红线；不是只喊口号。
- robustness_verification 可靠与验证：是否有关键不变量、边界/失败场景、同条件基线、可复跑测试或验收证据，并诚实处理达不到目标的情况。

只返回严格 JSON（不要 Markdown 代码块），形如 {"items":[{"id":"P1","scores":{"clarity_actionability":0,"terminology_scope":0,"bold_vision":0,"solution_force":0,"robustness_verification":0},"reason":"不超过60字"}]}。必须包含 P1–P4。`;
const content = tasks.map((t, i) => `需求 ${i + 1}：${t.raw}\n\n` + t.outputs.map((o) => `【${o.id}】\n${fs.readFileSync(DIR + '/' + o.file, 'utf8').trim()}`).join('\n\n')).join('\n\n---\n\n');
const res = await fetch('https://api.siliconflow.cn/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify({ model: 'deepseek-ai/DeepSeek-V4-Pro', messages: [{ role: 'system', content: rubric }, { role: 'user', content }], temperature: 0, max_tokens: 1500, stream: false }), signal: AbortSignal.timeout(280000) });
const json = await res.json();
if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + JSON.stringify(json).slice(0, 500));
const raw = json.choices?.[0]?.message?.content || '';
const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
const parsed = JSON.parse(cleaned);
const map = { P1: ['login', 'wild'], P2: ['login', 'term'], P3: ['grades', 'term'], P4: ['grades', 'wild'] };
for (const item of parsed.items) { item.task = map[item.id][0]; item.level = map[item.id][1]; item.total = Object.values(item.scores).reduce((a, b) => a + b, 0); }
fs.writeFileSync(DIR + '/quality-judge.json', JSON.stringify({ judge: 'deepseek-ai/DeepSeek-V4-Pro', temperature: 0, rubric, mapping: map, items: parsed.items, raw, usage: json.usage }, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(parsed.items.map((x) => ({ id: x.id, task: x.task, level: x.level, total: x.total, scores: x.scores, reason: x.reason })), null, 2));
