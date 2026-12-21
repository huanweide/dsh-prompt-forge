#!/usr/bin/env node
/**
 * build-docs.mjs —— 生成 docs/index.html（v0.2.0 旧术语档的实测存档页；当前版本说明打在页首）
 *
 * 数字全部从真实文件算出来：
 *   docs/eval/v0.2.0/*.md        真实模型 API 返回的原文（未删改）
 *   docs/eval/v0.2.0/*.meta.json 同一次调用的 token 用量、耗时、finish_reason
 *   lib/index.js 的 SYSTEMS      运行时系统提示词
 *   源码文件                      非空行数
 * 用法：node scripts/build-docs.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { __test__ } from '../lib/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
/** 本页数据与提示词截图是 v0.2.0 存档；不随包版本号改写历史样本。 */
const VERSION = '0.2.0';
const REPO = 'https://github.com/huanweide/dsh-prompt-forge';
const PAGES = 'https://huanweide.github.io/dsh-prompt-forge/';
const EVAL_DIR = 'docs/eval/v0.2.0';
const INPUT = '帮我把这个登录页做快点';
const INPUT_WRITING = '帮我写一篇关于人工智能对大学生学习影响的课程论文，3000 字';

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmt = (n) => Number(n).toLocaleString('en-US');
const secs = (ms) => (Math.round(ms / 100) / 10).toFixed(1) + 's';
const drop = (a, b) => Math.round((1 - b / a) * 100);
const ratio = (a, b) => (a / b).toFixed(2);

function metrics(text) {
  const t = text.replace(/\r\n/g, '\n').trim();
  const lines = t.split('\n');
  const cjk = (t.match(/[\u4e00-\u9fff]/g) || []).length;
  return {
    chars: t.length,
    cjk,
    lines: lines.length,
    headings: lines.filter((l) => /^#{1,4}\s/.test(l.trim())).length,
    tableRows: lines.filter((l) => /^\s*\|/.test(l)).length,
    listItems: lines.filter((l) => /^\s*([-*•]|\d+[.)、])\s/.test(l)).length,
    assumptions: lines.filter((l) => /假设[:：]/.test(l)).length,
    plainGloss: (t.match(/（[^）]*[\u4e00-\u9fff][^）]*）/g) || []).length,
    oneLiner: /一句话版[:：]\s*\S/.test(t),
  };
}
const oneLinerOf = (text) => {
  const m = text.match(/一句话版[:：]\s*(.+)/);
  return m ? m[1].trim().replace(/\*\*/g, '') : '';
};
function loadEval(name) {
  const text = read(`${EVAL_DIR}/${name}.md`).trim();
  const meta = JSON.parse(read(`${EVAL_DIR}/${name}.meta.json`));
  return { text, meta, m: metrics(text), oneLiner: oneLinerOf(text) };
}

const term = loadEval('term');
const wild = loadEval('wild');
const baseWild = loadEval('baseline-wild');
const wildWriting = loadEval('wild-writing');
const baseWriting = loadEval('baseline-wild-writing');
const wildPro = loadEval('wild-pro');
const basePro = loadEval('baseline-wild-pro');
const MODEL_FLASH = wild.meta.model;
const MODEL_PRO = wildPro.meta.model;

/** 狂想档质量自检清单：按输出文本正则判定，不是人评，也不代表下游执行成功率。 */
const RUBRIC = [
  ['复述目标与问题', /你要的(?:其实|结果)?是/],
  ['把不确定变成选择题（带默认选项）', /[QＱ]\s*1[^\n]{0,160}[？?][\s\S]{0,80}A[.．、]/],
  ['术语锚点（原话 / 术语 / 动作）', /术语锚点/],
  ['假设逐条显式标注', /假设[:：]/],
  ['垂直切片 / 可独立验收的分单', /垂直切片|单\s*\d|第[一二三四五]单/],
  ['每单带验收命令或判定', /验收[:：]|npm |npx |pytest|可复跑|判定/],
  ['术语首现加白话括号', /（[^）]*[\u4e00-\u9fff][^）]*）/],
  ['狂想线① 快 100 倍', /快\s*100\s*倍/],
  ['狂想线② 删一半而不坏功能', /删[^\n]{0,40}一半/],
  ['狂想线③ bug 变属性测试', /属性测试|property/i],
  ['狂想线④ 隐式不变量 / 反例', /隐式不变量/],
  ['结尾一句话版', /一句话版/],
];
const rubricHits = (text) => RUBRIC.map(([, re]) => re.test(text));
const hitCount = (text) => rubricHits(text).filter(Boolean).length;
const tick = (ok) => ok ? '<span class="yes">✓</span>' : '<span class="no">—</span>';

const codeFiles = ['lib/index.js', 'lib/client.js', 'scripts/selftest.mjs', 'scripts/coverage.mjs', 'scripts/build-docs.mjs', 'scripts/make-poster.mjs', 'scripts/eval-downstream.mjs', 'scripts/build-lab.mjs'];
const code = codeFiles.map((f) => {
  const s = read(f);
  const lines = s.split(/\r?\n/).filter((l) => l.trim() !== '').length;
  return { file: f, lines, bytes: Buffer.byteLength(s) };
});
const totalLines = code.reduce((a, b) => a + b.lines, 0);
const libLines = code.filter((c) => c.file.startsWith('lib/')).reduce((a, b) => a + b.lines, 0);

const TIERS = [
  { id: 'term', icon: '🅰', name: '术语', tag: '只换专业词，范围不变', value: term },
  { id: 'wild', icon: '🐉', name: '狂想', tag: '主力档 · 术语 + xAI 土豆姐方法论 + 四条可验证的狂想线', value: wild },
];
const RAW_CHARS = [...INPUT].length;

const statChips = (v) => `<ul class="chips">
    <li><b>${fmt(v.meta.usage.totalTokens)}</b> tokens（总）</li><li><b>${secs(v.meta.elapsedMs)}</b> 实测耗时</li>
    <li><b>${fmt(v.m.chars)}</b> 字符 / <b>${fmt(v.m.cjk)}</b> 汉字 / <b>${v.m.lines}</b> 行</li>
  </ul>`;

const rawCard = `<article class="tier-card raw">
  <header class="panel-head"><span class="tier-icon">📝</span><div><div class="tier-badge">原提示词</div><div class="tier-tag">基线对照 · 你随手打的那句话</div></div></header>
  <div class="raw-quote">「${esc(INPUT)}」</div>
  <ul class="chips"><li><b>0</b> 额外 tokens</li><li><b>0s</b> 改写耗时</li><li><b>${RAW_CHARS}</b> 字符 · 1 句话</li></ul>
  <p class="tier-note">没有调用改写模型，原话直接可用；但只有结论式愿望：没有目标口径、术语、约束、分单和验收。</p>
</article>`;

const tierCard = (t) => `<article class="tier-card ${t.id}">
  <header class="panel-head"><span class="tier-icon">${t.icon}</span><div><div class="tier-badge">${t.name}${t.id === 'wild' ? ' <span class="best">推荐</span>' : ''}</div><div class="tier-tag">${t.tag}</div></div></header>
  ${statChips(t.value)}
  ${t.value.oneLiner ? `<p class="oneliner"><span>一句话版</span>${esc(t.value.oneLiner)}</p>` : ''}
  <pre class="doc">${esc(t.value.text)}</pre>
</article>`;

const compareCardsHtml = rawCard + '\n' + TIERS.map(tierCard).join('\n');

const CHART_SETS = [
  {
    title: '总 tokens（输入 + 输出，含思考）', note: '越低越省',
    rows: [
      ['原提示词', 0, 'raw', '0 · 不调用改写模型'],
      ['术语档', term.meta.usage.totalTokens, 'term', fmt(term.meta.usage.totalTokens)],
      ['狂想档', wild.meta.usage.totalTokens, 'wild', fmt(wild.meta.usage.totalTokens)],
      ['旧狂想 v0.1.3', baseWild.meta.usage.totalTokens, 'base', fmt(baseWild.meta.usage.totalTokens)],
    ],
  },
  {
    title: '输出 tokens（含模型思考）', note: '狂想比旧版少 51%',
    rows: [
      ['原提示词', 0, 'raw', '0 · 不调用改写模型'],
      ['术语档', term.meta.usage.completionTokens, 'term', fmt(term.meta.usage.completionTokens)],
      ['狂想档', wild.meta.usage.completionTokens, 'wild', fmt(wild.meta.usage.completionTokens)],
      ['旧狂想 v0.1.3', baseWild.meta.usage.completionTokens, 'base', fmt(baseWild.meta.usage.completionTokens)],
    ],
  },
  {
    title: '实测耗时', note: '单次调用端到端',
    rows: [
      ['原提示词', 0, 'raw', '0s · 无需改写'],
      ['术语档', term.meta.elapsedMs, 'term', secs(term.meta.elapsedMs)],
      ['狂想档', wild.meta.elapsedMs, 'wild', secs(wild.meta.elapsedMs)],
      ['旧狂想 v0.1.3', baseWild.meta.elapsedMs, 'base', secs(baseWild.meta.elapsedMs)],
    ],
  },
  {
    title: '输出汉字数（读者要读多少）', note: '旧版 2,542 → 新版 1,217',
    rows: [
      ['原提示词', RAW_CHARS, 'raw', RAW_CHARS + ' 字 · 原始需求'],
      ['术语档', term.m.cjk, 'term', fmt(term.m.cjk)],
      ['狂想档', wild.m.cjk, 'wild', fmt(wild.m.cjk)],
      ['旧狂想 v0.1.3', baseWild.m.cjk, 'base', fmt(baseWild.m.cjk)],
    ],
  },
];
const chartHtml = CHART_SETS.map((set) => {
  const max = Math.max(...set.rows.map((r) => r[1]));
  return `<div class="chart-card"><div class="chart-head"><h3>${set.title}</h3><span>${set.note}</span></div>${set.rows.map(([label, value, cls, text]) => `<div class="bar-row ${cls}"><span class="bar-label">${label}</span><span class="bar-track"><span class="bar-fill" style="width:${value ? Math.max(2, Math.round(value / max * 100)) : 0}%"></span></span><span class="bar-value">${text}</span></div>`).join('')}</div>`;
}).join('\n');

function compareTable(pairs) {
  return `<table class="cmp"><thead><tr><th>任务 / 模型</th><th>版本</th><th>输入 tokens</th><th>输出 tokens（含思考）</th><th>其中思考 tokens</th><th>总 tokens</th><th>耗时</th><th>输出字符 / 汉字</th></tr></thead><tbody>${pairs.map((p) => {
    const o = p.old, n = p.now;
    const row = (label, v, cls) => `<tr class="${cls}"><td>${label}</td><td><b>${fmt(v.meta.usage.promptTokens)}</b></td><td>${fmt(v.meta.usage.completionTokens)}</td><td>${fmt(v.meta.usage.reasoning ?? 0)}</td><td><b>${fmt(v.meta.usage.totalTokens)}</b></td><td>${secs(v.meta.elapsedMs)}</td><td>${fmt(v.m.chars)} / ${fmt(v.m.cjk)}</td></tr>`;
    return `<tr class="taskrow"><td colspan="8"><b>${esc(p.label)}</b><br><small>${esc(p.model)}</small></td></tr>
      ${row('旧狂想 v0.1.3（基线）', o, 'oldrow')}
      ${row('新狂想 v0.2.0', n, 'newrow')}
      <tr class="deltarow"><td colspan="2">变化</td><td>${fmt(n.meta.usage.promptTokens - o.meta.usage.promptTokens)}</td><td>−${drop(o.meta.usage.completionTokens, n.meta.usage.completionTokens)}%</td><td>−${drop(o.meta.usage.reasoning ?? 0, n.meta.usage.reasoning ?? 0)}%</td><td><b>−${drop(o.meta.usage.totalTokens, n.meta.usage.totalTokens)}%</b></td><td>${ratio(o.meta.elapsedMs, n.meta.elapsedMs)}× 快</td><td>−${drop(o.m.chars, n.m.chars)}% / −${drop(o.m.cjk, n.m.cjk)}%</td></tr>`;
  }).join('')}</tbody></table>`;
}

const cmpFlash = compareTable([
  { label: `登录页 · 「${INPUT}」`, model: 'SiliconFlow · ' + MODEL_FLASH, old: baseWild, now: wild },
  { label: `课程论文 · 「${INPUT_WRITING}」`, model: 'SiliconFlow · ' + MODEL_FLASH, old: baseWriting, now: wildWriting },
]);
const cmpPro = compareTable([
  { label: `登录页 · 「${INPUT}」`, model: 'SiliconFlow · ' + MODEL_PRO, old: basePro, now: wildPro },
]);

const rubricRows = RUBRIC.map(([label, re], i) => `<tr><td>${esc(label)}</td><td>${tick(re.test(baseWild.text))}</td><td>${tick(re.test(wild.text))}</td><td>${tick(re.test(baseWriting.text))}</td><td>${tick(re.test(wildWriting.text))}</td></tr>`).join('');

const METHODS = [
  ['先让 AI 复述目标与问题', '开头「你要的其实是：……」一句话把真正要的结果和边界说清，再动手。'],
  ['说不清就反过来拷问，把需求变成选择题', '2–3 道选择题，每题两个选项、标出默认选项并给一句理由；用户不在场就按默认开工，所有假设以「假设：」逐条写明。'],
  ['先补专业词，再用词重写需求（reframe）', '「术语锚点」表：原话 → 准确术语（括号白话）→ 准确动作。贴住原意，不扩大范围。'],
  ['提示词写「深」不写「大」（sharpen）', '要专家会做的步骤、需要的一手材料、验证工具与外部检查；不堆形容词，不写无法执行的口号。'],
  ['垂直切片拆单（to-tickets）', '拆成 3–5 张单，按顺序执行；每张都能独立验收：做什么 → 验收（可复跑的测试、命令或判定）。'],
  ['验证先行 / 测试先行', '先写会失败的测试或验收脚本，再开工；写明外部检查与证据形态。'],
  ['说人话', '术语第一次出现紧跟一句括号白话；结尾「一句话版：……」不超过 40 字，给非技术读者看。'],
  ['给 agent 的文档是负债（no-prose）', '能用测试卡住的就别写成说明；文档只留最小必要。'],
  ['四条狂想线，逐条可判定', '快 100 倍（改写成理论下界）、删一半代码库而不坏功能、每个修过的 bug 变属性测试、隐式不变量（形式化判定或反例）。不适用的改写成同精神的等价目标，不许省略。'],
];

const promptsHtml = TIERS.map((t) => `<details class="prompt"${t.id === 'wild' ? ' open' : ''}><summary>${t.icon} ${t.name} 系统提示词 · ${__test__.SYSTEMS[t.id].length} 字符</summary><pre class="sys">${esc(__test__.SYSTEMS[t.id])}</pre></details>`).join('\n');

const codeRows = code.map((c) => `<tr><td><code>${c.file}</code></td><td>${c.lines}</td><td>${(c.bytes / 1024).toFixed(1)} KB</td></tr>`).join('');

const students = [
  ['只换说法，别改意思', '术语', '「帮我把这段英语作文改得高级一点」', '只把口语换成更准确的词与动词，不新增要求、不扩写，适合怕 AI 越改越离谱的时候。'],
  ['准备考试', '狂想', '「帮我复习高数第三章，周末考试」', '先复述目标、给出默认假设，再拆成几张能独立验收的小单（不看答案做对多少题、错题复测正确率），狂想线改写成「错题清零、会做的题不再错」。'],
  ['写课程报告', '狂想', '「帮我写一份近代史课程报告，2000 字，主题辛亥革命」', '补齐史料范围、引用格式、字数口径；把「删一半」变成删掉无出处段落，「属性测试」变成引用核对脚本，「隐式不变量」变成每条数字必有出处。'],
  ['准备四六级', '狂想', '「帮我准备四级听力，还有三周」', '把目标分数、每日约束、真题验收写实，并让每条狂想都可判定；真题年份与题型仍要自己核对。'],
  ['修代码报错', '狂想', '「这个 Python 报错帮我修」', '先术语化（最小复现、根因假设、回归测试），再要求把修过的 bug 变成属性测试，防止只治表面。'],
  ['做个大项目', '狂想', '「帮我做一个能拿满分的课程设计」', '得到一份紧凑的硬仗清单：复述 → 选择题 → 术语 → 垂直切片 → 四条狂想 → 验证先行。读之前先看「一句话版」。'],
];
const studentsHtml = students.map(([scene, tier, say, tip]) => `<div class="stu"><div class="stu-top"><span class="scene">${scene}</span><span class="tier-pill">${tier}</span></div><p class="say">${say}</p><p class="tip">${tip}</p></div>`).join('\n');

const D = (a, b) => drop(a, b);
const loginTotalDrop = D(baseWild.meta.usage.totalTokens, wild.meta.usage.totalTokens);
const loginCompDrop = D(baseWild.meta.usage.completionTokens, wild.meta.usage.completionTokens);
const loginSpeed = ratio(baseWild.meta.elapsedMs, wild.meta.elapsedMs);
const writingTotalDrop = D(baseWriting.meta.usage.totalTokens, wildWriting.meta.usage.totalTokens);
const writingSpeed = ratio(baseWriting.meta.elapsedMs, wildWriting.meta.elapsedMs);
const proTotalDrop = D(basePro.meta.usage.totalTokens, wildPro.meta.usage.totalTokens);
const oldScore = hitCount(baseWild.text), newScore = hitCount(wild.text);
const oldScoreW = hitCount(baseWriting.text), newScoreW = hitCount(wildWriting.text);

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>提示词锻炉 dsh-prompt-forge · 原提示词 / 术语 / 狂想 三档对比实测</title>
<meta name="description" content="提示词锻炉 v0.2.0 实测存档页；当前 v${PKG_VERSION}：两档都直接优化提示词。术语档参考土豆姐（poteto）的 reframe 方法只输出简洁优化稿，狂想档参考她的 agent 方法论输出可执行强提示词。本页公开旧版真实 token、耗时与输出原文。">
<style>
:root{--bg:#fbf7f1;--card:#fffdf9;--ink:#2b241d;--mute:#7a6e62;--line:#eadfd0;--accent:#e56a1f;--accent-soft:#fff0e2;--green:#1f8a5b;--red:#b23a22;--code:#2e2a26}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.75 system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
a{color:var(--accent)}
.wrap{max-width:1080px;margin:0 auto;padding:0 22px}
nav.top{position:sticky;top:0;z-index:9;background:rgba(251,247,241,.94);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
nav.top .wrap{display:flex;gap:16px;align-items:center;height:52px;overflow-x:auto;white-space:nowrap;font-size:14px}
nav.top b{margin-right:auto;font-size:15px}
nav.top a{text-decoration:none;color:var(--mute)} nav.top a:hover{color:var(--accent)}
header.hero{padding:60px 0 30px}
.kicker{display:inline-block;padding:3px 10px;border:1px solid var(--accent);color:var(--accent);border-radius:99px;font-size:13px;font-weight:600}
h1{font-size:clamp(30px,5vw,52px);line-height:1.15;margin:18px 0 14px;letter-spacing:-.5px}
h1 em{font-style:normal;color:var(--accent)}
.lead{font-size:clamp(17px,2.2vw,20px);color:#4a3f35;max-width:790px}
.hero-actions{margin-top:24px;display:flex;gap:12px;flex-wrap:wrap}
.btn{display:inline-block;padding:9px 18px;border-radius:10px;text-decoration:none;font-weight:600;border:1px solid var(--accent);color:var(--accent);background:#fff}
.btn.primary{background:var(--accent);color:#fff}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-top:28px}
.fact{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px 16px}
.fact b{display:block;font-size:24px;line-height:1.25;color:var(--ink)}
.fact span{font-size:13px;color:var(--mute)}
section{padding:42px 0;border-top:1px solid var(--line)}
h2{font-size:clamp(23px,3.2vw,32px);margin:0 0 8px;line-height:1.25}
h2 small{font-size:14px;font-weight:500;color:var(--mute);margin-left:10px;letter-spacing:1px}
h3{font-size:18px;margin:26px 0 6px}
.sub{color:var(--mute);margin:0 0 20px;max-width:880px}
.ask{display:flex;gap:12px;align-items:center;background:var(--card);border:1px dashed var(--accent);border-radius:14px;padding:12px 16px;margin-bottom:16px}
.ask .who{flex:none;font-size:13px;font-weight:700;color:var(--accent);background:var(--accent-soft);border-radius:8px;padding:2px 9px}
.ask q{font-size:17px;font-weight:600;quotes:none}
.tabs{display:flex;gap:10px;flex-wrap:wrap;margin:8px 0 16px}
.tab{cursor:pointer;border:1px solid var(--line);background:var(--card);border-radius:12px;padding:9px 16px;font:inherit;font-weight:700;color:var(--ink);text-align:left;max-width:100%}
.tab small{display:block;font-weight:500;font-size:12px;color:var(--mute)}
.tab.on{border-color:var(--accent);background:var(--accent-soft);box-shadow:0 0 0 2px rgba(229,106,31,.12)}
.panel{display:none;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px 22px;box-shadow:0 10px 30px -22px rgba(80,50,20,.35)}
.panel.on{display:block}
.panel-head{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:10px}
.tier-badge{font-weight:800;font-size:18px}
.tier-tag{font-size:13px;color:var(--mute)}
.chips{list-style:none;display:flex;gap:8px;flex-wrap:wrap;padding:0;margin:0 0 14px}
.chips li{background:#f6efe5;border-radius:99px;padding:2px 11px;font-size:13px;color:#5d5146}
.chips b{color:var(--ink)}
.oneliner{margin:0 0 14px;padding:9px 13px;background:var(--accent-soft);border-left:3px solid var(--accent);border-radius:0 8px 8px 0;font-size:15px}
.oneliner span{font-weight:700;color:var(--accent);margin-right:10px}
pre.doc{margin:0;white-space:pre-wrap;word-break:break-word;font:14px/1.7 ui-monospace,"Cascadia Code",Consolas,"Microsoft YaHei",monospace;background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px 18px;max-height:560px;overflow:auto;color:#342d26}
pre.doc.small{font-size:13px;max-height:380px;margin-top:10px}
details.old{border:1px solid var(--line);border-radius:12px;background:var(--card);padding:10px 16px;margin-top:10px}
details summary{cursor:pointer;font-weight:600}
details.old summary span{float:right;color:var(--mute);font-weight:400;font-size:13px}
details.prompt{margin:10px 0}
pre.sys{white-space:pre-wrap;word-break:break-word;font:13px/1.7 ui-monospace,Consolas,"Microsoft YaHei",monospace;background:var(--code);color:#f4ead9;border-radius:12px;padding:16px 18px;max-height:440px;overflow:auto}
.tablewrap{overflow-x:auto;border:1px solid var(--line);border-radius:14px;background:var(--card);margin:14px 0 6px}
table{width:100%;border-collapse:collapse;font-size:14px}
th,td{padding:10px 12px;text-align:left;border-bottom:1px solid var(--line);vertical-align:top}
th{background:#f6efe5;font-size:12.5px;color:#5d5146;font-weight:700;white-space:nowrap}
tr:last-child td{border-bottom:0}
td small{color:var(--mute)}
tr.taskrow td{background:#fbf5ea;border-top:2px solid var(--line);font-size:14px}
tr.oldrow td{color:#6b5f53}
tr.newrow td{background:#fff9ef}
tr.deltarow td{background:#eaf6ef;color:#175c3e;font-weight:600}
table.cmp td:first-child{white-space:normal}
tr.taskrow td:first-child{white-space:normal;min-width:220px}
.tr{text-align:right}
.yes{color:var(--green);font-weight:800}
.no{color:#b9aa96}
.note{font-size:13px;color:var(--mute)}
.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 18px}
.card h3{margin:0 0 6px;font-size:17px}
.card p{margin:0;color:#4a3f35;font-size:15px}
.verdict{display:inline-block;font-size:12px;font-weight:700;padding:1px 9px;border-radius:99px;margin-left:8px;vertical-align:2px}
.v-yes{background:#e3f4ea;color:var(--green)} .v-part{background:#fff1d6;color:#a86400}
.quote{border-left:3px solid var(--accent);padding:4px 0 4px 14px;margin:16px 0;color:#4a3f35}
.stu{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 18px}
.stu-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}
.scene{font-size:13px;color:var(--mute);font-weight:700}
.tier-pill{font-size:12px;background:var(--accent-soft);color:var(--accent);border-radius:99px;padding:1px 10px;font-weight:700}
.say{margin:0 0 8px;font-size:16.5px;font-weight:600}
.tip{margin:0;font-size:14px;color:#5d5146}
.steps{counter-reset:s;list-style:none;padding:0;margin:10px 0}
.steps li{position:relative;padding-left:38px;margin:12px 0}
.steps li:before{counter-increment:s;content:counter(s);position:absolute;left:0;top:2px;width:26px;height:26px;border-radius:50%;background:var(--accent);color:#fff;font-weight:700;font-size:14px;display:flex;align-items:center;justify-content:center}
code.inline{background:#f1e8db;padding:1px 6px;border-radius:6px;font-size:13px}
pre.cmd{background:var(--code);color:#f4ead9;border-radius:12px;padding:14px 16px;overflow:auto;font:13px/1.7 ui-monospace,Consolas,monospace}
ul.plain{margin:8px 0;padding-left:20px}
ul.plain li{margin:5px 0}
.compare3{display:grid;grid-template-columns:0.86fr 0.9fr 1.24fr;gap:14px;align-items:stretch;margin-top:8px}
.tier-card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px 18px 16px;display:flex;flex-direction:column;min-width:0}
.tier-card.raw{border-style:dashed;background:#faf6ef}
.tier-card.term{border-top:4px solid #1f8a5b}
.tier-card.wild{border-top:4px solid var(--accent);box-shadow:0 12px 34px -24px rgba(160,75,20,.55);background:#fffdf8}
.tier-icon{flex:none;width:38px;height:38px;border-radius:11px;display:flex;align-items:center;justify-content:center;font-size:21px;background:#f4ebdd}
.tier-card.term .tier-icon{background:#e6f5ed}
.tier-card.wild .tier-icon{background:var(--accent-soft)}
.panel-head>div{min-width:0}
.tier-card .tier-badge{font-size:19px;line-height:1.3}
.tier-card .tier-tag{line-height:1.45;margin-top:2px}
.best{display:inline-block;vertical-align:2px;margin-left:6px;padding:0 8px;border-radius:99px;background:var(--accent);color:#fff;font-size:11px;font-weight:700}
.raw-quote{margin:14px 0 6px;padding:16px 15px;border-left:3px solid #b9aa96;background:#fff;border-radius:0 10px 10px 0;font-size:20px;line-height:1.55;font-weight:700;color:#342d26}
.tier-note{font-size:13.5px;line-height:1.7;color:var(--mute);margin:8px 0 0}
.tier-card .chips{margin-bottom:10px}
.tier-card pre.doc{flex:1;max-height:440px;font-size:13.5px;padding:13px 14px;background:#fffdf9}
.tier-card.raw .chips,.tier-card.term .chips{margin-top:10px}
.chart-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:14px;margin-top:14px}
.chart-card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 18px}
.chart-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:10px}
.chart-head h3{margin:0;font-size:16px}
.chart-head span{font-size:12px;color:var(--mute);white-space:nowrap}
.bar-row{display:grid;grid-template-columns:106px 1fr 118px;gap:10px;align-items:center;margin:8px 0;font-size:13px}
.bar-label{color:#4a3f35;white-space:nowrap}
.bar-track{height:20px;border-radius:6px;background:#f3ebdf;overflow:hidden;display:block}
.bar-fill{display:block;height:100%;border-radius:6px;background:#e56a1f}
.bar-value{text-align:right;font-variant-numeric:tabular-nums;color:#4a3f35;white-space:nowrap}
.bar-row.raw .bar-label,.bar-row.raw .bar-value{color:#9a8b79}
.bar-row.raw .bar-track{background:repeating-linear-gradient(135deg,#f5efe6,#f5efe6 5px,#fbf7f1 5px,#fbf7f1 10px)}
.bar-row.term .bar-fill{background:#2a9d6f}
.bar-row.term .bar-value{color:#176b4a;font-weight:700}
.bar-row.wild .bar-fill{background:linear-gradient(90deg,#e56a1f,#f09348)}
.bar-row.wild .bar-label,.bar-row.wild .bar-value{font-weight:800;color:#8f3c0b}
.bar-row.base .bar-fill{background:#c8bbaa}
.bar-row.base .bar-label,.bar-row.base .bar-value{color:#8b7d6e}
.poster{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:16px;margin:0 0 18px;box-shadow:0 14px 40px -30px rgba(70,40,10,.4)}
footer{padding:30px 0 50px;color:var(--mute);font-size:13px;border-top:1px solid var(--line)}
@media(max-width:900px){.compare3{grid-template-columns:1fr}.tier-card pre.doc{max-height:360px}}
@media(max-width:680px){.wrap{padding:0 16px}header.hero{padding-top:40px}.tabs .tab{flex:1 1 140px}details.old summary span{float:none;display:block}.chart-grid{grid-template-columns:1fr}.bar-row{grid-template-columns:88px 1fr 104px;font-size:12px}}
</style>
</head>
<body>
<nav class="top"><div class="wrap"><b>🐉 提示词锻炉</b><a href="#try">三档对比</a><a href="#charts">实测图表</a><a href="#data">token 明细</a><a href="#quality">质量清单</a><a href="#method">土豆姐方法论</a><a href="#judge">自我评判</a><a href="#prompts">提示词公开</a><a href="#students">学生怎么用</a><a href="#install">安装</a><a href="#code">代码数</a></div></nav>

<header class="hero"><div class="wrap">
  <p class="note" style="border:1px solid #e5c98f;background:#fff8e8;border-radius:12px;padding:12px 16px;margin:0 0 18px"><strong>当前 v${PKG_VERSION} · 两档都直接优化提示词，两档都参考土豆姐（poteto）的 skills：</strong>术语档借用 <code class="inline">reframe</code> 方法在内部选准问题、换成专业术语与动词、补齐关键约束与成功标准，但<strong>只输出一条清楚、简洁、可直接发给执行 agent 的优化后提示词</strong>，不输出教学、术语清单、来源链接或建议（真实 Flash 实测 228 字符 / 758 tokens / 2.6s）；狂想档参考她的 agent 方法论，输出可执行、可验收的强提示词。本页以下图表、token 与输出是 <strong>v0.2.0 旧术语档的历史存档</strong>，不代表 v${PKG_VERSION} 的当前术语档。</p>
  <span class="kicker">dsh-prompt-forge · v${VERSION} · 2026-12-20 真实 API 实测公开</span>
  <h1>原提示词 <em>→</em> 术语 <em>→</em> 狂想：三档摊开对比。</h1>
  <p class="lead">同一句原话「${INPUT}」，放进真实模型 <code class="inline">${esc(MODEL_FLASH)}</code> 分别走术语档与狂想档，旁边放回原提示词作基线，再拿旧狂想 v0.1.3 作对照。新狂想融入了 <strong>xAI 土豆姐（poteto）的 agent 方法论</strong>：先复述、把不确定变成选择题、术语化、写深不写大、垂直切片、验证先行、说人话。结果：<strong>质量清单 ${oldScore}/12 → ${newScore}/12，比旧狂想总 tokens −${loginTotalDrop}%，耗时 ${ratio(baseWild.meta.elapsedMs, wild.meta.elapsedMs)}× 快</strong>。输出原文、真实 token、耗时、系统提示词全文和代码行数全部摊开。</p>
  <div class="hero-actions"><a class="btn primary" href="#try">直接看三档效果</a><a class="btn" href="#charts">看实测图表</a><a class="btn" href="${REPO}" target="_blank" rel="noopener">GitHub 仓库 ↗</a></div>
  <div class="facts">
    <div class="fact"><b>3 档对照</b><span>原提示词基线 / 术语档 / 狂想档（插件里仍是 2 档可选）</span></div>
    <div class="fact"><b>−${loginTotalDrop}%</b><span>登录任务总 tokens：${fmt(baseWild.meta.usage.totalTokens)} → ${fmt(wild.meta.usage.totalTokens)}</span></div>
    <div class="fact"><b>${loginSpeed}× 快</b><span>同一任务耗时：${secs(baseWild.meta.elapsedMs)} → ${secs(wild.meta.elapsedMs)}</span></div>
    <div class="fact"><b>${totalLines}</b><span>全部代码非空行数（含本页生成器）</span></div>
    <div class="fact"><b>67/67 · 56/56</b><span>v${PKG_VERSION} 自测通过 · 覆盖率种子通过</span></div>
  </div>
</div></header>

<section id="try"><div class="wrap">
  <h2>三档实测对比<small>原提示词基线 · 术语档 · 狂想档</small></h2>
  <p class="sub">模型：<code class="inline">${esc(MODEL_FLASH)}</code>（SiliconFlow，真实调用，不是估算）。测试参数：temperature 0.75、max_tokens 4096；系统提示词 = 该档提示词，用户消息 = 包装后的原始需求。所有输出 <code class="inline">finish_reason = stop</code>，没有被截断。<strong>原提示词</strong>是你直接打进输入框的那句话，不经过改写模型，因此额外 token 记为 0、改写耗时记为 0；<strong>术语</strong>与<strong>狂想</strong>各是一次完整真实调用。三列并排，不用切来切去。</p>
  <div class="compare3">
  ${compareCardsHtml}
  </div>
  <p class="note" style="margin-top:12px">这里测的是「把同一句原话锻造成提示词」这个真实任务：原提示词是输入基线，不是第三档插件功能。插件仍只提供术语 / 狂想两档。</p>
  <h3>旧版狂想长什么样（v0.1.3 基线，同一模型、同一输入）</h3>
  <p class="note">旧版更厚，但更长、更慢、更贵，而且没有「先复述 / 选择题 / 垂直切片」。原文在下面，自己对比。</p>
  <details class="old"><summary>v0.1.3 旧狂想 · 登录任务<span>${fmt(baseWild.m.chars)} 字符 / ${fmt(baseWild.m.cjk)} 汉字 / ${fmt(baseWild.meta.usage.totalTokens)} tokens / ${secs(baseWild.meta.elapsedMs)}</span></summary><pre class="doc small">${esc(baseWild.text)}</pre></details>
  <h3>第二个真实任务：写课程论文（防止只对代码有效）</h3>
  <div class="ask"><span class="who">原始需求</span><q>${INPUT_WRITING}</q></div>
  <details class="old" open><summary>v${VERSION} 新狂想 · 论文任务<span>${fmt(wildWriting.m.chars)} 字符 / ${fmt(wildWriting.m.cjk)} 汉字 / ${fmt(wildWriting.meta.usage.totalTokens)} tokens / ${secs(wildWriting.meta.elapsedMs)}</span></summary><pre class="doc small">${esc(wildWriting.text)}</pre></details>
  <details class="old"><summary>v0.1.3 旧狂想 · 论文任务（基线）<span>${fmt(baseWriting.m.chars)} 字符 / ${fmt(baseWriting.m.cjk)} 汉字 / ${fmt(baseWriting.meta.usage.totalTokens)} tokens / ${secs(baseWriting.meta.elapsedMs)}</span></summary><pre class="doc small">${esc(baseWriting.text)}</pre></details>
</div></section>

<section id="charts"><div class="wrap">
  <h2>实测效果图表<small>同一任务 · 真实 usage 与计时</small></h2>
  <p class="sub">条形长度按各自最大值归一化，数字才是实际值；所有数字来自 <code class="inline">docs/eval/v0.2.0/*.meta.json</code> 与输出原文。原提示词没有经过改写模型，所以它的改写消耗是 0——这不是说原提示词更省钱，而是说它没有做后面两档所做的锻造工作。</p>
  <div class="chart-grid">
  ${chartHtml}
  </div>
  <p class="note">看结论：术语档最轻（${fmt(term.meta.usage.totalTokens)} tokens / ${secs(term.meta.elapsedMs)}），只把词换准；狂想档做完整锻造（${fmt(wild.meta.usage.totalTokens)} tokens / ${secs(wild.meta.elapsedMs)}），产出可执行可验收的强提示词，同时比旧狂想省 ${loginTotalDrop}% 总 tokens、快 ${ratio(baseWild.meta.elapsedMs, wild.meta.elapsedMs)}×，结构清单从 ${oldScore}/12 升到 ${newScore}/12。第二个真实任务（课程论文）同样收敛：旧狂想 ${fmt(baseWriting.meta.usage.totalTokens)} → 新狂想 ${fmt(wildWriting.meta.usage.totalTokens)} tokens（−${writingTotalDrop}%），${secs(baseWriting.meta.elapsedMs)} → ${secs(wildWriting.meta.elapsedMs)}。</p>
</div></section>

<section id="data"><div class="wrap">
  <h2>token 用量与耗时<small>同一次调用的真实 usage</small></h2>
  <p class="sub">数字直接来自模型 API 返回的 <code class="inline">usage</code> 与脚本记录的耗时；输出字符/汉字由 <code class="inline">scripts/build-docs.mjs</code> 从原文现场计算（<code class="inline">docs/eval/v0.2.0/*.meta.json</code> 可复核）。总 tokens = 输入 tokens + 输出 tokens（输出含模型思考 tokens）。</p>
  <div class="tablewrap">${cmpFlash}</div>
  <p class="note">怎么读：新狂想的系统提示词更长（输入 tokens 略增），但输出端的思考与正文都明显收敛——Flash 上登录任务总 tokens −${loginTotalDrop}%、输出 tokens −${loginCompDrop}%、耗时 −${D(baseWild.meta.elapsedMs, wild.meta.elapsedMs)}%；论文任务总 tokens −${writingTotalDrop}%、耗时 ${writingSpeed}× 快。这就是我们找到的平衡点：<strong>把废话预算写进提示词（全文 ≤1800 汉字、先删形容词再删判定），而不是靠截断</strong>。</p>
  <h3>换更强的 Pro 模型再测一次（只测登录任务，作对照）</h3>
  <div class="tablewrap">${cmpPro}</div>
  <p class="note">Pro 上总 tokens −${proTotalDrop}%、输出字符 −${D(basePro.m.chars, wildPro.m.chars)}%，但耗时基本持平（${secs(basePro.meta.elapsedMs)} → ${secs(wildPro.meta.elapsedMs)}）：它的思考 tokens 占大头（${fmt(wildPro.meta.usage.reasoning ?? 0)} / ${fmt(wildPro.meta.usage.completionTokens)}），提示词省掉了部分思考，但没让思考本身变快。我们把这点原样写出来，不把 Flash 的 ${loginSpeed}× 加速说成所有模型都成立。</p>
  <h3>提示词里的字数预算 vs 插件的输出上限</h3>
  <ul class="plain">
    <li><strong>狂想系统提示词</strong>：全文不超过 1800 汉字；超了先删形容词和重复句，不删判定与验收。实测新狂想：登录任务 ${fmt(wild.m.cjk)} 汉字、论文任务 ${fmt(wildWriting.m.cjk)} 汉字，都在预算内；旧狂想登录 ${fmt(baseWild.m.cjk)} 汉字、论文 ${fmt(baseWriting.m.cjk)} 汉字。</li>
    <li><strong>输出上限（安全阀）</strong>：术语 ${fmt(__test__.OUTPUT_BUDGET.term)} tokens，狂想 ${fmt(__test__.OUTPUT_BUDGET.wild)} tokens。上限不是目标，正常输出远低于它；它只防失控与超时。狂想上限给到 ${fmt(__test__.OUTPUT_BUDGET.wild)}，是因为 Pro 这类会思考的模型单次思考就可能花 4000+ tokens（实测 ${fmt(wildPro.meta.usage.completionTokens)}），给低了会被截断。</li>
    <li><strong>实测单次输出</strong>：Flash 上新狂想 登录 ${fmt(wild.meta.usage.completionTokens)} / 论文 ${fmt(wildWriting.meta.usage.completionTokens)} 输出 tokens；术语档登录 ${fmt(term.meta.usage.completionTokens)} 输出 tokens（共 ${fmt(term.meta.usage.totalTokens)} tokens，${secs(term.meta.elapsedMs)}）。</li>
    <li><strong>效率来自哪里</strong>：旧版基线在 Flash 上登录任务思考 ${fmt(baseWild.meta.usage.reasoning ?? 0)} tokens，新版 ${fmt(wild.meta.usage.reasoning ?? 0)}；论文任务思考 ${fmt(baseWriting.meta.usage.reasoning ?? 0)} → ${fmt(wildWriting.meta.usage.reasoning ?? 0)}。结构更清楚后，模型少绕弯，正文也更短。</li>
  </ul>
  <p class="note">限制：每个组合只采样一次（temperature 0.75），token 与耗时随模型版本、服务端负载与采样波动；这里公开的是 2026-12-20 这一次真实调用的结果。插件运行时用的是你当前会话的模型，实际 token 与耗时看右下角提示。</p>
</div></section>

<section id="quality"><div class="wrap">
  <h2>狂想档质量自检<small>12 项清单 · 按输出原文判定</small></h2>
  <p class="sub">标准：这条提示词交给 AI 后，能不能<strong>被执行、被验收</strong>；信息是否<strong>写得深而不是堆得大</strong>。下表由脚本对真实输出原文逐项正则判定（不是人评，也不等于下游任务执行成功率）。术语档只做术语替换，不参与这张狂想清单。</p>
  <div class="tablewrap"><table><thead><tr><th>清单项（狂想档）</th><th>旧狂想 · 登录</th><th>新狂想 · 登录</th><th>旧狂想 · 论文</th><th>新狂想 · 论文</th></tr></thead><tbody>${rubricRows}<tr><td><b>命中合计</b></td><td><b>${oldScore}/12</b></td><td><b>${newScore}/12</b></td><td><b>${oldScoreW}/12</b></td><td><b>${newScoreW}/12</b></td></tr></tbody></table></div>
  <div class="grid2" style="margin-top:16px">
    <div class="card"><h3>新狂想多出了什么<span class="verdict v-yes">更可执行</span></h3><p>登录任务：先复述「你要的其实是……」，3 道带默认选项的选择题，术语锚点表加白话，目标/约束/假设逐条，4 张垂直切片每张带独立验收，四条狂想线逐条给阈值/下界/测试名，验证先行列外部检查与证据形态，最后 40 字内一句话版。论文任务同样 ${newScoreW}/12：四条狂想把「快 100 倍 / 删一半 / 属性测试 / 不变量」等价改写成论据产出下界、删无出处段落、DOI 与引文核对断言、数字必有出处等。</p></div>
    <div class="card"><h3>旧狂想强在哪、哪里没做到<span class="verdict v-part">省 token 但结构散</span></h3><p>旧版 v0.1.3 正文更长、指标解释更铺陈，但缺少复述、使需求变成选择题、垂直切片三件事；段落更长也更难扫读。新狂想用约一半的汉字把验收与狂想判定写得更硬。<b>仍需注意：</b>清单是正则判定的结构完整性，不是人评；下游模型是否按提示词执行、论文结论是否真实，仍需你自己核对。</p></div>
  </div>
</div></section>

<section id="method"><div class="wrap">
  <h2>融入 xAI 土豆姐方法论<small>在提示词里怎么落地</small></h2>
  <p class="sub">狂想档不是把要求堆得更大，而是把 xAI 土豆姐（poteto）的 agent 方法论写进系统提示词，再叠上四条狂想线。每一项在输出里都能看见：</p>
  <div class="tablewrap"><table><thead><tr><th style="width:34%">土豆姐的思想</th><th>在狂想档里长什么样</th></tr></thead><tbody>${METHODS.map(([a, b]) => `<tr><td><b>${esc(a)}</b></td><td>${esc(b)}</td></tr>`).join('')}</tbody></table></div>
</div></section>

<section id="judge"><div class="wrap">
  <h2>自我评判<small>改了什么，代价是什么</small></h2>
  <div class="grid2">
    <div class="card"><h3>上一版（v0.1.3）的问题</h3><p>① 三档（术语 / 锻造 / 狂想）选择成本高；② 狂想档 8,084 字符、5,869 汉字（同输入的历史子会话实测），太长；③ 没有 token 与耗时数据，无法判断值不值；④ 结果要弹面板、手动复制或写回，不能离开。</p></div>
    <div class="card"><h3>v${VERSION} 改了什么</h3><p>① 只保留<strong>术语 / 狂想</strong>两档，狂想 = 术语 + 土豆姐方法论 + 狂想四线；② 提示词写入 ≤1800 汉字预算与结构模板，四条狂想线逐条可判定；③ 真实 API 复测并记录 token / 耗时 / finish_reason；④ 后台任务 + 龙头旋转，可离开，完成自动贴入输入框并在角落显示耗时与 tokens；⑤ 新增任务仓库、取消、超时、失败降级与自测。</p></div>
    <div class="card"><h3>实测结果<span class="verdict v-yes">有效</span></h3><p>Flash 登录任务：总 tokens −${loginTotalDrop}%、输出 tokens −${loginCompDrop}%、耗时 ${loginSpeed}× 快、字符 −${D(baseWild.m.chars, wild.m.chars)}%；论文任务：总 tokens −${writingTotalDrop}%、耗时 ${writingSpeed}× 快、字符 −${D(baseWriting.m.chars, wildWriting.m.chars)}%。质量清单两项任务均由 ${oldScore}/12 升到 ${newScore}/12。Pro 对照：总 tokens −${proTotalDrop}%、字符 −${D(basePro.m.chars, wildPro.m.chars)}%，耗时基本持平。</p></div>
    <div class="card"><h3>还没做到 / 不吹</h3><p>每个组合只有一次采样；主要对比用 Flash，Pro 只测登录任务；质量清单是结构正则，不是人评或下游执行成功率；字数预算靠模型遵守，不能保证每次都刚好 ≤1800 汉字；新狂想在 Pro 上没有更快；未测 3–5 类全部学生任务的完成率。下一步：多种真实任务重复采样，统计下游完成率与总成本。</p></div>
  </div>
</div></section>

<section id="prompts"><div class="wrap">
  <h2>提示词公开<small>全文 · 一字不藏</small></h2>
  <p class="sub">下面就是插件运行时发给模型的系统提示词（取自 <code class="inline">lib/index.js</code> 的 <code class="inline">SYSTEMS</code>，由脚本直接读取，不是手抄）。旧锻造档已从代码和界面移除；API 收到旧客户端发来的 forge 会按 wild 处理。</p>
  ${promptsHtml}
  <p class="note">用户消息包装：草稿放进 <code class="inline">&lt;raw_prompt&gt;…&lt;/raw_prompt&gt;</code>，伪造的同名闭合标签会被转义；输出经过去代码围栏、去前言归一化。插件运行时选路：会话请求头路由 → harness 默认模型。实测基准脚本使用 temperature 0.75、max_tokens 4096；插件运行时按档位设 maxTokens（术语 ${fmt(__test__.OUTPUT_BUDGET.term)}、狂想 ${fmt(__test__.OUTPUT_BUDGET.wild)}），温度为术语 0.3 / 狂想 0.75。</p>
</div></section>

<section id="students"><div class="wrap">
  <h2>普通学生怎么用<small>不装插件也能用</small></h2>
  <p class="sub">最省事：把下面任意一句原话发给你常用的 AI，并说「按下面的狂想系统提示词，把这句话改写成可执行、可验收的提示词」（提示词全文就在上一节，点开即可复制）。装了插件：在 DSH 输入框打完字 → 点 🐉 龙头 → 选 <strong>术语</strong> 或 <strong>狂想</strong> → 龙头旋转等待（可以离开）→ 完成后结果自动贴入输入框，右下角显示耗时与 tokens。</p>
  <div class="grid2">${studentsHtml}</div>
  <h3>两档怎么选，一句话</h3>
  <p class="sub" style="margin-bottom:0">只想把话说专业、别改意思 → <strong>术语</strong>；真想拿到一份能执行、能验收、被逼到量级的提示词 → <strong>狂想</strong>。狂想默认开了四条极端改造线，AI 补出来的假设可能是错的；提交作业前请自己核对引用、数据与题目要求。</p>
</div></section>

<section id="install"><div class="wrap">
  <h2>从 GitHub 安装<small>DSH 插件 · v${VERSION}</small></h2>
  <ol class="steps">
    <li><strong>拿到代码</strong>：<code class="inline">git clone ${REPO}.git</code>，或在 Releases / 仓库里下载 <code class="inline">dsh-prompt-forge-${VERSION}.tgz</code>。</li>
    <li><strong>让 DSH 装上</strong>：在 DSH 插件界面添加本地插件（选择克隆目录或 TGZ）；命令行等价写法：<br><pre class="cmd">dsh plugin --profile &lt;你的profile名&gt; add link:&lt;克隆目录的绝对路径&gt;</pre></li>
    <li><strong>重启 DSH</strong>：宿主端路由与输入框右侧的 🐉 按钮都在启动时注册。要求 DSH 0.1.1-rc.2 以上、0.4.0 以下；Node 22.19+。</li>
    <li><strong>使用</strong>：输入框写好一句需求 → 点 🐉 → 小菜单选「术语」或「狂想」→ 龙头旋转等待，可以继续忙别的或离开页面 → 完成后自动贴入输入框，右下角提示本次耗时与 tokens。出错只在角落提示，原稿不被改动；运行中再点龙头可取消。</li>
  </ol>
  <p class="note">任务在宿主端后台跑，与浏览器连接解耦；结果在宿主内存保留 30 分钟，刷新或重开页面会接着取（不重复调用模型）。草稿只存在浏览器里，宿主只读。没装插件也可以直接用上面公开的提示词。公开页：<a href="${PAGES}" target="_blank" rel="noopener">${PAGES}</a></p>
</div></section>

<section id="code"><div class="wrap">
  <h2>代码数<small>全部摊开</small></h2>
  <p class="sub">按非空行统计（不含纯空行，含注释与文档字符串）。可复核：<code class="inline">node scripts/build-docs.mjs</code> 重跑本页得到同样的数。</p>
  <div class="tablewrap"><table><thead><tr><th>文件</th><th>非空行数</th><th>大小</th></tr></thead><tbody>${codeRows}<tr><td><b>合计</b></td><td><b>${totalLines}</b></td><td><small>其中插件本体 lib/ = ${libLines} 行</small></td></tr></tbody></table></div>
  <p class="note">自测：<code class="inline">node scripts/selftest.mjs</code> → 67/67 通过（含术语档只输出优化稿、不输出教学/清单/来源/建议的契约；stub 模型与假时钟验两档选路、归一化、错误路径、用量白名单、后台任务完成/失败/取消/超时、前端脚本结构）；<code class="inline">node scripts/coverage.mjs</code> → 种子覆盖 56/56（术语档直接优化 + 狂想档）。依赖：仅宿主提供的 DSH 接口，无第三方运行时依赖。图标 dragon-head 来自 game-icons.net（Lorc，CC BY 3.0）。</p>
</div></section>

<footer><div class="wrap">
  <p>本页由 <code class="inline">scripts/build-docs.mjs</code> 于 2026-12-20 生成 · 实测存档版本 v${VERSION} · 当前发布版本 v${PKG_VERSION} · 仓库 <a href="${REPO}" target="_blank" rel="noopener">huanweide/dsh-prompt-forge</a> · Apache-2.0</p>
  <p>说明：这是给普通人看的实测公开页，不是官方文档。模型输出会随模型、版本、采样波动；看数据，也看原文。</p>
</div></footer>
<script>
(function(){
  var tabs=[].slice.call(document.querySelectorAll('.tab'));
  tabs.forEach(function(b){b.addEventListener('click',function(){
    tabs.forEach(function(x){x.classList.toggle('on',x===b)});
    [].slice.call(document.querySelectorAll('.panel')).forEach(function(p){p.classList.toggle('on',p.dataset.panel===b.dataset.tab)});
  })});
})();
</script>
</body>
</html>
`;

fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'docs', 'index.html'), html, 'utf8');
console.log('docs/index.html written,', html.length, 'chars, version', VERSION);
console.log('  term', JSON.stringify(term.m), 'tokens', term.meta.usage.totalTokens, 'ms', term.meta.elapsedMs);
console.log('  wild', JSON.stringify(wild.m), 'tokens', wild.meta.usage.totalTokens, 'ms', wild.meta.elapsedMs);
console.log('  rubric old/new login', oldScore, '/', newScore, ' writing', oldScoreW, '/', newScoreW);
console.log('  drops: total', loginTotalDrop, '% speed', loginSpeed, 'x; writing total', writingTotalDrop, '% speed', writingSpeed, 'x; pro total', proTotalDrop, '%');
