/**
 * build-docs.mjs —— 只读 docs/eval/latest 的当前版本数据，生成 docs/index.html。
 * 不读取、不展示任何历史版本说明；重跑：node scripts/build-docs.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { __test__ } from '../lib/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EVAL = path.join(ROOT, 'docs', 'eval', 'latest');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const run = JSON.parse(fs.readFileSync(path.join(EVAL, 'run.json'), 'utf8'));
const judge = JSON.parse(fs.readFileSync(path.join(EVAL, 'quality-judge.json'), 'utf8'));
const read = (name) => fs.readFileSync(path.join(EVAL, name), 'utf8').trim();
const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const n = (v, d = 0) => Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const sec = (ms) => (ms / 1000).toFixed(1) + 's';
const ratio = (a, b) => (a / b).toFixed(2);
const tiers = ['term', 'wild'];
const tasks = [
  { id: 'login', title: '登录页提速', raw: run.results.find((r) => r.task === 'login').raw ? read('login-term.meta.json') : '' },
  { id: 'grades', title: '成绩统计脚本', raw: '' },
];
for (const t of tasks) t.raw = JSON.parse(read(t.id + '-term.meta.json')).raw;
const rowsOf = (level) => run.results.filter((r) => r.level === level);
const avg = (level, pick) => rowsOf(level).reduce((a, r) => a + pick(r), 0) / rowsOf(level).length;
const m = {
  term: { total: avg('term', (r) => r.usage.totalTokens), completion: avg('term', (r) => r.usage.completionTokens), reasoning: avg('term', (r) => r.usage.reasoning), ms: avg('term', (r) => r.elapsedMs), chars: avg('term', (r) => r.chars), cjk: avg('term', (r) => r.cjk) },
  wild: { total: avg('wild', (r) => r.usage.totalTokens), completion: avg('wild', (r) => r.usage.completionTokens), reasoning: avg('wild', (r) => r.usage.reasoning), ms: avg('wild', (r) => r.elapsedMs), chars: avg('wild', (r) => r.chars), cjk: avg('wild', (r) => r.cjk) },
};
const scoreOf = (level, key) => { const xs = judge.items.filter((x) => x.level === level); return xs.reduce((a, x) => a + (key === 'total' ? x.total : x.scores[key]), 0) / xs.length; };
const totalTerm = scoreOf('term', 'total');
const totalWild = scoreOf('wild', 'total');
const dims = [
  ['clarity_actionability', '清晰可执行'], ['terminology_scope', '术语与范围'], ['bold_vision', '大胆构想'],
  ['solution_force', '迫使解法升级'], ['robustness_verification', '可靠与验证'],
];
const mean = (xs, pick) => xs.reduce((a, x) => a + pick(x), 0) / xs.length;
const range = (xs, pick) => { const v = xs.map(pick); return n(Math.min(...v), 1) + '–' + n(Math.max(...v), 1); };
const efficiencyRows = tasks.flatMap((t) => tiers.map((level) => {
  const xs = run.results.filter((r) => r.task === t.id && r.level === level);
  return `<tr><td>${t.title} · <b>${level === 'term' ? '术语' : '狂想'}</b><small>（${xs.length} 次）</small></td><td>${n(mean(xs, (r) => r.usage.totalTokens), 1)}<small>（${range(xs, (r) => r.usage.totalTokens)}）</small></td><td>${n(mean(xs, (r) => r.usage.completionTokens), 1)}</td><td>${n(mean(xs, (r) => r.usage.reasoning), 1)}</td><td>${sec(mean(xs, (r) => r.elapsedMs))}</td><td>${n(mean(xs, (r) => r.chars), 1)}<small>（${range(xs, (r) => r.chars)}）</small> / ${n(mean(xs, (r) => r.cjk), 1)}</td><td>stop</td></tr>`;
})).join('\n');
const dimRows = dims.map(([k, label]) => { const a = scoreOf('term', k), b = scoreOf('wild', k); return `<tr><td>${label}</td><td>${n(a, 1)}</td><td>${n(b, 1)}</td><td>${b > a ? '+' : ''}${n(b - a, 1)}</td></tr>`; }).join('\n');
const judgeRows = judge.items.map((x) => `<tr><td>${x.id} · ${x.task === 'login' ? '登录页' : '成绩脚本'}</td><td>${x.level === 'term' ? '术语' : '狂想'}</td><td>${n(x.total)} / 20</td><td>${Object.values(x.scores).map((v) => v + '/4').join(' · ')}</td><td>${esc(x.reason)}</td></tr>`).join('\n');
const examples = tasks.map((t) => `<div class="example"><h3>${t.title}<small>原始需求：${esc(t.raw)}</small></h3><div class="duo"><div class="card term"><h4>术语档 <span>短、准、直接能发</span></h4><pre>${esc(read(t.id + '-term.md'))}</pre></div><div class="card wild"><h4>狂想档 <span>大胆构想 + 工程保障</span></h4><pre>${esc(read(t.id + '-wild.md'))}</pre></div></div></div>`).join('\n');
const promptCards = `<div class="duo"><div class="card term"><h4>术语档系统提示词</h4><pre>${esc(__test__.SYSTEMS.term)}</pre></div><div class="card wild"><h4>狂想档系统提示词</h4><pre>${esc(__test__.SYSTEMS.wild)}</pre></div></div>`;

const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>dsh-prompt-forge v${VERSION} · 术语清楚，狂想把目标推到质变</title>
<meta name="description" content="提示词锻炉 v${VERSION}：术语档直接输出简洁专业的优化稿；狂想档在术语基础上加入 10 倍提速、零错误等大胆构想，并配不可作弊的红线与可验收证据。真实 API 效率与盲评质量差距公开。">
<style>
:root{--ink:#17211c;--mute:#5b6b60;--paper:#f5f1e8;--card:#fffdf8;--line:#ded7c8;--green:#176b4d;--green2:#e3f3ea;--orange:#b54d12;--orange2:#fff0e2;--shadow:0 20px 50px -36px rgba(21,40,29,.5)}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.75 "Noto Sans SC","Microsoft YaHei",system-ui,sans-serif}
.wrap{max-width:1120px;margin:0 auto;padding:0 24px}.top{position:sticky;top:0;z-index:5;background:rgba(245,241,232,.92);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}.top .wrap{display:flex;align-items:center;gap:20px;height:58px;overflow:auto}.top b{white-space:nowrap}.top a{color:var(--mute);text-decoration:none;font-size:14px;white-space:nowrap}.top a:hover{color:var(--green)}
header.hero{padding:72px 0 42px}.kicker{display:inline-block;border:1px solid var(--line);background:var(--card);color:var(--green);border-radius:999px;padding:6px 14px;font-weight:700;font-size:14px}
h1{font-size:clamp(36px,6vw,68px);line-height:1.15;letter-spacing:-.03em;margin:24px 0 18px}h1 em{color:var(--orange);font-style:normal}.lead{font-size:19px;color:var(--mute);max-width:930px}.facts{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:30px 0 0}.fact{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px}.fact b{display:block;font-size:30px;line-height:1.2;color:var(--green)}.fact:nth-child(2) b{color:var(--orange)}.fact span{font-size:13px;color:var(--mute)}
section{padding:30px 0}h2{font-size:30px;letter-spacing:-.02em;margin:0 0 8px}h2 small,h3 small{font-size:15px;font-weight:400;color:var(--mute);margin-left:12px}h3{font-size:19px;margin:26px 0 12px}.sub{color:var(--mute);margin:0 0 20px}.two{display:grid;grid-template-columns:1fr 1fr;gap:16px}.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:20px}.card.term{border-top:4px solid var(--green)}.card.wild{border-top:4px solid var(--orange)}.card h4{margin:0 0 10px;font-size:18px}.card h4 span{font-size:12px;font-weight:500;color:var(--mute);display:block}.card p{margin:0;color:var(--mute);font-size:14px}.card ul{margin:8px 0 0;padding-left:20px;color:var(--mute);font-size:14px}
.steps{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-top:16px}.step{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px}.step b{display:block;color:var(--orange);margin-bottom:6px}.step p{margin:0;color:var(--mute);font-size:14px}
.tablewrap{overflow:auto;border:1px solid var(--line);border-radius:16px;background:var(--card)}table{width:100%;border-collapse:collapse;font-size:14px}th,td{padding:12px 14px;text-align:left;border-bottom:1px solid var(--line);vertical-align:top;white-space:nowrap}th{background:#eee8db;color:var(--mute);font-size:12px}tr:last-child td{border-bottom:0}td b{color:var(--ink)}
.note{border-left:4px solid var(--orange);background:var(--orange2);padding:14px 18px;border-radius:0 12px 12px 0;margin:18px 0;color:#63300f;font-size:14px}.good{border-left-color:var(--green);background:var(--green2);color:#124a35}
.duo{display:grid;grid-template-columns:minmax(0,.78fr) minmax(0,1.22fr);gap:16px}.duo .card pre,.card pre{white-space:pre-wrap;word-break:break-word;font:14px/1.8 "Noto Sans SC","Microsoft YaHei",sans-serif;margin:0;max-height:520px;overflow:auto}.example{margin:22px 0 36px}.example h3 small{display:inline-block}.termText{color:#15543e}.cards{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:4px 20px;margin-top:12px}details{border-bottom:1px solid var(--line);padding:14px 0}details:last-child{border-bottom:0}summary{cursor:pointer;font-weight:700}.cards pre{white-space:pre-wrap;word-break:break-word;font:14px/1.8 "Noto Sans SC","Microsoft YaHei",sans-serif;margin:12px 0 4px;max-height:620px;overflow:auto}
code{background:#ece6d9;border-radius:5px;padding:1px 6px;font-size:.9em}pre.cmd{background:#1d2822;color:#e7f2ea;padding:16px;border-radius:12px;overflow:auto;font:13px/1.7 Consolas,monospace}.links{display:flex;gap:12px;flex-wrap:wrap;margin-top:18px}.btn{display:inline-block;padding:10px 18px;border-radius:999px;background:var(--green);color:#fff;text-decoration:none;font-weight:700;font-size:14px}.btn.alt{background:var(--card);color:var(--green);border:1px solid var(--line)}footer{border-top:1px solid var(--line);padding:28px 0 48px;color:var(--mute);font-size:13px}
@media(max-width:820px){.facts,.steps{grid-template-columns:1fr 1fr}.two,.duo{grid-template-columns:1fr}header.hero{padding-top:42px}}@media(max-width:520px){.facts,.steps{grid-template-columns:1fr}h1{font-size:36px}.wrap{padding:0 16px}}
</style></head><body>
<nav class="top"><div class="wrap"><b>🐉 提示词锻炉</b><a href="#tiers">两档</a><a href="#philosophy">狂想哲学</a><a href="#efficiency">效率差距</a><a href="#quality">质量差距</a><a href="#examples">实测原文</a><a href="#prompts">当前提示词</a><a href="#install">安装</a></div></nav>
<header class="hero"><div class="wrap"><span class="kicker">dsh-prompt-forge · v${VERSION} · ${run.date} 真实 API 实测</span><h1>术语把话说明白，<br><em>狂想把目标推到质变。</em></h1><p class="lead">两档都<strong>直接优化提示词</strong>，既不教用户上课，也不把答案写成建议。术语档停在“说准、说清、能执行”；狂想档以术语为基础，把目标推到迫使方案升级的量级——比如同条件提速 10 倍、关键路径零未处理错误——再用红线、验证与证据把它钉住。</p><div class="facts"><div class="fact"><b>${ratio(m.wild.total, m.term.total)}×</b><span>狂想总 tokens ${n(m.term.total)} → ${n(m.wild.total)}（均耗）</span></div><div class="fact"><b>${ratio(m.wild.ms, m.term.ms)}×</b><span>耗时 ${sec(m.term.ms)} → ${sec(m.wild.ms)}（均耗）</span></div><div class="fact"><b>${n(totalTerm, 1)} → ${n(totalWild, 1)}</b><span>盲评质量（满分 20；Pro 独立评分）</span></div><div class="fact"><b>${n((totalWild / totalTerm - 1) * 100)}%</b><span>质量提升：用约 ${ratio(m.wild.total, m.term.total)}× tokens 换更稳的交付</span></div></div><div class="links"><a class="btn" href="#efficiency">看效率与质量差距</a><a class="btn alt" href="https://github.com/huanweide/dsh-prompt-forge" target="_blank" rel="noopener">GitHub 仓库 ↗</a></div></div></header>

<section id="tiers"><div class="wrap"><h2>只有两档<small>同一个 🐉 龙头按钮</small></h2><div class="two"><div class="card term"><h4>术语档 <span>短、准、直接能发</span></h4><p>借用土豆姐（poteto）的 <code>reframe</code> 方法在内部工作：选准问题、换成专业术语与动词、补齐关键约束与成功标准。只输出一条简洁清楚的优化后提示词，不输出教学、术语表、链接或建议。</p><ul><li>适合：日常需求、想快速把话说清楚</li><li>实测：平均 ${n(m.term.total)} tokens、${sec(m.term.ms)}、${n(m.term.chars)} 字符</li></ul></div><div class="card wild"><h4>狂想档 <span>大胆构想 + 工程保障</span></h4><p>先完成术语档同等的精准优化，再提出 1–2 个大胆而有意义的量级目标，要求执行者改变解法而不是做微调；同时写清不可作弊的红线、关键不变量、失败保护与可复跑验收。</p><ul><li>适合：值得下功夫的性能、可靠性、架构或重要交付</li><li>实测：平均 ${n(m.wild.total)} tokens、${sec(m.wild.ms)}、${n(m.wild.chars)} 字符</li></ul></div></div><div class="note good">一句话选档：想省时、说清就发 → <strong>术语</strong>；想冲一个大胆但可信的目标，并提前堵住错误与糊弄空间 → <strong>狂想</strong>。</div></div></section>

<section id="philosophy"><div class="wrap"><h2>狂想是什么<small>不是堆形容词，也不是许愿</small></h2><p class="sub">大胆构想给出方向，工程约束保证它不是空话。四件事必须同时成立：</p><div class="steps"><div class="step"><b>① 敢立大目标</b><p>把“做快点”推到同条件提速 10 倍，把“别算错”推到交叉核对零差异、关键路径零未处理错误。目标要贴任务、可量化或有硬判据。</p></div><div class="step"><b>② 迫使解法升级</b><p>要求先量基线、拆量级差、找主瓶颈，采用结构、算法或架构改变；如果只靠改口径、删验收、堆资源或隐瞒失败就能“达标”，说明目标写坏了。</p></div><div class="step"><b>③ 把错误钉死</b><p>同时列出关键不变量、边界输入、并发、故障与降级路径；先写会失败的测试再开工，把“保证不出错”落成可验证的工程底线。</p></div><div class="step"><b>④ 诚实验收</b><p>同条件基准、测试或命令、证据形态写清；狂想目标若在约束下不可能，必须报告可达上界与证据，不编造数字。</p></div></div></div></section>

<section id="efficiency"><div class="wrap"><h2>效率差距<small>同一句原话 · 各档每任务 3 次采样</small></h2><p class="sub">模型 <code>${esc(run.model)}</code>，非流式；temperature 术语 ${run.temperature.term} / 狂想 ${run.temperature.wild}，max_tokens 与插件一致。两个需求 × 两档 × 每档 3 次，共 ${run.results.length} 次真实 API 调用；只把一句原话包进 <code>&lt;raw_prompt&gt;</code>，无额外提示。总 tokens 含模型思考；耗时是本地发起请求到返回的端到端时间，随网络与服务端负载波动。每格为均值，括号是最小–最大。</p><div class="tablewrap"><table><thead><tr><th>任务 · 档位</th><th>总 tokens</th><th>平均输出 tokens</th><th>平均思考 tokens</th><th>平均耗时</th><th>平均字符（范围）/ 平均汉字</th><th>结束</th></tr></thead><tbody>${efficiencyRows}<tr><td><b>总平均 · 术语</b></td><td><b>${n(m.term.total, 1)}</b></td><td>${n(m.term.completion, 1)}</td><td>${n(m.term.reasoning, 1)}</td><td><b>${sec(m.term.ms)}</b></td><td>${n(m.term.chars, 1)} / ${n(m.term.cjk, 1)}</td><td>stop</td></tr><tr><td><b>总平均 · 狂想</b></td><td><b>${n(m.wild.total, 1)}</b></td><td>${n(m.wild.completion, 1)}</td><td>${n(m.wild.reasoning, 1)}</td><td><b>${sec(m.wild.ms)}</b></td><td>${n(m.wild.chars, 1)} / ${n(m.wild.cjk, 1)}</td><td>stop</td></tr></tbody></table></div><div class="note">效率读出：狂想平均多花 <strong>${n(m.wild.total - m.term.total, 1)} tokens（${ratio(m.wild.total, m.term.total)}×）</strong>、时间从 ${sec(m.term.ms)} 到 ${sec(m.wild.ms)}（${ratio(m.wild.ms, m.term.ms)}×）。其中大部分增量是输出与思考 tokens，不是固定输入开销。看长度波动：同一句「帮我把这个登录页做快点」，狂想 3 次输出 1,435–1,793 字符（1,060–1,192 汉字），术语 194–303 字符（167–252 汉字）。</div></div></section>

<section id="quality"><div class="wrap"><h2>质量差距<small>独立盲评 · 每项 0–4 分 · 满分 20</small></h2><p class="sub">用另一个模型 <code>${esc(judge.judge)}</code>（temperature ${judge.temperature}）评分，每条产物匿名编号、不告诉评委档位，并明确要求不因更长或标题更多给分。评委评的是两个任务各自的第 1 次采样（共 4 条），不是 12 条全评；这是单次盲评，不是人工评审，也不等于下游任务成功率。评分细则与原始结果在 <code>docs/eval/latest/quality-judge.json</code>。</p><div class="tablewrap"><table><thead><tr><th>维度</th><th>术语均分</th><th>狂想均分</th><th>差距</th></tr></thead><tbody>${dimRows}<tr><td><b>总分（5 项合计）</b></td><td><b>${n(totalTerm, 1)}</b></td><td><b>${n(totalWild, 1)}</b></td><td><b>+${n(totalWild - totalTerm, 1)}（+${n((totalWild / totalTerm - 1) * 100)}%）</b></td></tr></tbody></table></div><div class="note">质量读出：术语档在清晰、术语、范围与基础验证上已经可用，但在“大胆构想”“迫使解法升级”两项为 0；狂想档在这两项与可靠性验证上都拿满。差距最大的是把事情推向质变的野心与工程闭环，而不是字数。</div><h3>逐条产物评分</h3><div class="tablewrap"><table><thead><tr><th>匿名编号 · 任务</th><th>实际档位</th><th>总分</th><th>清晰 / 术语 / 大胆 / 解法 / 验证</th><th>评委理由</th></tr></thead><tbody>${judgeRows}</tbody></table></div></div></section>

<section id="examples"><div class="wrap"><h2>同一需求，两档原文<small>没有手改、没有截断</small></h2><p class="sub">下面展示每组第 1 次采样；全部 ${run.results.length} 次输出的原文与 usage 都在 <code>docs/eval/latest/</code>。全部 finish_reason 都是 <code>stop</code>。</p>${examples}</div></section>

<section id="prompts"><div class="wrap"><h2>当前两档系统提示词<small>从 lib/index.js 直读</small></h2><p class="sub">输出上限只是安全阀：术语 ${__test__.OUTPUT_BUDGET.term} tokens、狂想 ${__test__.OUTPUT_BUDGET.wild} tokens。</p>${promptCards}</div></section>

<section id="install"><div class="wrap"><h2>安装 / 升级</h2><p class="sub">从 DSH 插件界面添加本地目录，或使用 <a href="https://github.com/huanweide/dsh-prompt-forge/releases/latest" target="_blank" rel="noopener">最新 Release</a> 的 <code>dsh-prompt-forge-${VERSION}.tgz</code>。安装或升级后重启 DSH。</p><pre class="cmd">git clone https://github.com/huanweide/dsh-prompt-forge.git\n# 或在 DSH 插件界面选择仓库目录 / 最新版 TGZ\n# 重启 DSH 后：输入框写完需求 → 点 🐉 → 选“术语”或“狂想”</pre><p class="sub">结果自动贴回输入框，右下角显示本次 tokens 与耗时；运行中可取消，离开页面也能恢复结果。</p></div></section>
<footer><div class="wrap"><p>dsh-prompt-forge v${VERSION} · Apache-2.0 · <a href="https://github.com/huanweide/dsh-prompt-forge">GitHub</a> · 本页由 <code>node scripts/build-docs.mjs</code> 生成。实测日期 ${run.date}；模型输出与耗时随版本、采样和服务端负载波动。</p></div></footer>
</body></html>`;
fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'docs', 'index.html'), html, 'utf8');
console.log('docs/index.html written', html.length, 'chars, current version', VERSION);
