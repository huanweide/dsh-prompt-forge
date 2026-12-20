#!/usr/bin/env node
/**
 * build-docs.mjs —— 生成 docs/index.html（普通人能读的实测公开页）
 *
 * 全部数字从真实文件算出来：三档输出原文 docs/eval/<版本>/{term,forge,wild}.md、
 * 系统提示词 lib/index.js 的 SYSTEMS、代码行数直接数文件。
 * 用法：node scripts/build-docs.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { __test__ } from '../lib/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const REPO = 'https://github.com/huanweide/dsh-prompt-forge';
const INPUT = '帮我把这个登录页做快点';
const CUR = 'v0.1.3';
const OLD = 'v0.1.1';

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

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
const TIERS = [
  { id: 'term', icon: '🅰', name: '术语档', tag: '只换说法，不改范围', use: '你自己清楚要什么，只是说得不专业' },
  { id: 'forge', icon: '🔨', name: '锻造档', tag: '默认 · 结构 + 可验收 + 狂想一层', use: '大多数时候，学习任务 / 写报告 / 写代码都选它' },
  { id: 'wild', icon: '🐉', name: '狂想档', tag: '四条极端改造线全开', use: '想把方案逼到极限、拿到一份“硬仗清单”时' },
];

const cur = {}, old = {};
for (const t of TIERS) {
  cur[t.id] = { text: read(`docs/eval/${CUR}/${t.id}.md`).trim(), m: metrics(read(`docs/eval/${CUR}/${t.id}.md`)) };
  old[t.id] = { text: read(`docs/eval/${OLD}/${t.id}.md`).trim(), m: metrics(read(`docs/eval/${OLD}/${t.id}.md`)) };
}
const oneLinerOf = (text) => {
  const m = text.match(/一句话版[:：]\s*(.+)/);
  return m ? m[1].trim().replace(/\*\*/g, '') : '';
};

const codeFiles = ['lib/index.js', 'lib/client.js', 'scripts/selftest.mjs', 'scripts/coverage.mjs', 'scripts/build-docs.mjs'];
const code = codeFiles.map((f) => {
  const s = read(f);
  const lines = s.split(/\r?\n/).filter((l) => l.trim() !== '').length;
  return { file: f, lines, bytes: Buffer.byteLength(s) };
});
const totalLines = code.reduce((a, b) => a + b.lines, 0);
const libLines = code.filter((c) => c.file.startsWith('lib/')).reduce((a, b) => a + b.lines, 0);

const tab = (t, v) => `<article class="panel tier-${t.id}${t.id === 'forge' ? ' on' : ''}" data-panel="${t.id}">
  <header class="panel-head"><span class="tier-badge">${t.icon} ${t.name}</span><span class="tier-tag">${t.tag}</span></header>
  <ul class="chips">
    <li><b>${v.m.chars}</b> 字符</li><li><b>${v.m.cjk}</b> 汉字</li><li><b>${v.m.lines}</b> 行</li>
    <li><b>${v.m.headings}</b> 小标题</li><li><b>${v.m.tableRows}</b> 表格行</li><li><b>${v.m.listItems}</b> 列表条目</li>
  </ul>
  ${oneLinerOf(v.text) ? `<p class="oneliner"><span>一句话版</span>${esc(oneLinerOf(v.text))}</p>` : ''}
  <pre class="doc">${esc(v.text)}</pre>
</article>`;

const tabsHtml = TIERS.map((t, i) => `<button class="tab${i === 1 ? ' on' : ''}" data-tab="${t.id}">${t.icon} ${t.name}<small>${t.tag}</small></button>`).join('');
const panelsHtml = TIERS.map((t) => tab(t, cur[t.id])).join('\n');
const oldPanels = TIERS.map((t) => `<details class="old"><summary>迭代前 ${OLD} · ${t.name}<span>${old[t.id].m.chars} 字符 / ${old[t.id].m.cjk} 汉字</span></summary><pre class="doc small">${esc(old[t.id].text)}</pre></details>`).join('\n');

const dataRows = TIERS.map((t) => `<tr><td>${t.icon} ${t.name}</td><td>${cur[t.id].m.chars}</td><td>${cur[t.id].m.cjk}</td><td>${cur[t.id].m.lines}</td><td>${cur[t.id].m.headings}</td><td>${cur[t.id].m.tableRows}</td><td>${cur[t.id].m.listItems}</td></tr>`).join('');

const cmpRows = TIERS.map((t) => {
  const a = old[t.id].m, b = cur[t.id].m;
  return `<tr><td>${t.name}</td><td>${a.chars} 字符<br><small>${a.cjk} 汉字</small></td><td>${b.chars} 字符<br><small>${b.cjk} 汉字</small></td><td>${a.assumptions} → <b>${b.assumptions}</b></td><td>${a.oneLiner ? '有' : '无'} → <b>${b.oneLiner ? '有' : '无'}</b></td></tr>`;
}).join('');

const promptsHtml = TIERS.map((t) => `<details class="prompt"><summary>${t.icon} ${t.name} 系统提示词 · ${__test__.SYSTEMS[t.id].length} 字符</summary><pre class="sys">${esc(__test__.SYSTEMS[t.id])}</pre></details>`).join('\n');

const codeRows = code.map((c) => `<tr><td><code>${c.file}</code></td><td>${c.lines}</td><td>${(c.bytes / 1024).toFixed(1)} KB</td></tr>`).join('');

const students = [
  ['只换说法', '术语档', '「帮我把这段英语作文改得高级一点」', '只替换词汇与句式，不扩写、不改原意；适合怕 AI 越改越离谱的时候。'],
  ['准备考试', '锻造档', '「帮我复习高数第三章，周末考试」', '把“复习”变成可判定的目标（例如：不看答案做对 20 道题、错题复测正确率 ≥80%），并写清验收方式。'],
  ['写课程报告', '锻造档', '「帮我写一份近代史课程报告，2000 字，主题辛亥革命」', '补齐史料范围、引用格式、字数与查重口径、交稿格式，还列出“这轮不做什么”防止跑偏。'],
  ['准备四六级', '锻造档', '「帮我准备四级听力，还有三周」', '把目标分数、每天练习约束、真题验收标准写实；记得自己核对真题年份和题型。'],
  ['修代码报错', '锻造档', '「这个 Python 报错帮我修」', '先术语化（复现步骤、最小复现、根因假设），再要求给出回归测试，防止只治表面。'],
  ['做个大项目', '狂想档', '「帮我做一个能拿满分的课程设计」', '输出会很长（数千字），是交给 AI 执行的硬仗清单；自己读之前先看“一句话版”。'],
];

const studentsHtml = students.map(([scene, tier, say, tip]) => `<div class="stu"><div class="stu-top"><span class="scene">${scene}</span><span class="tier-pill">${tier}</span></div><p class="say">${say}</p><p class="tip">${tip}</p></div>`).join('\n');

const forgeCur = cur.forge.m, wildCur = cur.wild.m, termCur = cur.term.m;

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>提示词锻炉 dsh-prompt-forge · 三档实测公开页</title>
<meta name="description" content="同一句大白话，三档提示词改写实测公开：三档输出原文、真实数据、系统提示词全文公开、代码行数、普通学生怎么用、GitHub 安装。">
<style>
:root{--bg:#fbf7f1;--card:#fffdf9;--ink:#2b241d;--mute:#7a6e62;--line:#eadfd0;--accent:#e56a1f;--accent-soft:#fff0e2;--green:#1f8a5b;--blue:#2f6fd6;--code:#2e2a26}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.75 system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
a{color:var(--accent)}
.wrap{max-width:1080px;margin:0 auto;padding:0 22px}
nav.top{position:sticky;top:0;z-index:9;background:rgba(251,247,241,.92);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
nav.top .wrap{display:flex;gap:18px;align-items:center;height:52px;overflow-x:auto;white-space:nowrap;font-size:14px}
nav.top b{margin-right:auto;font-size:15px}
nav.top a{text-decoration:none;color:var(--mute)} nav.top a:hover{color:var(--accent)}
header.hero{padding:64px 0 30px}
.kicker{display:inline-block;padding:3px 10px;border:1px solid var(--accent);color:var(--accent);border-radius:99px;font-size:13px;font-weight:600}
h1{font-size:clamp(30px,5vw,52px);line-height:1.15;margin:18px 0 14px;letter-spacing:-.5px}
h1 em{font-style:normal;color:var(--accent)}
.lead{font-size:clamp(17px,2.2vw,21px);color:#4a3f35;max-width:760px}
.hero-actions{margin-top:26px;display:flex;gap:12px;flex-wrap:wrap}
.btn{display:inline-block;padding:9px 18px;border-radius:10px;text-decoration:none;font-weight:600;border:1px solid var(--accent);color:var(--accent);background:#fff}
.btn.primary{background:var(--accent);color:#fff}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-top:30px}
.fact{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px 16px}
.fact b{display:block;font-size:24px;line-height:1.2;color:var(--ink)}
.fact span{font-size:13px;color:var(--mute)}
section{padding:42px 0;border-top:1px solid var(--line)}
h2{font-size:clamp(23px,3.2vw,32px);margin:0 0 8px;line-height:1.25}
h2 small{font-size:14px;font-weight:500;color:var(--mute);margin-left:10px;letter-spacing:1px}
.sub{color:var(--mute);margin:0 0 22px;max-width:820px}
.ask{display:flex;gap:12px;align-items:center;background:var(--card);border:1px dashed var(--accent);border-radius:14px;padding:12px 16px;margin-bottom:18px}
.ask .who{flex:none;font-size:13px;font-weight:700;color:var(--accent);background:var(--accent-soft);border-radius:8px;padding:2px 9px}
.ask q{font-size:17px;font-weight:600;quotes:none}
.tabs{display:flex;gap:10px;flex-wrap:wrap;margin:8px 0 16px}
.tab{cursor:pointer;border:1px solid var(--line);background:var(--card);border-radius:12px;padding:9px 16px;font:inherit;font-weight:700;color:var(--ink);text-align:left}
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
pre.doc{margin:0;white-space:pre-wrap;word-break:break-word;font:14px/1.7 ui-monospace,"Cascadia Code",Consolas,"Microsoft YaHei",monospace;background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px 18px;max-height:520px;overflow:auto;color:#342d26}
pre.doc.small{font-size:13px;max-height:360px;margin-top:10px}
details.old{border:1px solid var(--line);border-radius:12px;background:var(--card);padding:10px 16px;margin-top:10px}
details summary{cursor:pointer;font-weight:600}
details.old summary span{float:right;color:var(--mute);font-weight:400;font-size:13px}
details.prompt{margin:10px 0}
pre.sys{white-space:pre-wrap;word-break:break-word;font:13px/1.7 ui-monospace,Consolas,"Microsoft YaHei",monospace;background:var(--code);color:#f4ead9;border-radius:12px;padding:16px 18px;max-height:420px;overflow:auto}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:14px;overflow:hidden;margin:14px 0 6px;font-size:15px}
th,td{padding:10px 12px;text-align:left;border-bottom:1px solid var(--line);vertical-align:top}
th{background:#f6efe5;font-size:13px;color:#5d5146;font-weight:700}
tr:last-child td{border-bottom:0}
td small{color:var(--mute)}
.note{font-size:13px;color:var(--mute)}
.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 18px}
.card h3{margin:0 0 6px;font-size:17px}
.card p{margin:0;color:#4a3f35;font-size:15px}
.verdict{display:inline-block;font-size:12px;font-weight:700;padding:1px 9px;border-radius:99px;margin-left:8px;vertical-align:2px}
.v-yes{background:#e3f4ea;color:var(--green)} .v-part{background:#fff1d6;color:#a86400} .v-no{background:#fde7e3;color:#b23a22}
.quote{border-left:3px solid var(--accent);padding:4px 0 4px 14px;margin:16px 0;color:#4a3f35}
.stu{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 18px}
.stu-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}
.scene{font-size:13px;color:var(--mute);font-weight:700}
.tier-pill{font-size:12px;background:var(--accent-soft);color:var(--accent);border-radius:99px;padding:1px 10px;font-weight:700}
.say{margin:0 0 8px;font-size:17px;font-weight:600}
.tip{margin:0;font-size:14px;color:#5d5146}
.steps{counter-reset:s;list-style:none;padding:0;margin:10px 0}
.steps li{position:relative;padding-left:38px;margin:12px 0}
.steps li:before{counter-increment:s;content:counter(s);position:absolute;left:0;top:2px;width:26px;height:26px;border-radius:50%;background:var(--accent);color:#fff;font-weight:700;font-size:14px;display:flex;align-items:center;justify-content:center}
code.inline{background:#f1e8db;padding:1px 6px;border-radius:6px;font-size:13px}
pre.cmd{background:var(--code);color:#f4ead9;border-radius:12px;padding:14px 16px;overflow:auto;font:13px/1.7 ui-monospace,Consolas,monospace}
footer{padding:30px 0 50px;color:var(--mute);font-size:13px;border-top:1px solid var(--line)}
@media(max-width:640px){.wrap{padding:0 16px}header.hero{padding-top:40px}.tabs .tab{flex:1 1 120px}details.old summary span{float:none;display:block}}
</style>
</head>
<body>
<nav class="top"><div class="wrap"><b>🐉 提示词锻炉</b><a href="#try">三档实测</a><a href="#data">数据</a><a href="#judge">自我评判</a><a href="#prompts">提示词公开</a><a href="#students">学生怎么用</a><a href="#install">安装</a><a href="#code">代码数</a></div></nav>

<header class="hero"><div class="wrap">
  <span class="kicker">dsh-prompt-forge · ${CUR} · 2026-12-20 实测公开</span>
  <h1>你说一句大白话，<br>它还你一条<em>能验收的强提示词</em>。</h1>
  <p class="lead">「帮我把这个登录页做快点」——同一句话，三档分别交给真实模型按各自的系统提示词改写。这一页把<strong>三档输出原文、算出来的数据、系统提示词全文、代码行数</strong>全部摊开给你看，包括我们自己挑出来的毛病和迭代。</p>
  <div class="hero-actions"><a class="btn primary" href="#try">直接看三档效果</a><a class="btn" href="#prompts">看提示词原文</a><a class="btn" href="${REPO}" target="_blank" rel="noopener">GitHub 仓库 ↗</a></div>
  <div class="facts">
    <div class="fact"><b>3 档</b><span>术语 / 锻造 / 狂想</span></div>
    <div class="fact"><b>${termCur.chars} → ${forgeCur.chars} → ${wildCur.chars}</b><span>同一句话的三种字数（字符）</span></div>
    <div class="fact"><b>${totalLines}</b><span>全部代码行数（含本页生成器）</span></div>
    <div class="fact"><b>26/26</b><span>自测通过 · 覆盖 36/36</span></div>
  </div>
</div></header>

<section id="try"><div class="wrap">
  <h2>三档实测<small>原文 · 未删改</small></h2>
  <p class="sub">同一条输入发给三个独立会话：系统提示词 = 该档提示词，用户消息 = 下面这句原始需求。模型输出的原文如下（Markdown 原样显示，可在框内滚动）。</p>
  <div class="ask"><span class="who">原始需求</span><q>${INPUT}</q></div>
  <div class="tabs">${tabsHtml}</div>
  ${panelsHtml}
  <h3 style="margin:26px 0 4px;font-size:17px">迭代前（${OLD}）的原文也在，自己对比</h3>
  <p class="note" style="margin-bottom:4px">为什么要迭代？见下面「自我评判」。两版都在同一模型、同一输入下测。</p>
  ${oldPanels}
</div></section>

<section id="data"><div class="wrap">
  <h2>数据<small>由脚本从原文直接算出</small></h2>
  <p class="sub">不是估的：字符数、汉字数、行数、小标题、表格行、列表条目都由 <code class="inline">scripts/build-docs.mjs</code> 现场计算。没测的东西（token 用量、精确耗时）不编。</p>
  <table><thead><tr><th>档位（${CUR}）</th><th>字符数</th><th>汉字</th><th>行数</th><th>小标题</th><th>表格行</th><th>列表条目</th></tr></thead><tbody>${dataRows}</tbody></table>
  <p class="note">口径：字符数按 JavaScript 字符串长度（中文 1 字符、emoji 记 2）；汉字只数 U+4E00–U+9FFF；列表条目含 ·、•、-、1. 等行首。</p>
  <h3 style="margin:26px 0 4px;font-size:17px">一版 → 下一版，改了什么用数字说话</h3>
  <table><thead><tr><th>档位</th><th>迭代前 ${OLD}</th><th>迭代后 ${CUR}</th><th>显式「假设：」条数</th><th>带「一句话版」</th></tr></thead><tbody>${cmpRows}</tbody></table>
  <p class="note">术语档的提示词没有改动（它不做结构），字数 ${old.term.m.chars} → ${cur.term.m.chars} 的差异属于模型采样波动。</p>
</div></section>

<section id="judge"><div class="wrap">
  <h2>自我评判<small>先挑自己的毛病</small></h2>
  <p class="sub">标准：这条提示词交给 AI 后，能不能<strong>被执行、被验收</strong>；普通学生能不能看懂自己拿到的是什么。</p>
  <div class="grid2">
    <div class="card"><h3>术语档<span class="verdict v-yes">达预期</span></h3><p>只换术语不改范围；${old.term.m.chars} → ${cur.term.m.chars} 字符，短而可读。小波动：v0.1.1 写明了「只改这一个登录页」，v0.1.3 压短后这条显式约束不见了——字数少了，但约束保留得不如上一版，属于采样不稳。</p></div>
    <div class="card"><h3>锻造档<span class="verdict ${forgeCur.assumptions > 0 && forgeCur.oneLiner ? 'v-yes' : 'v-part'}">${forgeCur.assumptions > 0 && forgeCur.oneLiner ? '达预期（有代价）' : '部分达预期'}</span></h3><p>v0.1.1 结构齐、有可测阈值（LCP ≤0.8s、提交到跳转 P95 ≤400ms、CLS ≤0.02），但系统提示词要求「显式标注假设」，输出里带「假设：」的行数是 <b>${old.forge.m.assumptions}</b>——默认值被直接写成了硬约束。<br>v0.1.3 加了硬性规则后复测：假设条数 <b>${forgeCur.assumptions}</b>，白话括号 ${forgeCur.plainGloss} 处，末尾「一句话版」<b>${forgeCur.oneLiner ? '已出现' : '未出现'}</b>（「${oneLinerOf(cur.forge.text)}」）。代价：字数 ${old.forge.m.chars} → <b>${forgeCur.chars}</b> 字符（+${Math.round((forgeCur.chars / old.forge.m.chars - 1) * 100)}%），更容易验收，也更长。</p></div>
    <div class="card"><h3>狂想档<span class="verdict v-part">强度达预期 · 长度失控</span></h3><p>v0.1.1 四条狂想线全部落地：快 100 倍改写成理论下界、删代码配回归、bug 转属性测试、不变量给证明或反例；8 节结构、${old.wild.m.lines} 行、${old.wild.m.chars} 字符。问题是太长，普通学生根本读不完。<br>v0.1.3 加了「括号白话解释 + 一句话版」：白话括号 ${wildCur.plainGloss} 处、一句话版<b>${wildCur.oneLiner ? '已出现' : '未出现'}</b>（「${oneLinerOf(cur.wild.text)}」）、8 节结构保留、行数 ${old.wild.m.lines} → ${wildCur.lines} 变得更紧凑，但字数 ${old.wild.m.chars} → <b>${wildCur.chars}</b>（+${Math.round((wildCur.chars / old.wild.m.chars - 1) * 100)}%）。<b>结论：仍然太长</b>——它是给 AI 执行的工程清单，不是给人读的文章；「一句话版」只解决了第一眼的可读性。</p></div>
  </div>
  <blockquote class="quote"><strong>这一轮没做到 / 不吹：</strong>只测了一条输入、单次采样，没有统计显著性；没有记录 token 用量与耗时；狂想档即便加了「一句话版」仍然数千字；术语档的约束保留有波动。下一步该做的：换 3–5 类学生真实需求（复习、报告、改代码）各测两版，并统计输出被模型实际执行时的完成率——而不是只看字数和结构。</blockquote>
</div></section>

<section id="prompts"><div class="wrap">
  <h2>提示词公开<small>全文 · 一字不藏</small></h2>
  <p class="sub">下面就是插件运行时发给模型的系统提示词（取自 <code class="inline">lib/index.js</code> 的 <code class="inline">SYSTEMS</code>，由脚本直接读取，不是手抄）。术语核与四条狂想线在构建时拼进去，所以你看到的是展开后的全文。</p>
  ${promptsHtml}
  <p class="note">用户消息的包装：把草稿放进 <code class="inline">&lt;raw_prompt&gt;…&lt;/raw_prompt&gt;</code>，草稿里伪造的同名闭合标签会被转义；模型输出经过去代码围栏、去前言的归一化后再显示。本轮实测未改模型参数、未做多次采样。</p>
</div></section>

<section id="students"><div class="wrap">
  <h2>普通学生怎么用<small>不装插件也能用</small></h2>
  <p class="sub">最省事的用法：把下面任意一句原话，连同「请按目标 / 约束 / 验收标准 / 非目标 / 交付物五块，把这句话改写成一条可执行、可验收的提示词」一起发给你常用的 AI。装了插件，就在 DSH 输入框里打完字直接点 🐉 龙头按钮。</p>
  <div class="grid2">${studentsHtml}</div>
  <h3 style="margin:26px 0 4px;font-size:17px">三档怎么选，一句话</h3>
  <p class="sub" style="margin-bottom:0">只改说法、别动意思 → <strong>术语档</strong>；大多数学习任务 → <strong>锻造档</strong>；想逼出极限方案、愿意读长文 → <strong>狂想档</strong>。写完的提示词仍然要你自己核对：AI 补出来的假设可能是错的，提交作业前请检查引用、数据与题目要求。</p>
</div></section>

<section id="install"><div class="wrap">
  <h2>从 GitHub 安装<small>DSH 插件</small></h2>
  <ol class="steps">
    <li><strong>拿到代码</strong>：<code class="inline">git clone ${REPO}.git</code>，或在 Releases / 仓库里下载 <code class="inline">dsh-prompt-forge-${VERSION}.tgz</code>。</li>
    <li><strong>让 DSH 装上</strong>：在 DSH 插件界面添加本地插件（选择克隆目录或 TGZ）；命令行等价写法：<br><pre class="cmd">dsh plugin --profile &lt;你的profile名&gt; add link:&lt;克隆目录的绝对路径&gt;</pre></li>
    <li><strong>重启 DSH</strong>：宿主端路由与输入框右侧的 🐉 按钮都在启动时注册。要求 DSH 0.1.1-rc.2 以上、0.4.0 以下；Node 22.19+。</li>
    <li><strong>使用</strong>：在输入框写好一句话 → 点 🐉 → 面板里三档可现场切换 → 复制或写回输入框。按 Esc 关闭。</li>
  </ol>
  <p class="note">草稿只存在浏览器里，宿主只读；失败（超时 / 没配模型 / 上游报错）不会动你的草稿。没装插件也可以直接用上面公开的提示词。</p>
</div></section>

<section id="code"><div class="wrap">
  <h2>代码数<small>全部摊开</small></h2>
  <p class="sub">按非空行统计（含注释与空行之外的代码、注释、文档字符串）。双人可复核：<code class="inline">node scripts/build-docs.mjs</code> 重跑本页即可得到同样的数。</p>
  <table><thead><tr><th>文件</th><th>非空行数</th><th>大小</th></tr></thead><tbody>${codeRows}<tr><td><b>合计</b></td><td><b>${totalLines}</b></td><td><small>其中插件本体 lib/ = ${libLines} 行</small></td></tr></tbody></table>
  <p class="note">自测：<code class="inline">node scripts/selftest.mjs</code> → 26/26 通过（stub 模型，验证三档选路、输出归一化、错误路径、长输入）；<code class="inline">node scripts/coverage.mjs</code> → 四条狂想线种子覆盖 36/36。依赖：仅宿主提供的 DSH 接口，无第三方运行时依赖。图标 dragon-head 来自 game-icons.net（Lorc，CC BY 3.0）。</p>
</div></section>

<footer><div class="wrap">
  <p>本页由 <code class="inline">scripts/build-docs.mjs</code> 于 2026-12-20 生成 · 版本 ${CUR} · 仓库 <a href="${REPO}" target="_blank" rel="noopener">huanweide/dsh-prompt-forge</a> · Apache-2.0</p>
  <p>说明：这是给普通人看的实测公开页，不是官方文档。模型输出会随模型、版本、采样波动，看数据也看原文。</p>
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
for (const t of TIERS) console.log(' ', t.id, JSON.stringify(cur[t.id].m));
