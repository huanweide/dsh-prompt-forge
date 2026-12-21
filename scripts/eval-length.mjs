import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = await import(pathToFileURL(ROOT + '/lib/index.js').href + '?t=' + Date.now());
const { SYSTEMS, frameUserPrompt, normalizeOutput, outputBudgetFor, lengthAnchor } = mod.__test__;
let key = process.env.SILICONFLOW_API_KEY || '';
if (!key) {
  let cred = '';
  try { cred = fs.readFileSync(path.join(os.homedir(), '.dsh', '.credentials.yaml'), 'utf8'); } catch { /* fall through */ }
  key = (new RegExp('^\\s{2}SILICONFLOW_API_KEY:\\s*(.+?)\\s*$', 'm').exec(cred) || [])[1] || '';
}
if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) key = key.slice(1, -1);
if (!key) throw new Error('SILICONFLOW_API_KEY not found');

const tasks = [
  { id: 'micro', raw: '帮我把这个登录页做快点' },
  { id: 'short50', raw: '给公司官网加一个深色模式，晚上看着不刺眼，按钮和卡片也要跟着变，别改现有布局，手机上不能横向滚动，也别自己弹提示。' },
  { id: 'long500', raw: `我们要给一个老的内部报销系统加批量导入功能，文件是公司财务给的 xlsx，第一行是表头，列顺序可能会变，需要的列有单号、日期、部门、报销人、费用类型、金额、备注。现在大家手动录入太慢还老填错。希望上传后先显示预览，把有问题的行列出来，比如金额不是数字、日期格式不对、单号重复，或者部门名字在系统里找不到。没问题的可以确认后一起保存，有问题的先不改数据库，让用户改完重新上传。保存时要记下是谁导入的、什么时候导入的、原始文件名，原来的单条录入还要继续能用。金额按分保存，别出现小数误差。一次最多可能有两千行，页面不能卡死，最好能看到进度。审核流程和权限先不要改。上线前给我们一份简短的验证说明，列出测过哪些情况。
另外，财务每月会导入好几次，同一个文件可能因为网络问题重复上传，不能重复入账；如果中途失败，已经导入的部分要么全部回滚，要么明确告诉用户哪些成功哪些失败，不能让人猜。导出失败行的时候保留原文件所有列，不要只导出错误信息。页面文案沿用现有系统风格，不要新增第三方库，后端是原来那套接口服务，数据库表结构尽量少改，如果必须加字段请先说明原因。我们周五要给财务试用，先做能跑通的核心流程，不要顺手改设计，也不要动其他模块。测试账号用现有的，不要写死密码。完成后告诉我怎么启动、怎么试，以及还有哪些已知限制。` },
];
const count = (s) => ({ chars: [...s].length, cjk: (s.match(/[\u3400-\u4DBF\u4E00-\u9FFF]/g) || []).length });
const ROUNDS = 3;
const rows = [];
for (let round = 1; round <= ROUNDS; round++) {
  for (const t of tasks) for (const level of ['term', 'wild']) {
    const t0 = Date.now();
    let json, res, err = '';
    try {
      res = await fetch('https://api.siliconflow.cn/v1/chat/completions', {
        method: 'POST', signal: AbortSignal.timeout(95000),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({
          model: 'deepseek-ai/DeepSeek-V4.1-Flash',
          messages: [{ role: 'system', content: `${SYSTEMS[level]}\n\n${lengthAnchor(level, t.raw)}` }, { role: 'user', content: frameUserPrompt(t.raw) }],
          temperature: level === 'term' ? 0.2 : 0.3,
          max_tokens: outputBudgetFor(level, t.raw),
          reasoning_effort: 'none',
        }),
      });
      json = await res.json();
      if (!res.ok || !json.choices) err = `HTTP ${res.status} ${JSON.stringify(json).slice(0, 240)}`;
    } catch (e) { err = e.message; }
    const text = json?.choices?.[0]?.message?.content ? normalizeOutput(json.choices[0].message.content) : '';
    const row = {
      round, task: t.id, level, orig: count(t.raw), ms: Date.now() - t0, out: count(text), ratio: +([...text].length / [...t.raw].length).toFixed(2),
      maxTokens: outputBudgetFor(level, t.raw), finish: json?.choices?.[0]?.finish_reason ?? null,
      usage: json?.usage ? { prompt: json.usage.prompt_tokens, completion: json.usage.completion_tokens, reasoning: json.usage.completion_tokens_details?.reasoning_tokens, total: json.usage.total_tokens } : null,
      err, text,
    };
    rows.push(row);
    console.log(JSON.stringify({ round, task: t.id, level, orig: row.orig.chars, origCjk: row.orig.cjk, out: row.out.chars, outCjk: row.out.cjk, ratio: row.ratio, ms: row.ms, finish: row.finish, completion: row.usage?.completion, reasoning: row.usage?.reasoning, err }));
  }
}
const OUT = path.join(ROOT, 'docs', 'eval', 'relative-v0.4.2.json');
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(rows, null, 2) + '\n', 'utf8');
console.log('--- averages');
for (const task of tasks.map((t) => t.id)) for (const level of ['term', 'wild']) {
  const rs = rows.filter((r) => r.task === task && r.level === level && !r.err && r.text);
  const avg = (k) => +(rs.reduce((a, r) => a + r[k], 0) / Math.max(1, rs.length)).toFixed(1);
  console.log(JSON.stringify({ task, level, n: rs.length, orig: count(tasks.find((t) => t.id === task).raw).chars, avgChars: +(rs.reduce((a, r) => a + r.out.chars, 0) / Math.max(1, rs.length)).toFixed(1), maxChars: Math.max(0, ...rs.map((r) => r.out.chars)), avgCjk: +(rs.reduce((a, r) => a + r.out.cjk, 0) / Math.max(1, rs.length)).toFixed(1), avgMs: avg('ms'), finishes: rs.map((r) => r.finish) }));
}
console.log('saved', OUT);
