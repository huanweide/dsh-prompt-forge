/**
 * 用真实 API 重跑当前版本对比：与 lib/index.js 的 forgeOnce 保持一致——
 * term temperature 0.2 / wild 0.3，maxTokens 取 OUTPUT_BUDGET，reasoning_effort=none（模型的轻量思考档），
 * user 只传 frameUserPrompt(一句原话)。
 * 每个任务每档采样 3 次，全部原始输出与 usage 写入 docs/eval/latest/。
 * 密钥优先取环境变量 SILICONFLOW_API_KEY，其次本机 ~/.dsh/.credentials.yaml；不写入任何文件。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs', 'eval', 'latest');
fs.mkdirSync(OUT, { recursive: true });
const mod = await import(pathToFileURL(path.join(ROOT, 'lib', 'index.js')).href + '?t=' + Date.now());
const { SYSTEMS, outputBudgetFor, lengthAnchor, frameUserPrompt, normalizeOutput } = mod.__test__;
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
const TEMPERATURE = { term: 0.2, wild: 0.3 };
const REASONING_EFFORT = 'none';
const REPEATS = 3;
const tasks = [
  { id: 'login', raw: '帮我把这个登录页做快点' },
  { id: 'grades', raw: '帮我写个学生成绩统计脚本，别算错分，也别改坏原始表格' },
  { id: 'script', raw: '帮我把这个脚本整理一下，看着太乱了' },
  { id: 'dark', raw: '帮我给博客加个夜间模式，别改现有布局，手机也要能用' },
];
const levels = ['term', 'wild'];
const all = [];
const pending = [];
async function requestOnce(body, attempt) {
  const t0 = Date.now();
  try {
    const res = await fetch('https://api.siliconflow.cn/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify(body), signal: AbortSignal.timeout(90000) });
    const json = await res.json();
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + JSON.stringify(json).slice(0, 300));
    return { json, elapsedMs: Date.now() - t0 };
  } catch (error) {
    if (attempt < 3) {
      console.error(`retry ${attempt}: ${error.message}`);
      await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
      return requestOnce(body, attempt + 1);
    }
    throw error;
  }
}
for (const t of tasks) {
  for (const level of levels) {
    const temperature = TEMPERATURE[level];
    const maxTokens = outputBudgetFor(level, t.raw);
    for (let run = 1; run <= REPEATS; run++) {
      const { json, elapsedMs } = await requestOnce({ model: MODEL, messages: [{ role: 'system', content: `${SYSTEMS[level]}\n\n${lengthAnchor(level, t.raw)}` }, { role: 'user', content: frameUserPrompt(t.raw) }], temperature, max_tokens: maxTokens, reasoning_effort: REASONING_EFFORT, stream: false }, 1);
      const content = json.choices?.[0]?.message?.content || '';
      const text = normalizeOutput(content);
      const cjk = (text.match(/[\u3400-\u4DBF\u4E00-\u9FFF]/g) || []).length;
      const suffix = run === 1 ? '' : '-r' + run;
      const file = `${t.id}-${level}${suffix}.md`;
      const meta = {
        task: t.id, raw: t.raw, userMessage: frameUserPrompt(t.raw), profile: 'sf-flash-' + level,
        file, run, repeats: REPEATS, elapsedMs, chars: [...text].length, cjk, lines: text.split('\n').length,
        finish: json.choices?.[0]?.finish_reason, temperature, maxTokens, reasoningEffort: REASONING_EFFORT,
        usage: { promptTokens: json.usage?.prompt_tokens, completionTokens: json.usage?.completion_tokens, totalTokens: json.usage?.total_tokens, reasoning: json.usage?.completion_tokens_details?.reasoning_tokens },
        model: MODEL,
      };
      pending.push([file, text + '\n'], [`${t.id}-${level}${suffix}.meta.json`, JSON.stringify(meta, null, 2) + '\n']);
      all.push({ task: t.id, level, run, elapsedMs, chars: meta.chars, cjk, finish: meta.finish, temperature, reasoningEffort: REASONING_EFFORT, usage: meta.usage });
      console.log(JSON.stringify({ task: t.id, level, run, ms: elapsedMs, chars: meta.chars, cjk, total: meta.usage.totalTokens, finish: meta.finish }));
    }
  }
}
for (const [file, body] of pending) fs.writeFileSync(path.join(OUT, file), body, 'utf8');
fs.writeFileSync(path.join(OUT, 'run.json'), JSON.stringify({ date: '2026-12-21', model: MODEL, transport: 'SiliconFlow OpenAI-compatible direct API; same dynamic system+length anchor/user/temperature/maxTokens as plugin forgeOnce; reasoning_effort=none matches the lightest effort the plugin selects when the route advertises it', temperature: TEMPERATURE, reasoningEffort: REASONING_EFFORT, repeats: REPEATS, results: all }, null, 2) + '\n', 'utf8');
