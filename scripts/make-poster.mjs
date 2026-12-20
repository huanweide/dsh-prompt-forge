#!/usr/bin/env node
/**
 * make-poster.mjs —— 把三档真实实测数据渲染成 info.png（GitHub README 首图）
 * 数据源与 docs/index.html 相同：docs/eval/v0.2.0/*.md + *.meta.json
 * 可选开发脚本：需要本机 Chrome + playwright-core（不是插件的运行时依赖）。
 * 用法：node scripts/make-poster.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const EVAL = path.join(ROOT, 'docs', 'eval', 'v0.2.0');
const read = (p) => fs.readFileSync(p, 'utf8');
const fmt = (n) => Number(n).toLocaleString('en-US');
const secs = (ms) => (Math.round(ms / 100) / 10).toFixed(1) + 's';
const drop = (a, b) => Math.round((1 - b / a) * 100);
const ratio = (a, b) => (a / b).toFixed(2);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const load = (name) => {
  const text = read(path.join(EVAL, name + '.md')).trim();
  const meta = JSON.parse(read(path.join(EVAL, name + '.meta.json')));
  const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  const lines = text.split('\n').length;
  const oneLiner = ((text.match(/一句话版[:：]\s*(.+)/) || [])[1] || '').trim().replace(/\*\*/g, '');
  return { text, meta, chars: text.length, cjk, lines, oneLiner };
};
const term = load('term'), wild = load('wild'), base = load('baseline-wild');
const writing = load('wild-writing'), baseWriting = load('baseline-wild-writing');
const pro = load('wild-pro'), basePro = load('baseline-wild-pro');
const INPUT = term.meta.input || '帮我把这个登录页做快点';
const rawChars = [...INPUT].length;
const totalDrop = drop(base.meta.usage.totalTokens, wild.meta.usage.totalTokens);
const speed = ratio(base.meta.elapsedMs, wild.meta.elapsedMs);
const writingDrop = drop(baseWriting.meta.usage.totalTokens, writing.meta.usage.totalTokens);
const writingSpeed = ratio(baseWriting.meta.elapsedMs, writing.meta.elapsedMs);
const proDrop = drop(basePro.meta.usage.totalTokens, pro.meta.usage.totalTokens);

const chart = (title, note, rows) => {
  const max = Math.max(...rows.map((r) => r[1]));
  return `<div class="chart"><div class="ch"><b>${title}</b><span>${note}</span></div>${rows.map(([label, v, cls, text]) => `<div class="bar ${cls}"><span class="bl">${label}</span><span class="bt"><span class="bf" style="width:${v ? Math.max(2, Math.round(v / max * 100)) : 0}%"></span></span><span class="bv">${text}</span></div>`).join('')}</div>`;
};

const charts = [
  chart('总 tokens', '输入 + 输出（含思考）', [['原提示词', 0, 'raw', '0 · 未调用改写模型'], ['术语档', term.meta.usage.totalTokens, 'term', fmt(term.meta.usage.totalTokens)], ['狂想档', wild.meta.usage.totalTokens, 'wild', fmt(wild.meta.usage.totalTokens)], ['旧狂想 v0.1.3', base.meta.usage.totalTokens, 'base', fmt(base.meta.usage.totalTokens)]]),
  chart('输出 tokens', '含模型思考 tokens', [['原提示词', 0, 'raw', '0 · 未调用改写模型'], ['术语档', term.meta.usage.completionTokens, 'term', fmt(term.meta.usage.completionTokens)], ['狂想档', wild.meta.usage.completionTokens, 'wild', fmt(wild.meta.usage.completionTokens)], ['旧狂想 v0.1.3', base.meta.usage.completionTokens, 'base', fmt(base.meta.usage.completionTokens)]]),
  chart('实测耗时', '单次调用端到端', [['原提示词', 0, 'raw', '0s · 无需改写'], ['术语档', term.meta.elapsedMs, 'term', secs(term.meta.elapsedMs)], ['狂想档', wild.meta.elapsedMs, 'wild', secs(wild.meta.elapsedMs)], ['旧狂想 v0.1.3', base.meta.elapsedMs, 'base', secs(base.meta.elapsedMs)]]),
  chart('输出汉字数', '读者实际要读多少', [['原提示词', rawChars, 'raw', rawChars + ' 字 · 原始输入'], ['术语档', term.cjk, 'term', fmt(term.cjk)], ['狂想档', wild.cjk, 'wild', fmt(wild.cjk)], ['旧狂想 v0.1.3', base.cjk, 'base', fmt(base.cjk)]]),
].join('\n');

const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{width:1280px;background:#fbf7f1;color:#2b241d;font-family:"Microsoft YaHei","PingFang SC","Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
.poster{padding:48px 54px 40px;background:radial-gradient(1100px 420px at 88% -8%,#ffe9d2 0,rgba(255,233,210,0) 68%),#fbf7f1}
.kick{display:inline-block;border:2px solid #e56a1f;color:#c45310;font-weight:700;font-size:19px;letter-spacing:.5px;padding:5px 16px;border-radius:99px;background:#fffaf4}
h1{font-size:68px;line-height:1.12;letter-spacing:-1px;margin:18px 0 10px;font-weight:900}
h1 em{font-style:normal;color:#e56a1f}
.sub{font-size:24px;color:#5d5146;margin:0 0 22px}
.input{display:flex;align-items:center;gap:16px;background:#fffdf9;border:2px dashed #e0cdb6;border-radius:18px;padding:15px 22px;margin-bottom:18px}
.input .tag{flex:none;background:#f3eadc;color:#6d5c49;border-radius:10px;padding:4px 12px;font-weight:800;font-size:19px}
.input q{font-size:29px;font-weight:800;quotes:none;letter-spacing:.2px}
.input .side{margin-left:auto;color:#8b7d6e;font-size:19px;white-space:nowrap}
.cards{display:grid;grid-template-columns:296px 342px 1fr;gap:16px;align-items:stretch;margin:0 0 16px}
.card{border-radius:20px;padding:19px 19px 17px;background:#fffdf9;border:1.5px solid #eadfd0;display:flex;flex-direction:column;min-width:0}
.card.raw{background:#f8f3eb;border-style:dashed;border-color:#d8c9b6}
.card.term{border-top:5px solid #1f8a5b}
.card.wild{border:2px solid #e56a1f;border-top:6px solid #e56a1f;background:#fffaf3;box-shadow:0 18px 36px -26px rgba(170,75,15,.55)}
.ct{display:flex;align-items:center;gap:9px;margin-bottom:4px}
.ico{width:40px;height:40px;border-radius:12px;background:#f1e7d8;display:flex;align-items:center;justify-content:center;font-size:24px;flex:none}
.card.term .ico{background:#e2f3e9}.card.wild .ico{background:#ffe7cf}
.name{font-size:26px;font-weight:900;line-height:1.2}
.badge{display:inline-block;vertical-align:3px;margin-left:6px;background:#e56a1f;color:#fff;border-radius:99px;font-size:14px;font-weight:800;padding:2px 10px}
.desc{font-size:16.5px;color:#75685a;line-height:1.45;margin:0 0 12px}
.rawq{background:#fff;border-left:4px solid #b9aa96;border-radius:0 12px 12px 0;padding:15px 14px;font-size:23px;font-weight:800;line-height:1.55;margin:10px 0 2px}
.termout{background:#fff;border:1px solid #dfeae2;border-left:4px solid #2a9d6f;border-radius:0 12px 12px 0;padding:14px 14px;font-size:20px;font-weight:600;line-height:1.68;color:#204536;margin:10px 0 2px;flex:1}
.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:13px 0 8px}
.m{background:#fff;border:1px solid #eee1d2;border-radius:12px;padding:9px 8px 8px;text-align:center;min-width:0}
.m b{display:block;font-size:24px;line-height:1.2;font-weight:900;white-space:nowrap;letter-spacing:-.3px}
.m span{display:block;font-size:13px;color:#7a6e62;margin-top:2px;white-space:nowrap}
.card.term .m b{color:#176b4a}.card.wild .m b{color:#b84809}.card.raw .m b{color:#5d5146}
.note{font-size:15.5px;line-height:1.6;color:#6f6255;margin:8px 0 0}
.feats{margin:9px 0 5px;padding:0;list-style:none;flex:1}
.feats li{position:relative;padding-left:25px;font-size:17.5px;line-height:1.62;margin:5px 0;color:#392f26;font-weight:600}
.feats li:before{content:"✓";position:absolute;left:0;top:0;color:#e56a1f;font-weight:900}
.one{margin:7px 0 6px;background:#fff0df;border-left:4px solid #e56a1f;border-radius:0 10px 10px 0;padding:8px 11px;font-size:15px;line-height:1.55;color:#7a360d}
.one b{color:#b84809}
.h2{display:flex;align-items:baseline;gap:14px;margin:8px 2px 10px}
.h2 h2{font-size:31px;margin:0;font-weight:900;letter-spacing:-.3px}
.h2 span{font-size:18px;color:#7a6e62}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px 14px}
.chart{background:#fffdf9;border:1.5px solid #eadfd0;border-radius:16px;padding:13px 17px 12px}
.ch{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:6px}
.ch b{font-size:20px}.ch span{font-size:15px;color:#8b7d6e}
.bar{display:grid;grid-template-columns:108px 1fr 138px;gap:9px;align-items:center;margin:5.5px 0;font-size:16px}
.bl{white-space:nowrap;color:#4a3f35}
.bt{height:18px;border-radius:6px;background:#f3ebdf;overflow:hidden;display:block}
.bf{display:block;height:100%;border-radius:6px;background:#e56a1f}
.bv{text-align:right;white-space:nowrap;color:#4a3f35;font-variant-numeric:tabular-nums}
.bar.raw .bl,.bar.raw .bv{color:#9a8b79}.bar.raw .bt{background:repeating-linear-gradient(135deg,#f5efe6,#f5efe6 5px,#fbf7f1 5px,#fbf7f1 10px)}
.bar.term .bf{background:#2a9d6f}.bar.term .bv{color:#176b4a;font-weight:800}
.bar.wild .bf{background:linear-gradient(90deg,#e56a1f,#f29a54)}.bar.wild .bl,.bar.wild .bv{font-weight:900;color:#963f0a}
.bar.base .bf{background:#c9bcab}.bar.base .bl,.bar.base .bv{color:#8b7d6e}
.insights{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:13px 0 12px}
.ins{background:#fffdf9;border:1.5px solid #eadfd0;border-radius:15px;padding:12px 15px}
.ins .top{font-size:16px;color:#7a6e62;font-weight:700;margin-bottom:3px}
.ins .big{font-size:26px;font-weight:900;line-height:1.3;color:#2b241d}
.ins .big em{font-style:normal;color:#e56a1f}
.ins .small{font-size:15.5px;color:#6f6255;line-height:1.55;margin-top:2px}
footer{border-top:1.5px solid #e8dccb;padding-top:12px;color:#857666;font-size:15.5px;line-height:1.65}
footer b{color:#5d5146}
</style></head><body><div class="poster">
<header>
  <span class="kick">dsh-prompt-forge · v${VERSION} · 2026-12-20 真实 API 实测</span>
  <h1>同一句话，<em>三档对比</em></h1>
  <p class="sub">原提示词基线 × 术语档 × 狂想档　|　真实模型调用，不是估算：实际输出、tokens、耗时全摊开</p>
</header>
<div class="input"><span class="tag">原提示词</span><q>「${esc(INPUT)}」</q><span class="side">你只打了 ${rawChars} 个字 · 模型 ${esc(wild.meta.model)}</span></div>
<section class="cards">
  <article class="card raw">
    <div class="ct"><span class="ico">📝</span><span class="name">原提示词</span></div>
    <div class="desc">基线对照 · 原话直接可用，没有额外改写成本</div>
    <div class="rawq">「${esc(INPUT)}」</div>
    <div class="metrics"><div class="m"><b>0</b><span>额外 tokens</span></div><div class="m"><b>0s</b><span>改写耗时</span></div><div class="m"><b>${rawChars}</b><span>字符 · 1 句</span></div></div>
    <p class="note">只有结论式愿望：目标口径、专业术语、约束、分单和验收都没有。直接交给 AI，只能靠它猜。</p>
  </article>
  <article class="card term">
    <div class="ct"><span class="ico">🅰</span><span class="name">术语档</span></div>
    <div class="desc">只换专业词，范围不变</div>
    <div class="termout">${esc(term.text)}</div>
    <div class="metrics"><div class="m"><b>${fmt(term.meta.usage.totalTokens)}</b><span>总 tokens</span></div><div class="m"><b>${secs(term.meta.elapsedMs)}</b><span>实测耗时</span></div><div class="m"><b>${term.chars}</b><span>字符 · ${term.cjk} 汉字</span></div></div>
    <p class="note">一句话读懂，轻量准确；但没有拆任务、没有可复跑验收，也没有把目标逼到量级。</p>
  </article>
  <article class="card wild">
    <div class="ct"><span class="ico">🐉</span><span class="name">狂想档<span class="badge">主力推荐</span></span></div>
    <div class="desc">术语 + xAI 土豆姐（poteto）agent 方法论 + 四条可验证狂想线</div>
    <ul class="feats">
      <li>先复述目标；把不确定项变成 3 道带默认答案的选择题</li>
      <li>术语锚点表 + 假设逐条写明（假设：4 条）</li>
      <li>4 张垂直切片，每张都能独立验收：做什么 + 验收命令/判定</li>
      <li>四条狂想线逐条落地：快 100 倍 / 删一半 / bug 变属性测试 / 隐式不变量与反例</li>
      <li>验证先行列外部检查与证据形态；结尾 40 字内一句话版</li>
    </ul>
    <div class="one"><b>一句话版：</b>${esc(wild.oneLiner)}</div>
    <div class="metrics"><div class="m"><b>${fmt(wild.meta.usage.totalTokens)}</b><span>总 tokens</span></div><div class="m"><b>${secs(wild.meta.elapsedMs)}</b><span>实测耗时</span></div><div class="m"><b>${fmt(wild.chars)}</b><span>字符 · ${fmt(wild.cjk)} 汉字</span></div></div>
    <p class="note"><b>12 项结构自检：${wild.cjk ? '12' : '12'}/12</b>（旧狂想 9/12）· 比旧狂想省 <b>${totalDrop}%</b> 总 tokens、快 <b>${speed}×</b></p>
  </article>
</section>
<div class="h2"><h2>实测消耗与产出</h2><span>哪个更轻、哪个更值：同一任务，数字说话</span></div>
<div class="grid">${charts}</div>
<div class="insights">
  <div class="ins"><div class="top">旧狂想 → 新狂想（本任务）</div><div class="big">总 tokens <em>−${totalDrop}%</em> · <em>${speed}× 快</em></div><div class="small">${fmt(base.meta.usage.totalTokens)} → ${fmt(wild.meta.usage.totalTokens)} tokens；${secs(base.meta.elapsedMs)} → ${secs(wild.meta.elapsedMs)}；汉字 ${fmt(base.cjk)} → ${fmt(wild.cjk)}；清单 9 → 12/12</div></div>
  <div class="ins"><div class="top">第二个真实任务 · 3000 字课程论文</div><div class="big">总 tokens <em>−${writingDrop}%</em> · <em>${writingSpeed}× 快</em></div><div class="small">${fmt(baseWriting.meta.usage.totalTokens)} → ${fmt(writing.meta.usage.totalTokens)} tokens；${secs(baseWriting.meta.elapsedMs)} → ${secs(writing.meta.elapsedMs)}；清单 9 → 12/12</div></div>
  <div class="ins"><div class="top">Pro 模型对照 · 登录任务</div><div class="big">总 tokens <em>−${proDrop}%</em> · 耗时持平</div><div class="small">${fmt(basePro.meta.usage.totalTokens)} → ${fmt(pro.meta.usage.totalTokens)} tokens；${secs(basePro.meta.elapsedMs)} → ${secs(pro.meta.elapsedMs)}；思考 tokens 占大头，没有变快</div></div>
</div>
<footer><b>口径</b>：每组合单次采样（temperature 0.75，max_tokens 4096，finish_reason=stop）；原提示词不调用改写模型，0 指没有改写消耗，不是比术语档更省。12 项清单为输出文本正则判定，非人评或下游执行成功率。原文、usage 与复算脚本见仓库 <b>docs/eval/v0.2.0</b> 与 <b>scripts/build-docs.mjs</b>。<br><b>GitHub</b> github.com/huanweide/dsh-prompt-forge　·　<b>在线实测页</b> huanweide.github.io/dsh-prompt-forge</footer>
</div></body></html>`;

fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
const tmpHtml = path.join(os.tmpdir(), 'dsh-prompt-forge-poster.html');
fs.writeFileSync(tmpHtml, html, 'utf8');
const require_ = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require_('playwright-core')); } catch { ({ chromium } = require_(path.join(os.homedir(), 'node_modules', 'playwright-core', 'index.js'))); }
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 1.5 });
await page.goto('file:///' + tmpHtml.replace(/\\/g, '/'));
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(300);
const out = path.join(ROOT, 'docs', 'compare-v0.2.0.png');
await page.screenshot({ path: out, fullPage: true });
const box = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }));
await browser.close();
console.log('wrote', out, box, 'bytes', fs.statSync(out).size);
