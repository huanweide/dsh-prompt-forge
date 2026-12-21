import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = ROOT + '/docs/eval/latest';
fs.mkdirSync(OUT, { recursive: true });
const mod = await import(pathToFileURL(ROOT + '/lib/index.js').href + '?t=' + Date.now());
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
const MODEL = 'deepseek-ai/DeepSeek-V4.1-Flash';
const tasks = [
  { id: 'login', raw: '帮我把这个登录页做快点' },
  { id: 'grades', raw: '帮我写个学生成绩统计脚本，别算错分，也别改坏原始表格' },
];
const levels = ['term', 'wild'];
const all = [];
for (const t of tasks) {
  for (const level of levels) {
    const system = mod.__test__.SYSTEMS[level];
    const t0 = Date.now();
    const res = await fetch('https://api.siliconflow.cn/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify({ model: MODEL, messages: [{ role: 'system', content: system }, { role: 'user', content: mod.__test__.frameUserPrompt(t.raw) }], temperature: 0.75, max_tokens: mod.__test__.OUTPUT_BUDGET[level], stream: false }), signal: AbortSignal.timeout(240000) });
    const json = await res.json();
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + JSON.stringify(json).slice(0, 500));
    const content = json.choices?.[0]?.message?.content || '';
    const text = mod.__test__.normalizeOutput(content);
    const elapsedMs = Date.now() - t0;
    const cjk = (text.match(/[\u3400-\u4DBF\u4E00-\u9FFF]/g) || []).length;
    const meta = {
      task: t.id, raw: t.raw, profile: 'sf-flash-' + level, file: t.id + '-' + level + '.md', elapsedMs,
      chars: [...text].length, cjk, lines: text.split('\n').length,
      finish: json.choices?.[0]?.finish_reason,
      usage: { promptTokens: json.usage?.prompt_tokens, completionTokens: json.usage?.completion_tokens, totalTokens: json.usage?.total_tokens, reasoning: json.usage?.completion_tokens_details?.reasoning_tokens },
      rawUsage: json.usage, model: MODEL,
    };
    fs.writeFileSync(OUT + '/' + t.id + '-' + level + '.md', text + '\n', 'utf8');
    fs.writeFileSync(OUT + '/' + t.id + '-' + level + '.meta.json', JSON.stringify(meta, null, 2) + '\n', 'utf8');
    all.push({ task: t.id, level, elapsedMs, chars: meta.chars, cjk, finish: meta.finish, usage: meta.usage });
    console.log(JSON.stringify(all.at(-1)));
  }
}
fs.writeFileSync(OUT + '/run.json', JSON.stringify({ date: '2026-12-21', model: MODEL, temperature: 0.75, results: all }, null, 2) + '\n', 'utf8');
