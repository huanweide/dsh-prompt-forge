/* 仅用于 GitHub Pages 上的静态演示：把同源的 api/* 请求变成固定延迟的模拟后端。
   与 scripts/eval-downstream.mjs 的 Playwright 路由保持同样的延迟与响应，页面源码不变。 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  let job = null;
  if (url.pathname.endsWith('/api/config')) job = (async () => { await sleep(520); return json({ locale: 'zh-CN', csrf: 'demo-csrf-token' }); })();
  else if (url.pathname.endsWith('/api/widgets')) job = (async () => { await sleep(260); return json({ ok: true }); })();
  else if (url.pathname.endsWith('/api/login')) job = (async () => {
    let body = {}; try { body = await event.request.clone().json(); } catch {}
    await sleep(760);
    const ok = String(body.email || '').trim().toLowerCase() === 'student@example.com' && body.password === 'forge2026';
    return ok ? json({ ok: true, user: { name: '林同学', token: 'demo-session' } }) : json({ message: '邮箱或密码不正确' }, 401);
  })();
  if (job) event.respondWith(job);
});
