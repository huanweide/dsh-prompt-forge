#!/usr/bin/env node
// 根据 docs/lab/results.json 与各阶段 meta 生成下游实测页（纯静态，无依赖）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAB = path.join(ROOT, 'docs', 'lab');
const R = JSON.parse(fs.readFileSync(path.join(LAB, 'results.json'), 'utf8'));
const readMeta = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const exec = Object.fromEntries(['raw', 'term', 'wild'].map((id) => [id, readMeta(path.join(LAB, id + '.meta.json'))]));
const forgeTerm = readMeta(path.join(ROOT, 'docs', 'eval', 'v0.2.0', 'term.meta.json'));
const forgeWild = readMeta(path.join(ROOT, 'docs', 'eval', 'v0.2.0', 'wild.meta.json'));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtT = (ms) => (ms / 1000).toFixed(1) + 's';
const names = { baseline: '原始慢页', raw: '原提示词', term: '术语档', wild: '狂想档' };
const cost = (id) => {
  const e = exec[id], f = id === 'term' ? forgeTerm : id === 'wild' ? forgeWild : null;
  return { f, e, totalTokens: (f?.usage?.totalTokens || 0) + (e.usage?.totalTokens || 0), totalMs: (f?.elapsedMs || 0) + e.elapsedMs };
};
const costRows = ['raw', 'term', 'wild'].map((id) => {
  const c = cost(id), p = R.pages[id];
  return `<tr><td><b>${names[id]}</b></td><td>${c.f ? c.f.usage.totalTokens : 0}</td><td>${c.e.usage.totalTokens}</td><td><b>${c.totalTokens.toLocaleString()}</b></td><td>${fmtT(c.totalMs)}</td><td>${p.htmlBytes.toLocaleString()} B</td><td>${p.gzipBytes.toLocaleString()} B</td></tr>`;
}).join('');
const perfRows = ['baseline', 'raw', 'term', 'wild'].map((id) => {
  const p = R.pages[id], d = p.desktop.initial, f = p.desktop.flow, m = p.mobile;
  return `<tr><td><b>${names[id]}</b></td><td>${d.loadMs}</td><td>${d.fcpMs}</td><td>${d.lcpMs}</td><td>${d.tbtMs}</td><td>${d.cls}</td><td><b>${f.loginLatencyMs}</b></td><td>${f.wrongLatencyMs}</td><td>${m.loginSuccess ? '通过' : '失败'}</td><td>${m.overflowX.overflow ? '溢出' : '无溢出'}</td></tr>`;
}).join('');
const cell = (v) => `<td class="${v ? 'ok' : 'no'}">${v ? '✓' : '✗'}</td>`;
const qaRows = ['baseline', 'raw', 'term', 'wild'].map((id) => {
  const p = R.pages[id], d = p.desktop.flow, e = p.edges, m = p.mobile;
  return `<tr><td><b>${names[id]}</b></td>${cell(p.desktop.initial.ids)}${cell(d.wrongErrorShown)}${cell(d.loginSuccess)}${cell(d.rememberRestored)}${cell(m.loginSuccess)}${cell(!m.overflowX.overflow)}${cell(p.desktop.externalRequests.length === 0)}${cell(p.desktop.pageErrors.length === 0)}${cell(e.widgetsFail.ok)}${cell(e.configFail.ok)}<td>${e.tripleSubmit.calls.filter((x) => x === 'POST login').length}</td>${cell(!d.passwordPersisted)}</tr>`;
}).join('');
const cards = ['raw', 'term', 'wild'].map((id) => `<article class="demo"><div class="demo-head"><b>${names[id]}</b><span>${id}.html</span><a href="${id}.html" target="_blank" rel="noopener">新窗口打开 ↗</a></div><iframe title="${names[id]} 生成页面" data-src="${id}.html" loading="lazy"></iframe></article>`).join('');
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>下游实战 · dsh-prompt-forge</title><style>
:root{--ink:#18342c;--muted:#5e7a70;--green:#0f7a5a;--line:#dbe8e1;--paper:#fbfaf6;--red:#b23b2e;--amber:#b66a12}*{box-sizing:border-box}body{margin:0;background:#f3f6f0;color:var(--ink);font:15px/1.65 "Microsoft YaHei","PingFang SC",system-ui,sans-serif}main{max-width:1180px;margin:auto;padding:34px 22px 60px}a{color:var(--green)}h1{font-size:38px;line-height:1.2;margin:8px 0 12px;letter-spacing:-1px}h2{font-size:23px;margin:0 0 8px}h3{margin:0 0 8px}p{margin:6px 0}.kicker{font-size:13px;font-weight:800;letter-spacing:1px;color:var(--green)}.lead{color:var(--muted);max-width:880px}.verdict{margin:22px 0;padding:20px 24px;border-radius:18px;background:#fff7e8;border:1px solid #f0d6a5}.verdict strong{color:#99550a}.grid{display:grid;gap:14px;grid-template-columns:repeat(4,1fr);margin:18px 0}.tile{background:#fff;border:1px solid var(--line);border-radius:15px;padding:16px}.tile b{display:block;font-size:26px;line-height:1.2}.tile small{color:var(--muted)}section{background:#fff;border:1px solid var(--line);border-radius:20px;padding:22px 24px;margin:18px 0}.tablewrap{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:13.5px;white-space:nowrap}th,td{padding:9px 10px;border-bottom:1px solid var(--line);text-align:right}th:first-child,td:first-child{text-align:left}th{color:var(--muted);font-weight:700}td.ok{color:var(--green);font-weight:800}td.no{color:var(--red);font-weight:800}.demos{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:18px}.demo{background:#f7faf7;border:1px solid var(--line);border-radius:15px;overflow:hidden}.demo-head{display:flex;align-items:center;gap:8px;padding:10px 12px;font-size:13px}.demo-head span{color:var(--muted);font-family:monospace}.demo-head a{margin-left:auto;text-decoration:none;font-weight:700}.demo iframe{display:block;width:100%;aspect-ratio:1280/800;border:0;background:#e9f3ee}.note{font-size:13px;color:var(--muted)}code{background:#eef5f0;padding:2px 6px;border-radius:5px;font-size:13px}.topnav{display:flex;gap:14px;flex-wrap:wrap;margin-bottom:10px}.shots{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}.shots figure{margin:0}.shots img{width:100%;border-radius:10px;border:1px solid var(--line);display:block}.shots figcaption{font-size:12px;text-align:center;color:var(--muted)}@media(max-width:900px){.grid{grid-template-columns:repeat(2,1fr)}.demos{grid-template-columns:1fr}.shots{grid-template-columns:repeat(2,1fr)}h1{font-size:30px}section{padding:18px 16px}}
</style></head><body><main>
<div class="topnav"><a href="../">← 提示词锻炉</a><a href="login-baseline.html">查看原始慢页</a></div>
<div class="kicker">DOWNSTREAM LAB · 同模型 · 同基线 · 同验收脚本</div><h1>同模型做的三个登录页，<br>哪个真的更好？</h1>
<p class="lead">原提示词「帮我把这个登录页做快点」→ 术语档 / 狂想档，三份改写提示词分别交给同一个 <b>deepseek-ai/DeepSeek-V4.1-Flash</b> 执行；同一份慢登录页、同样的固定后端延迟、同样的 Chrome 4× CPU 节流验收。下面三份 HTML 都能直接操作。</p>
<div class="verdict"><b>实测结论（不替狂想吹）：</b>三份产物都把登录从 <b>${R.pages.baseline.desktop.flow.loginLatencyMs}ms</b> 降到约 <b>${R.pages.term.desktop.flow.loginLatencyMs}–${R.pages.wild.desktop.flow.loginLatencyMs}ms</b>，加速 2 倍多；但三者之间正常路径速度基本打平。<b>狂想档没有跑得更快，反而多花 1.78× tokens、2.0× 端到端时间</b>；它唯一多出来的实测价值是「<code>api/config</code> 挂掉时仍能登录」和广播式重复提交防护（后者原提示词产物也过了）。所以本页不把狂想列为默认推荐：简单优化任务用原提示词/术语档就够，狂想只在失败隔离这类正确性对你有价值时才值得。</div>
<div class="grid"><div class="tile"><small>原始慢页 · 登录</small><b>${R.pages.baseline.desktop.flow.loginLatencyMs} ms</b></div><div class="tile"><small>原提示词产物 · 登录</small><b>${R.pages.raw.desktop.flow.loginLatencyMs} ms</b></div><div class="tile"><small>术语档产物 · 登录</small><b>${R.pages.term.desktop.flow.loginLatencyMs} ms</b></div><div class="tile"><small>狂想档产物 · 登录</small><b>${R.pages.wild.desktop.flow.loginLatencyMs} ms</b></div></div>
<section><h2>① 真实 HTML，直接点开看</h2><p class="note">三个页面由同模型一次生成，未手工改代码；公共系统约束只固定了交付格式、DOM id、演示账号与不可改的后端接口。下面 iframe 用 Service Worker 提供同样的模拟后端（config 520ms / widgets 260ms / login 760ms）；新窗口打开也要先访问过本页让 SW 接管。演示账号 student@example.com / forge2026。</p><div class="demos">${cards}</div></section>
<section><h2>② 从一句话到可运行 HTML 的工程消耗</h2><p class="note">同一模型的一次执行；forge 列是改写提示词本身的消耗，exec 列是生成前端代码。时间包含模型思考与输出，不含本页人工测试。</p><div class="tablewrap"><table><thead><tr><th>档位</th><th>改写 tokens</th><th>执行 tokens</th><th>总 tokens</th><th>总耗时</th><th>HTML 原始</th><th>gzip</th></tr></thead><tbody>${costRows}</tbody></table></div><p class="note">狂想档总消耗 ${cost('wild').totalTokens.toLocaleString()} tokens / ${fmtT(cost('wild').totalMs)}，原提示词 ${cost('raw').totalTokens.toLocaleString()} tokens / ${fmtT(cost('raw').totalMs)}；倍率 ${(cost('wild').totalTokens / cost('raw').totalTokens).toFixed(2)}× / ${(cost('wild').totalMs / cost('raw').totalMs).toFixed(2)}×。</p></section>
<section><h2>③ 浏览器实测（Chrome ${esc(R.environment.chrome)}，CPU 4× 节流）</h2><div class="tablewrap"><table><thead><tr><th>页面</th><th>load / ms</th><th>FCP / ms</th><th>LCP / ms</th><th>TBT / ms</th><th>CLS</th><th>登录成功 / ms</th><th>错误密码提示 / ms</th><th>手机登录</th><th>390px 布局</th></tr></thead><tbody>${perfRows}</tbody></table></div><p class="note">结果取 <code>docs/lab/results.json</code> 的一次完整运行；本机实测会随负载抖动（同一产物复跑登录波动约 ±20ms、FCP 约 ±30ms），所以「三者打平」只说明没有稳定可见差距，不把几百 ms 的原始慢页差距归给任意一档。登录延迟是真实点击提交到成功视图出现的浏览器内时间，后端三接口延迟固定由验收脚本注入，前端不能改定时器钻空子。</p></section>
<section><h2>④ 不是看截图猜：自动验收逐项过</h2><div class="tablewrap"><table><thead><tr><th>页面</th><th>DOM 契约</th><th>错密提示</th><th>登录成功</th><th>记住我回填</th><th>手机登录</th><th>无横向溢出</th><th>零外部请求</th><th>零 JS 错误</th><th>widgets 500 仍可登</th><th>config 500 仍可登</th><th>连续触发 3 次→POST 数</th><th>不存密码</th></tr></thead><tbody>${qaRows}</tbody></table></div><p class="note">两处失败隔离用 Playwright 路由让对应接口返回 HTTP 500，其它接口正常。config 500：原始页/原提示词/术语产物均登录失败（✗）；狂想产物仍成功（✓）。三连提交用脚本同步派发三次 submit 事件，原始页与术语产物实际发了 3 个 POST，原提示词与狂想产物只发 1 个。</p></section>
<section><h2>⑤ 截图留档</h2><div class="shots">${['baseline', 'raw', 'term', 'wild'].map((id) => `<figure><a href="screens/${id}-desktop-initial.png"><img src="screens/${id}-desktop-initial.png" alt="${names[id]} 首屏截图" loading="lazy"></a><figcaption>${names[id]} · 1280×800 首屏</figcaption></figure>`).join('')}</div></section>
<section><h2>怎么复现</h2><p>在仓库根目录运行 <code>node scripts/eval-downstream.mjs</code>，会重新拉起本地静态服务 + 无头 Chrome，写入 <code>docs/lab/results.json</code> 与 <code>docs/lab/screens/*.png</code>。它不发 LLM API 请求，只测已保存的三个 HTML 与原始慢页；生成的 meta 在 <code>docs/lab/{raw,term,wild}.meta.json</code>。基线页与生成页全部是明文源码。</p></section>
<p class="note">dsh-prompt-forge · 下游实测页 · <a href="https://github.com/huanweide/dsh-prompt-forge">GitHub 源码</a></p>
</main><script>
(async()=>{try{if('serviceWorker' in navigator){await navigator.serviceWorker.register('mock-sw.js');await navigator.serviceWorker.ready;await new Promise(r=>setTimeout(r,250));}}catch(e){}document.querySelectorAll('iframe[data-src]').forEach(f=>{f.src=f.dataset.src;});})();
</script></body></html>`;
fs.writeFileSync(path.join(LAB, 'index.html'), html, 'utf8');
console.log('wrote docs/lab/index.html', html.length, 'chars');
