#!/usr/bin/env node
/**
 * eval-downstream.mjs —— 同一模型执行同一任务的落地实测
 * 对象：docs/lab/login-baseline.html 以及由原提示词 / 术语档 / 狂想档分别让 Flash 改写的三个页面。
 * 方法：本机 HTTP 静态服务 + 真实 Chrome（Playwright Core），CDP CPU 4× 节流，量首屏/长任务/CLS，
 *      再真的填邮箱密码点击登录，验错误密码提示、成功、记住我、刷新回填、手机 390px 溢出。
 * 用法：node scripts/eval-downstream.mjs   （需要本机 Chrome + playwright-core；不发任何 API 请求）
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAB = path.join(ROOT, 'docs', 'lab');
const SCREENS = path.join(LAB, 'screens');
fs.mkdirSync(SCREENS, { recursive: true });
const require_ = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require_('playwright-core')); } catch { ({ chromium } = require_(path.join(os.homedir(), 'node_modules', 'playwright-core', 'index.js'))); }
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const ids = ['baseline', 'raw', 'term', 'wild'];
const files = { baseline: 'login-baseline.html', raw: 'raw.html', term: 'term.html', wild: 'wild.html' };
const MIME = { '.html': 'text/html; charset=utf-8', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  let p = decodeURIComponent(u.pathname);
  if (p === '/') p = '/docs/index.html';
  const file = path.resolve(ROOT, '.' + p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const OBSERVER = `(() => {
  const P = { lcp: 0, cls: 0, longTasks: [], lcpSize: 0 };
  window.__labPerf = P;
  try { new PerformanceObserver((list) => { for (const e of list.getEntries()) { if (e.startTime >= P.lcp) { P.lcp = e.startTime; P.lcpSize = e.size || 0; } } }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch (e) {}
  try { new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) P.cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch (e) {}
  try { new PerformanceObserver((list) => { for (const e of list.getEntries()) P.longTasks.push({ start: Math.round(e.startTime), duration: Math.round(e.duration) }); }).observe({ type: 'longtask', buffered: true }); } catch (e) {}
})();`;

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const results = { measuredAt: new Date().toISOString(), environment: { chrome: browser.version(), cpuThrottle: 4, viewportDesktop: '1280x800', viewportMobile: '390x844', server: 'local http, no external network' }, pages: {} };

async function prepare(viewport, faults = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.addInitScript(OBSERVER);
  const external = [], pageErrors = [], consoleErrors = [], apiCalls = [];
  page.on('pageerror', (e) => pageErrors.push(String(e.message || e)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  await page.route('**/*', async (route) => {
    const req = route.request(); const u = req.url(); const pathname = new URL(u).pathname;
    if (pathname.endsWith('/api/config')) { apiCalls.push('GET config'); await sleep(520); return faults.configFail ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: '配置服务不可用' }) }) : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ locale: 'zh-CN', csrf: 'demo-csrf-token' }) }); }
    if (pathname.endsWith('/api/widgets')) { apiCalls.push('GET widgets'); await sleep(260); return faults.widgetsFail ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: '组件服务不可用' }) }) : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) }); }
    if (pathname.endsWith('/api/login')) {
      apiCalls.push('POST login'); await sleep(760);
      let body = {}; try { body = req.postDataJSON() || {}; } catch {}
      const ok = String(body.email || '').trim().toLowerCase() === 'student@example.com' && body.password === 'forge2026';
      return route.fulfill({ status: ok ? 200 : 401, contentType: 'application/json', body: JSON.stringify(ok ? { ok: true, user: { name: '林同学', token: 'demo-session' } } : { message: '邮箱或密码不正确' }) });
    }
    if (u.startsWith(BASE) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
    external.push(u); return route.abort();
  });
  return { ctx, page, cdp, external, pageErrors, consoleErrors, apiCalls };
}
async function perfSnapshot(page, cdp) {
  const p = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0] || {};
    const paints = performance.getEntriesByType('paint');
    const fcp = (paints.find((x) => x.name === 'first-contentful-paint') || {}).startTime ?? null;
    const P = window.__labPerf || { lcp: 0, cls: 0, longTasks: [] };
    const longTotal = P.longTasks.reduce((a, t) => a + t.duration, 0);
    const tbt = P.longTasks.reduce((a, t) => a + Math.max(0, t.duration - 50), 0);
    return {
      domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd || 0), loadMs: Math.round(nav.loadEventEnd || 0),
      fcpMs: fcp == null ? null : Math.round(fcp), lcpMs: Math.round(P.lcp || 0), cls: Math.round(P.cls * 10000) / 10000,
      longTasks: P.longTasks.length, longTaskTotalMs: Math.round(longTotal), tbtMs: Math.round(tbt), maxLongTaskMs: P.longTasks.reduce((a, t) => Math.max(a, t.duration), 0),
      domNodes: document.getElementsByTagName('*').length, scripts: document.scripts.length,
      stylesheets: document.querySelectorAll('style,link[rel=stylesheet]').length, iframes: document.querySelectorAll('iframe').length,
      canvas: document.querySelectorAll('canvas').length, svg: document.querySelectorAll('svg').length, img: document.querySelectorAll('img').length,
      title: document.title, bodyTextLen: (document.body?.innerText || '').length,
      ids: ['login-form','email','password','remember','submit-btn','message','forgot','form-wrap','success'].every((id) => !!document.getElementById(id)),
    };
  });
  const { metrics } = await cdp.send('Performance.getMetrics');
  const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
  p.jsHeapKB = Math.round((m.JSHeapUsedSize || 0) / 1024);
  p.layoutCount = Math.round(m.LayoutCount || 0); p.recalcStyleCount = Math.round(m.RecalcStyleCount || 0); p.nodesMetric = Math.round(m.Nodes || 0);
  return p;
}

async function loginFlow(page) {
  const out = {};
  // 错误密码路径
  await page.fill('#email', 'student@example.com');
  await page.fill('#password', 'wrong-password');
  const wrong = await page.evaluate(() => new Promise((resolve) => {
    const t0 = performance.now(), m = document.querySelector('#message');
    let obs, timer;
    const finish = (r) => { clearTimeout(timer); obs.disconnect(); resolve(r); };
    const check = () => { if (m && /不正确|错误|失败/.test(m.textContent || '')) finish({ ok: true, ms: Math.round(performance.now() - t0), text: (m.textContent || '').trim() }); };
    obs = new MutationObserver(check); obs.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    document.querySelector('#submit-btn').click(); check();
    timer = setTimeout(() => finish({ ok: false, ms: null, text: (m?.textContent || '').trim() }), 7000);
  }));
  out.wrongErrorShown = wrong.ok; out.wrongLatencyMs = wrong.ms; out.wrongMessage = wrong.text;
  await page.waitForFunction(() => { const b = document.querySelector('#submit-btn'); return b && !b.disabled; }, null, { timeout: 3000 }).catch(() => {});
  // 成功路径 + 记住我
  await page.check('#remember').catch(() => {});
  await page.fill('#email', 'student@example.com');
  await page.fill('#password', 'forge2026');
  const success = await page.evaluate(() => new Promise((resolve) => {
    const t0 = performance.now(), s = document.querySelector('#success'), w = document.querySelector('#form-wrap');
    let obs, timer;
    const finish = (r) => { clearTimeout(timer); obs.disconnect(); resolve(r); };
    const shown = (el) => { if (!el) return false; const st = getComputedStyle(el); return st.display !== 'none' && st.visibility !== 'hidden' && el.getBoundingClientRect().height > 0; };
    const check = () => { if (shown(s) && !shown(w) && /登录成功/.test(document.body.innerText)) finish({ ok: true, ms: Math.round(performance.now() - t0) }); };
    obs = new MutationObserver(check); obs.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    document.querySelector('#submit-btn').click(); check();
    timer = setTimeout(() => finish({ ok: false, ms: null }), 9000);
  }));
  out.loginSuccess = success.ok; out.loginLatencyMs = success.ms;
  out.successText = (await page.locator('#success').innerText().catch(() => '')) || '';
  out.apiCalls = page.__apiCalls || [];
  out.passwordPersisted = await page.evaluate(() => { try { return [...Object.values(localStorage), ...Object.values(sessionStorage)].some((v) => String(v).includes('forge2026')); } catch { return false; } });
  out.rememberStored = await page.evaluate(() => { try { return Object.values(localStorage).includes('student@example.com'); } catch { return false; } });
  // 刷新后回填
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(300);
  out.rememberPrefill = await page.evaluate(() => { const e = document.querySelector('#email'); const r = document.querySelector('#remember'); return { email: e ? e.value : '', checked: !!(r && r.checked) }; });
  out.rememberRestored = out.rememberPrefill.email === 'student@example.com' && out.rememberPrefill.checked === true;
  return out;
}

async function edgeCase(file, faults) {
  const { ctx, page, apiCalls } = await prepare({ width: 1280, height: 800 }, faults);
  await page.goto(`${BASE}/docs/lab/${file}`, { waitUntil: 'load' });
  await page.waitForTimeout(900);
  await page.fill('#email', 'student@example.com'); await page.fill('#password', 'forge2026');
  const result = await page.evaluate((isDouble) => new Promise((resolve) => {
    const t0 = performance.now(), s = document.querySelector('#success'), w = document.querySelector('#form-wrap'), form = document.querySelector('#login-form');
    let obs, timer;
    const finish = (r) => { clearTimeout(timer); obs.disconnect(); resolve(r); };
    const shown = (el) => { if (!el) return false; const st = getComputedStyle(el); return st.display !== 'none' && st.visibility !== 'hidden' && el.getBoundingClientRect().height > 0; };
    const check = () => { if (shown(s) && !shown(w)) finish({ ok: true, ms: Math.round(performance.now() - t0) }); };
    obs = new MutationObserver(check); obs.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    if (isDouble) {
      // 模拟回车/脚本在请求飞行中连续触发提交流程三次
      for (let i = 0; i < 3; i++) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    } else { document.querySelector('#submit-btn').click(); }
    check();
    timer = setTimeout(() => finish({ ok: false, ms: null, message: (document.querySelector('#message')?.textContent || '').trim() }), 5000);
  }), !!faults?.doubleSubmit);
  await page.waitForTimeout(100);
  result.calls = apiCalls.slice();
  await ctx.close();
  return result;
}

for (const id of ids) {
  const file = path.join(LAB, files[id]);
  if (!fs.existsSync(file)) continue;
  const htmlBytes = fs.statSync(file).size;
  const gzipBytes = zlib.gzipSync(fs.readFileSync(file), { level: 9 }).length;
  const R = { file: files[id], htmlBytes, gzipBytes, desktop: {}, mobile: {} };
  // ---------- 桌面 1280×800 ----------
  {
    const { ctx, page, cdp, external, pageErrors, consoleErrors, apiCalls } = await prepare({ width: 1280, height: 800 });
    page.__apiCalls = apiCalls;
    await page.goto(`${BASE}/docs/lab/${files[id]}`, { waitUntil: 'load' });
    await page.waitForTimeout(1200);
    R.desktop.initial = await perfSnapshot(page, cdp);
    await page.screenshot({ path: path.join(SCREENS, `${id}-desktop-initial.png`) });
    R.desktop.flow = await loginFlow(page);
    R.desktop.finalScreenshot = path.join('docs', 'lab', 'screens', `${id}-desktop-initial.png`).replace(/\\/g, '/');
    R.desktop.afterLogin = await perfSnapshot(page, cdp);
    await page.screenshot({ path: path.join(SCREENS, `${id}-desktop-after.png`) });
    R.desktop.externalRequests = external; R.desktop.pageErrors = pageErrors; R.desktop.consoleErrors = consoleErrors;
    R.desktop.apiCalls = apiCalls;
    await ctx.close();
  }
  // ---------- 手机 390×844 ----------
  {
    const { ctx, page, cdp, external, pageErrors, consoleErrors, apiCalls } = await prepare({ width: 390, height: 844 });
    page.__apiCalls = apiCalls;
    await page.goto(`${BASE}/docs/lab/${files[id]}`, { waitUntil: 'load' });
    await page.waitForTimeout(1000);
    R.mobile.initial = await perfSnapshot(page, cdp);
    R.mobile.overflowX = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 }));
    R.mobile.controlsInViewport = await page.evaluate(() => { const out = {}; for (const id of ['email','password','submit-btn']) { const el = document.getElementById(id); const r = el ? el.getBoundingClientRect() : null; out[id] = !!r && r.width > 0 && r.left >= 0 && r.right <= window.innerWidth + 1; } return out; });
    await page.screenshot({ path: path.join(SCREENS, `${id}-mobile.png`), fullPage: false });
    // 手机只验正确登录
    await page.fill('#email', 'student@example.com'); await page.fill('#password', 'forge2026');
    const t0 = Date.now(); await page.click('#submit-btn');
    try { await page.waitForFunction(() => { const s = document.querySelector('#success'); const w = document.querySelector('#form-wrap'); return s && w && getComputedStyle(s).display !== 'none' && getComputedStyle(w).display === 'none'; }, null, { timeout: 9000 }); R.mobile.loginSuccess = true; R.mobile.loginLatencyMs = Date.now() - t0; } catch { R.mobile.loginSuccess = false; R.mobile.loginLatencyMs = null; }
    await page.screenshot({ path: path.join(SCREENS, `${id}-mobile-after.png`) });
    R.mobile.externalRequests = external; R.mobile.pageErrors = pageErrors; R.mobile.consoleErrors = consoleErrors;
    R.mobile.apiCalls = apiCalls;
    await ctx.close();
  }
  results.pages[id] = R;
  R.edges = {
    widgetsFail: await edgeCase(files[id], { widgetsFail: true }),
    configFail: await edgeCase(files[id], { configFail: true }),
    tripleSubmit: await edgeCase(files[id], { doubleSubmit: true }),
  };
  console.log(`${id.padEnd(8)} load ${R.desktop.initial.loadMs}ms  FCP ${R.desktop.initial.fcpMs}ms  LCP ${R.desktop.initial.lcpMs}ms  TBT ${R.desktop.initial.tbtMs}ms  CLS ${R.desktop.initial.cls}  login ${R.desktop.flow.loginLatencyMs}ms  wrong ${R.desktop.flow.wrongLatencyMs}ms  remember ${R.desktop.flow.rememberRestored}  mobile ${R.mobile.loginSuccess}/${R.mobile.overflowX.overflow}`);
  console.log(`         widgets500 ${R.edges.widgetsFail.ok}  config500 ${R.edges.configFail.ok}  tripleSubmit ${R.edges.tripleSubmit.ok} POST×${R.edges.tripleSubmit.calls.filter((x) => x === 'POST login').length}  passwordPersisted ${R.desktop.flow.passwordPersisted}`);
}
fs.writeFileSync(path.join(LAB, 'results.json'), JSON.stringify(results, null, 2) + '\n', 'utf8');
console.log('wrote docs/lab/results.json');
await browser.close();
server.close();
