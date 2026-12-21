/**
 * 真 Electron 端到端验收（不 mock 窗口、热键、剪贴板）。
 * 唯一替身是模型上游：本地 mock 的 OpenAI-compatible 端点返回固定正文并记录请求。
 * 走通：隐藏窗口 → 系统级全局热键唤起 → 剪贴板带入原话 → 术语/增强 → 结果写回剪贴板 → 撤销回原输入。
 */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SHOTS = path.join(ROOT, 'docs', 'screenshots')
const RUN_DIR = path.join(ROOT, '.e2e-runs', `run-${Date.now()}`)
const HOTKEY = 'Ctrl+Alt+F9'
const ORIGINAL = '  帮我把这个登录页做快点\n第二行也要保留：🚀 登录不卡。\t'
const TYPED = ' 直接手打的原话：整理发布说明\n不要漏掉兼容性。  '
const API_SOURCE = '  通过外部 HTTP 调用的原话，首尾空白也要原样传给模型。  '
const TERM_RESULT = '## 可能的问题\n原话只指向一个问题：让登录页更快。\n\n## 术语表\n1. **首屏加载耗时** —— 登录页第一次可见所需的时间。\n\n## 用新术语重写\n请优化登录页的首屏加载耗时。'
const WILD_RESULT = '## 任务\n把登录页首屏加载耗时降下来。\n\n## 交付\n1. 给出可复现的前后测量。\n2. 不改变登录功能。'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const log = (line) => process.stdout.write(`[e2e] ${line}\n`)

const requests = []
const server = http.createServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  if (req.method !== 'POST' || req.url !== '/v1/chat/completions') { res.writeHead(404); res.end(); return }
  let body
  try { body = JSON.parse(raw) } catch { res.writeHead(400); res.end(); return }
  const system = body.messages?.find((m) => m.role === 'system')?.content || ''
  const user = body.messages?.filter((m) => m.role === 'user').at(-1)?.content || ''
  // 复用插件 lib/index.js 的 SYSTEMS：术语档=克制的提示词精修器，增强档=克制的提示词增强器。
  const isTerm = system.includes('提示词精修器')
  requests.push({ body, isTerm, user })
  await sleep(isTerm ? 850 : 650)
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({
    model: 'mock-e2e-model', choices: [{ message: { content: isTerm ? TERM_RESULT : WILD_RESULT }, finish_reason: 'stop' }],
    usage: { prompt_tokens: isTerm ? 620 : 740, completion_tokens: isTerm ? 310 : 360, total_tokens: isTerm ? 930 : 1100 },
  }))
})
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
const mockUrl = `http://127.0.0.1:${server.address().port}/v1`
const apiPort = await new Promise((resolve, reject) => {
  const probe = net.createServer()
  probe.once('error', reject)
  probe.listen(0, '127.0.0.1', () => { const port = probe.address().port; probe.close(() => resolve(port)) })
})

const launchEnv = { ...process.env }
delete launchEnv.ELECTRON_RUN_AS_NODE
for (const key of ['PROMPT_FORGE_BASE_URL', 'PROMPT_FORGE_MODEL', 'PROMPT_FORGE_API_PORT', 'PROMPT_FORGE_HOTKEY', 'PROMPT_FORGE_REASONING_EFFORT']) delete launchEnv[key]
Object.assign(launchEnv, {
  PROMPT_FORGE_DATA_DIR: RUN_DIR, PROMPT_FORGE_API_KEY: 'sk-local-e2e-placeholder', PROMPT_FORGE_TIMEOUT_MS: '12000', ELECTRON_ENABLE_LOGGING: '1',
})
fs.mkdirSync(SHOTS, { recursive: true })
fs.mkdirSync(RUN_DIR, { recursive: true })
// 热键、模型与端口走应用的磁盘设置（不锁环境变量），这样设置页的“自定义热键”也能在 E2E 里真保存生效。
fs.writeFileSync(path.join(RUN_DIR, 'settings.json'), JSON.stringify({ baseUrl: mockUrl, model: 'mock-e2e-model', reasoningEffort: 'none', hotkey: HOTKEY, apiPort, timeoutMs: 12000 }, null, 2) + '\n', 'utf8')
let app
let page
let bootPage = null
let originalClipboard
let failed = false
const rendererErrors = []

async function getState() { return (await page.evaluate(() => window.forge.getState())).state }
async function bindPanelPage() {
  const found = await waitFor('主面板页面就绪', async () => {
    for (const candidate of await app.windows()) {
      const title = await candidate.title().catch(() => '')
      if (title.includes('Prompt Forge') && !title.includes('悬浮球') && candidate !== bootPage) return candidate
    }
    return null
  }, 8000)
  page = found
  page.on('pageerror', (error) => rendererErrors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') rendererErrors.push(message.text()) })
  await page.waitForLoadState('domcontentloaded')
  return page
}
async function getMain() {
  return app.evaluate(async ({ clipboard, BrowserWindow, globalShortcut }) => {
    const alive = BrowserWindow.getAllWindows().filter((item) => !item.isDestroyed())
    const orb = alive.find((item) => item.getTitle().includes('悬浮球')) || null
    const w = alive.find((item) => item !== orb && item.isVisible() && item.getTitle().includes('Prompt Forge')) || null
    return { clipboard: await clipboard.readText(), visible: !!w?.isVisible(), focused: !!w?.isFocused(), onTop: !!w?.isAlwaysOnTop(), bounds: w?.getBounds() || null, orbVisible: !!orb?.isVisible(), orbTop: !!orb?.isAlwaysOnTop(), orbBounds: orb?.getBounds() || null, hotkeyRegistered: globalShortcut.isRegistered('Ctrl+Alt+F9'), newHotkeyRegistered: globalShortcut.isRegistered('Ctrl+Alt+F10'), title: w?.getTitle() || '', windows: alive.map((item) => ({ title: item.getTitle(), bounds: item.getBounds(), visible: item.isVisible() })) }
  })
}
async function writeClipboard(text) { await app.evaluate(async ({ clipboard }, value) => { await clipboard.writeText(value) }, text) }
async function getWin32State(kind = 'main') {
  try {
  const hex = await app.evaluate(({ BrowserWindow }, which) => {
    const alive = BrowserWindow.getAllWindows().filter((item) => !item.isDestroyed())
    const orb = alive.find((item) => item.getTitle().includes('悬浮球'))
    const target = which === 'orb' ? orb : alive.find((item) => item !== orb && item.isVisible() && item.getTitle().includes('Prompt Forge'))
    return target ? target.getNativeWindowHandle().toString('hex') : ''
  }, kind)
  if (!hex) return { topmost: null, foreground: null, error: 'window-not-found' }
  const bytes = Buffer.from(hex, 'hex')
  let hwnd = 0n
  for (let i = bytes.length - 1; i >= 0; i--) hwnd = (hwnd << 8n) + BigInt(bytes[i])
  const script = [
    'Add-Type -TypeDefinition \'using System; using System.Runtime.InteropServices; public class PFWin { [DllImport("user32.dll", EntryPoint="GetWindowLongPtrW")] public static extern IntPtr GetWindowLongPtr(IntPtr h, int i); [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); }\'',
    `$h=[IntPtr]::new(${hwnd.toString()})`,
    '$style=[PFWin]::GetWindowLongPtr($h,-20).ToInt64()',
    `$fg=[PFWin]::GetForegroundWindow().ToInt64()`,
    '"TOPMOST=" + (($style -band 8) -ne 0) + ";FOREGROUND=" + ($fg -eq $h.ToInt64())',
  ].join('; ')
  const result = spawnSync('powershell.exe', ['-NoProfile', '-STA', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 8000 })
  if (result.status !== 0) return { topmost: null, foreground: null, error: result.stderr || result.stdout }
  return { topmost: /TOPMOST=True/.test(result.stdout), foreground: /FOREGROUND=True/.test(result.stdout) }
  } catch (error) { return { topmost: null, foreground: null, error: String(error?.message || error) } }
}
async function waitFor(label, fn, timeoutMs = 10000) {
  const started = Date.now()
  let last
  while (Date.now() - started < timeoutMs) {
    try { last = await fn(); if (last) return last } catch (error) { last = error }
    await sleep(60)
  }
  throw new Error(`等待超时：${label}；最后状态=${String(last?.message || last)}`)
}
async function waitState(label, predicate, timeoutMs) {
  try {
    return await waitFor(label, async () => { const current = await getState(); return predicate(current) ? current : null }, timeoutMs)
  } catch (error) {
    try { log(`等待失败时的会话态：${JSON.stringify(await getState())}；模型请求数=${requests.length}`) } catch { /* ignore */ }
    throw error
  }
}
async function sendSystemHotkey(spec = '^%{F9}') {
  // 用 Windows 系统输入注入真实按键，而不是直接调用渲染层 click：验证 RegisterHotKey 回调。
  const script = `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${spec}')`
  const result = await new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-Command', script], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
    let stderr = ''
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('error', reject)
    child.on('exit', (code) => resolve({ code, stderr }))
  })
  if (result.code !== 0) throw new Error(`系统热键注入失败：${result.stderr}`)
}

try {
  const packagedExe = process.env.PF_E2E_EXE ? path.resolve(process.env.PF_E2E_EXE) : ''
  if (packagedExe && !fs.existsSync(packagedExe)) throw new Error(`PF_E2E_EXE 指向的成品不存在：${packagedExe}`)
  app = await electron.launch({
    executablePath: packagedExe || path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe'),
    args: packagedExe ? ['--no-sandbox'] : ['--no-sandbox', ROOT], env: launchEnv, timeout: 30000,
  })
  page = await app.firstWindow({ timeout: 20000 })
  bootPage = page
  const orbPage = await waitFor('悬浮球窗口就绪', async () => {
    for (const candidate of await app.windows()) {
      const title = await candidate.title().catch(() => '')
      if (title.includes('悬浮球')) return candidate
    }
    return null
  }, 12000)
  page.on('pageerror', (error) => rendererErrors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') rendererErrors.push(message.text()) })
  await page.waitForLoadState('domcontentloaded')
  originalClipboard = await app.evaluate(({ clipboard }) => clipboard.readText())

  const runtime = (await page.evaluate(() => window.forge.getRuntime())).runtime
  assert.equal(runtime.version, '0.5.1')
  assert.equal(runtime.hotkey, HOTKEY)
  assert.equal(runtime.hotkeyOk, true, '全局热键必须注册成功')
  assert.equal(runtime.api.ok, true)
  assert.match(runtime.api.url, /^http:\/\/127\.0\.0\.1:\d+$/)
  assert.equal(runtime.apiKeyConfigured, true)
  log(`启动成功（${packagedExe ? `打包成品 ${path.basename(packagedExe)}` : '开发态 Electron'}）：热键 ${runtime.hotkey} 已注册；本地接口 ${runtime.api.url}`)
  await waitFor('启动后只显示悬浮球，主面板等待唤起', async () => { const m = await getMain(); return !m.visible && m.orbVisible }, 6000)
  await waitFor('悬浮球获得系统级 TOPMOST 样式', async () => (await getWin32State('orb')).topmost === true, 5000)
  log('启动：橙色小圆球常驻置顶，主面板隐藏等待唤起')
  await orbPage.screenshot({ path: path.join(SHOTS, '00-orb.png') })
  const orbHome = (await getMain()).orbBounds
  assert.ok(orbHome.width >= 36 && orbHome.width <= 42 && orbHome.height >= 36 && orbHome.height <= 42, `悬浮球应缩到约 38×38：${JSON.stringify(orbHome)}`)

  // ①-A 直接单击悬浮球即可展开。
  await orbPage.click('#orb')
  await waitFor('单击悬浮球展开主面板', async () => { const m = await getMain(); return m.visible && !m.orbVisible }, 6000)
  await bindPanelPage()
  const unfold = await page.evaluate(() => {
    const el = document.querySelector('#app')
    return { animations: el.getAnimations().map((a) => ({ name: a.animationName, duration: a.effect.getTiming().duration })), origin: getComputedStyle(el).transformOrigin }
  })
  assert.ok(unfold.animations.some((a) => a.name === 'forge-unfold' && a.duration === 420), `应从悬浮球锚点徐徐展开：${JSON.stringify(unfold)}`)
  const openedFromOrb = await getMain()
  assert.ok(openedFromOrb.bounds.width >= 318 && openedFromOrb.bounds.width <= 324 && openedFromOrb.bounds.height >= 393 && openedFromOrb.bounds.height <= 399, `面板应缩到约 320×395：${JSON.stringify(openedFromOrb.bounds)}`)
  const orbCenterX = orbHome.x + orbHome.width / 2
  const orbCenterY = orbHome.y + orbHome.height / 2
  assert.ok(openedFromOrb.bounds.x <= orbCenterX && orbCenterX <= openedFromOrb.bounds.x + openedFromOrb.bounds.width, '面板横向应锚在悬浮球位置')
  assert.ok(openedFromOrb.bounds.y <= orbCenterY && orbCenterY <= openedFromOrb.bounds.y + openedFromOrb.bounds.height, '面板纵向应锚在悬浮球位置')
  await waitFor('单击展开的主面板获得系统级 TOPMOST 样式', async () => (await getWin32State('main')).topmost === true, 5000)
  log('①-A 单击悬浮球 → 从球心锚点 420ms 徐徐展开置顶面板、悬浮球原位藏起')

  // 清空启动时可能从用户剪贴板自动带入的草稿，再布置验收现场。
  await page.evaluate(() => window.forge.setDraft(''))
  await writeClipboard(ORIGINAL)
  const originalBaseline = (await getMain()).clipboard
  assert.equal(originalBaseline, ORIGINAL, '剪贴板应逐字保留原话（含首尾空格、换行、emoji、制表符）')
  await page.evaluate(() => window.forge.hide())
  const fold = await page.evaluate(() => {
    const el = document.querySelector('#app')
    return el.getAnimations().map((a) => ({ name: a.animationName, duration: a.effect.getTiming().duration }))
  })
  assert.ok(fold.some((a) => a.name === 'forge-fold' && a.duration === 280), `收起应沿锚点折回：${JSON.stringify(fold)}`)
  await waitFor('面板隐藏，悬浮球恢复显示', async () => { const m = await getMain(); return !m.visible && m.orbVisible })
  const orbReturned = (await getMain()).orbBounds
  assert.deepEqual(orbReturned, orbHome, '收起后悬浮球必须回到原位置，不能被面板移动')
  assert.equal((await getMain()).hotkeyRegistered, true)

  // ① 系统级热键唤起（此时应用不在前台）
  await sendSystemHotkey()
  await waitFor('热键唤起置顶悬浮窗', async () => { const m = await getMain(); return m.visible && !m.orbVisible }, 6000)
  await bindPanelPage()
  const openedByHotkey = await getMain()
  assert.ok(openedByHotkey.bounds.x <= orbCenterX && orbCenterX <= openedByHotkey.bounds.x + openedByHotkey.bounds.width, '热键唤起也必须从悬浮球位置展开')
  assert.ok(openedByHotkey.bounds.y <= orbCenterY && orbCenterY <= openedByHotkey.bounds.y + openedByHotkey.bounds.height, '热键唤起也必须从悬浮球位置展开')
  await waitFor('热键唤起的悬浮窗获得系统级 TOPMOST 样式', async () => (await getWin32State('main')).topmost === true, 5000)
  const afterWake = await waitState('剪贴板原话带入草稿', (s) => s.draft === ORIGINAL && !s.busy)
  assert.equal(await page.inputValue('#sourceInput'), ORIGINAL, '输入框必须显示逐字原话')
  assert.equal(afterWake.versions.length, 0)
  assert.equal((await getMain()).clipboard, originalBaseline, '唤起本身不写剪贴板')
  log('① 应用隐藏后，系统热键成功唤起置顶窗；剪贴板原话逐字进入输入框')
  await page.screenshot({ path: path.join(SHOTS, '01-hotkey-original.png') })

  // ② 选术语档：生成期间草稿/剪贴板都不丢，完成后结果写回剪贴板。
  await page.click('#termBtn')
  await waitFor('进入术语档生成中', async () => { const s = await getState(); return s.busy && s.activeRun?.level === 'term' })
  assert.equal((await page.inputValue('#sourceInput')), ORIGINAL, '生成中不得清空或改写原输入')
  assert.equal((await getMain()).clipboard, originalBaseline, '生成完成前剪贴板仍保留原输入')
  await page.screenshot({ path: path.join(SHOTS, '02-term-busy.png') })
  const termDone = await waitState('术语档结果落入会话', (s) => !s.busy && s.versions.length === 1 && s.resultText === TERM_RESULT)
  assert.equal(termDone.draft, ORIGINAL)
  assert.equal(termDone.hasOriginal, true, '主进程保留原输入基线')
  assert.equal(termDone.versions[0].levelLabel, '术语')
  assert.equal(await page.inputValue('#sourceInput'), ORIGINAL)
  assert.equal((await getMain()).clipboard, TERM_RESULT, '术语结果必须逐字写回系统剪贴板')
  assert.equal(await page.locator('#resultText').textContent(), TERM_RESULT)
  assert.match(await page.locator('#clipboardChip').getAttribute('class'), /\bok\b/)
  const termRequest = requests.at(-1)
  assert.equal(termRequest.isTerm, true)
  assert.ok(termRequest.body.messages[0].content.includes('土豆姐') && termRequest.body.messages[0].content.includes('poteto'))
  assert.ok(termRequest.user.includes(ORIGINAL), '模型收到的用户原话必须保留首尾空白')
  assert.equal(termRequest.body.model, 'mock-e2e-model')
  assert.equal(termRequest.body.reasoning_effort, 'none')
  assert.equal(termRequest.body.max_tokens > 0, true)
  const layout = await page.evaluate(() => {
    const content = document.querySelector('.content')
    const undo = document.getElementById('undoBtn').getBoundingClientRect()
    return { scrollHeight: content.scrollHeight, clientHeight: content.clientHeight, undoBottom: undo.bottom, undoTop: undo.top, viewport: window.innerHeight }
  })
  assert.ok(layout.scrollHeight <= layout.clientHeight + 2, `结果展示不应把整窗撑出滚动条：${JSON.stringify(layout)}`)
  assert.ok(layout.undoTop >= 0 && layout.undoBottom <= layout.viewport, `回退按钮必须留在窗口可见范围内：${JSON.stringify(layout)}`)
  log(`② 点「术语」→ api /v1/rewrite 链路实测：${termRequest.body.messages[0].content.length} 字系统提示，裁剪前原话完整；结果入剪贴板`)
  await page.screenshot({ path: path.join(SHOTS, '03-term-result.png') })

  // ③ 回退：剪贴板从结果恢复上一版（原输入），草稿仍是原输入。
  await page.click('#undoBtn')
  const undone = await waitState('回退到原输入', (s) => !s.busy && s.cursor === -1 && s.displayKind === 'original')
  assert.equal(undone.resultText, ORIGINAL)
  assert.equal(undone.draft, ORIGINAL)
  assert.equal(undone.versions.length, 1, '撤销只移动时间线游标，不销毁历史结果')
  assert.equal(undone.canRedo, true)
  assert.equal(await page.inputValue('#sourceInput'), ORIGINAL)
  assert.equal((await getMain()).clipboard, originalBaseline, '回退后系统剪贴板必须是原输入，逐字一致')
  assert.match(await page.locator('#clipboardChip').getAttribute('class'), /\bok\b/)
  log('③ 点「回退上一版」：剪贴板逐字恢复原输入（含空白/emoji），历史结果可重做')
  await page.screenshot({ path: path.join(SHOTS, '04-undone-original.png') })

  // 重做再选增强档：验证两档都真实可点，术语版仍可回退。
  await page.click('#redoBtn')
  await waitState('重做恢复术语版', (s) => s.cursor === 0 && s.resultText === TERM_RESULT)
  assert.equal((await getMain()).clipboard, TERM_RESULT)
  await page.click('#wildBtn')
  await waitFor('进入增强档生成中', async () => { const s = await getState(); return s.busy && s.activeRun?.level === 'wild' })
  const wildDone = await waitState('增强档结果落入会话', (s) => !s.busy && s.versions.length === 2 && s.activeVersion?.level === 'wild' && s.resultText === WILD_RESULT)
  assert.equal(wildDone.draft, ORIGINAL)
  assert.equal(wildDone.versions[0].text, TERM_RESULT)
  assert.equal((await getMain()).clipboard, WILD_RESULT)
  assert.equal(requests.at(-1).isTerm, false)
  await page.screenshot({ path: path.join(SHOTS, '05-wild-result.png') })
  log('④ 点「增强」：结果写回剪贴板；上一版术语结果保留在时间线上')

  await page.click('#undoBtn')
  await waitState('撤销到上一版（术语）', (s) => s.cursor === 0 && s.resultText === TERM_RESULT)
  assert.equal((await getMain()).clipboard, TERM_RESULT)
  await page.click('#undoBtn')
  const backOriginal = await waitState('再撤销到原输入', (s) => s.cursor === -1 && s.displayKind === 'original')
  assert.equal(backOriginal.draft, ORIGINAL)
  assert.equal((await getMain()).clipboard, originalBaseline)
  assert.equal(await page.inputValue('#sourceInput'), ORIGINAL)
  log('⑤ 连续回退：剪贴板 增强→术语→原输入 逐版可回退，输入框草稿始终是原输入')

  // ⑥ 直接手打：不依赖剪贴板带入；手打内容逐字送模型，撤销回到手打原稿而非旧剪贴板。
  await writeClipboard('剪贴板里的干扰文字，不应该覆盖手打原稿')
  await page.fill('#sourceInput', TYPED)
  const typedState = await waitState('手打草稿同步到主进程', (s) => s.draft === TYPED && !s.busy && s.versions.length === 0)
  assert.equal(typedState.resultText, null)
  await page.click('#termBtn')
  const typedDone = await waitState('手打原话生成完成', (s) => !s.busy && s.versions.length === 1 && s.resultText === TERM_RESULT)
  assert.equal(typedDone.hasOriginal, true, '主进程为手打原稿保留基线')
  assert.equal(requests.at(-1).user.includes(TYPED), true, '手打的空白/换行也必须原样传给模型')
  assert.equal((await getMain()).clipboard, TERM_RESULT)
  await page.click('#undoBtn')
  await waitState('手打原话撤销', (s) => s.cursor === -1 && s.displayKind === 'original')
  assert.equal((await getMain()).clipboard, TYPED, '撤销回退基线是手打原稿')
  assert.equal(await page.inputValue('#sourceInput'), TYPED)
  log('⑥ 输入框直接手打同样走通生成→写回→回退，回退到的是手打原稿')

  // ⑦ 显式「读剪贴板」按钮。
  const pastedText = '从剪贴板按钮读入的新原话'
  await writeClipboard(pastedText)
  await page.click('#pasteBtn')
  await waitState('读剪贴板按钮带入草稿', (s) => s.draft === pastedText && !s.busy && s.versions.length === 0)
  assert.equal(await page.inputValue('#sourceInput'), pastedText)
  log('⑦ 显式「读剪贴板」按钮可用')

  // ⑧ 外部 LLM 入口：HTTP + MCP stdio + CLI，都不应污染桌面会话或用户剪贴板。
  const sentinel = '外部接口调用的剪贴板哨兵：不得被改写'
  await writeClipboard(sentinel)
  const stateBeforeApi = await getState()
  const apiResponse = await fetch(`${runtime.api.url}/v1/rewrite`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: API_SOURCE, level: 'term' }) })
  assert.equal(apiResponse.status, 200)
  const apiJson = await apiResponse.json()
  assert.equal(apiJson.ok, true)
  assert.equal(apiJson.text, TERM_RESULT)
  assert.equal(apiJson.source, 'local-api')
  assert.equal(apiJson.usage.totalTokens, 930)
  assert.equal(requests.at(-1).user.includes(API_SOURCE), true)
  assert.equal(requests.at(-1).isTerm, true)
  assert.equal((await getMain()).clipboard, sentinel, '外部 HTTP 调用不得改系统剪贴板')
  const stateAfterApi = await getState()
  assert.equal(stateAfterApi.revision, stateBeforeApi.revision, '外部 HTTP 调用不得污染桌面会话历史')
  assert.equal(await page.inputValue('#sourceInput'), pastedText)

  const mcpChild = spawn(process.execPath, [path.join(ROOT, 'mcp-stdio.mjs')], { env: { ...process.env, PROMPT_FORGE_URL: runtime.api.url }, stdio: ['pipe', 'pipe', 'pipe'] })
  const responses = new Map()
  let mcpStderr = ''
  mcpChild.stderr.on('data', (chunk) => { mcpStderr += chunk })
  const mcpLines = readline.createInterface({ input: mcpChild.stdout })
  mcpLines.on('line', (line) => { try { const msg = JSON.parse(line); responses.set(msg.id, msg) } catch { /* ignore noise */ } })
  const sendMcp = (message) => { mcpChild.stdin.write(JSON.stringify(message) + '\n') }
  sendMcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } })
  sendMcp({ jsonrpc: '2.0', method: 'notifications/initialized' })
  sendMcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  sendMcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'prompt_forge', arguments: { text: API_SOURCE, level: 'wild' } } })
  await waitFor('MCP stdio 返回 tools/call', () => responses.has(3), 10000)
  mcpChild.stdin.end()
  await waitFor('MCP 子进程退出', () => mcpChild.exitCode !== null || mcpChild.signalCode !== null, 5000)
  assert.equal(mcpStderr.trim(), '', `MCP 不应向 stderr 输出噪声：${mcpStderr}`)
  assert.equal(responses.get(1).result.serverInfo.name, 'prompt-forge')
  assert.equal(responses.get(2).result.tools[0].name, 'prompt_forge')
  assert.equal(responses.get(3).result.isError, false)
  assert.equal(responses.get(3).result.structuredContent.text, WILD_RESULT)
  assert.equal(requests.at(-1).isTerm, false)
  assert.equal((await getMain()).clipboard, sentinel, 'MCP 工具调用不得改系统剪贴板')
  assert.equal((await getState()).revision, stateBeforeApi.revision)

  const cliRun = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'cli.mjs'), '--url', runtime.api.url, '--level', 'term', '--json', '--text', API_SOURCE], { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''; let stderr = ''
    child.stdout.on('data', (chunk) => { stdout += chunk }); child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('error', reject); child.on('exit', (code) => resolve({ code, stdout, stderr }))
  })
  assert.equal(cliRun.code, 0, cliRun.stderr)
  assert.equal(JSON.parse(cliRun.stdout).text, TERM_RESULT)
  assert.equal((await getMain()).clipboard, sentinel, 'CLI 调用不得改系统剪贴板')
  log('⑧ 外部入口全部实测：HTTP 200 文本正确；MCP stdio 握手/列工具/调用成功；CLI --json 成功；三者不改剪贴板与会话')

  // ⑨ 在设置页把全局热键从 Ctrl+Alt+F9 改成 Ctrl+Alt+F10；保存即生效并落盘，再用新热键真实唤起。
  await page.click('#settingsBtn')
  await waitFor('设置页打开', async () => page.locator('#settingsView').isVisible())
  assert.equal(await page.inputValue('#setHotkey'), HOTKEY)
  await page.click('#recordHotkey')
  await page.keyboard.press('Control+Alt+F10')
  assert.equal(await page.inputValue('#setHotkey'), 'Ctrl+Alt+F10', '设置页应录到新组合键')
  await page.screenshot({ path: path.join(SHOTS, '06-settings-hotkey.png') })
  await page.click('#settingsSave')
  await waitFor('设置页保存后关闭', async () => page.locator('#settingsView').isHidden())
  const afterSave = (await page.evaluate(() => window.forge.getRuntime())).runtime
  assert.equal(afterSave.hotkey, 'Ctrl+Alt+F10')
  assert.equal(afterSave.hotkeyOk, true)
  assert.equal(afterSave.api.ok, true)
  assert.equal(afterSave.api.url, runtime.api.url)
  const savedMain = await getMain()
  assert.equal(savedMain.hotkeyRegistered, false, '旧热键应注销')
  assert.equal(savedMain.newHotkeyRegistered, true, '新热键应立即注册')
  const savedDisk = JSON.parse(fs.readFileSync(path.join(RUN_DIR, 'settings.json'), 'utf8'))
  assert.equal(savedDisk.hotkey, 'Ctrl+Alt+F10', '新热键应落盘，重开仍生效')
  const newHotkeySource = '  保存新热键后直接唤起带入的原话。  '
  await writeClipboard(newHotkeySource)
  await page.evaluate(() => window.forge.setDraft(''))
  await waitState('清空草稿以便新热键带入', (s) => s.draft === '' && s.versions.length === 0)
  await page.evaluate(() => window.forge.hide())
  await waitFor('改键后窗口隐藏、悬浮球显示', async () => { const m = await getMain(); return !m.visible && m.orbVisible })
  await sendSystemHotkey('^%{F10}')
  await waitFor('新全局热键唤起置顶窗', async () => { const m = await getMain(); return m.visible && !m.orbVisible }, 6000)
  await bindPanelPage()
  await waitState('新热键把原话带入', (s) => s.draft === newHotkeySource && !s.busy)
  assert.equal(await page.inputValue('#sourceInput'), newHotkeySource)
  assert.equal((await getMain()).clipboard, newHotkeySource, '新热键唤起只读剪贴板，不改写它')
  log('⑨ 设置页录制 Ctrl+Alt+F10 → 保存立即生效并落盘 → 旧键注销/新键注册 → 应用隐藏后新热键真实唤起并带入原话')

  assert.deepEqual(rendererErrors, [], `渲染层出现错误：${rendererErrors.join(' | ')}`)
  const finalRuntime = (await page.evaluate(() => window.forge.getRuntime())).runtime
  assert.equal(finalRuntime.hotkeyOk, true)
  log('全部通过：热键唤起 → 选档 → 结果入剪贴板 → 撤销回原输入（及 HTTP/MCP/CLI 外部入口）')
} catch (error) {
  failed = true
  process.stderr.write(`[e2e] FAILED: ${error?.stack || error}\n`)
  try {
    if (page) {
      log(`失败时 DOM：${JSON.stringify(await page.evaluate(() => ({ undoDisabled: document.getElementById('undoBtn')?.disabled, redoDisabled: document.getElementById('redoBtn')?.disabled, inputDisabled: document.getElementById('sourceInput')?.disabled, errorHidden: document.getElementById('errorBanner')?.hidden, errorTitle: document.getElementById('errorTitle')?.textContent, errorText: document.getElementById('errorText')?.textContent, toast: document.getElementById('toast')?.textContent, active: document.activeElement?.id, resultKind: document.getElementById('resultKind')?.textContent })))}`)
      log(`失败时会话：${JSON.stringify(await getState())}`)
      log(`失败时主进程：${JSON.stringify(await getMain())}`)
      log(`失败时 Win32 样式：${JSON.stringify(await getWin32State())}`)
      log(`失败时窗口事件：${JSON.stringify(await app.evaluate(() => globalThis.__pfEvents || []))}`)
      log(`失败时按键：${JSON.stringify(await page.evaluate(() => window.__pfKeys || []))}`)
      log('失败时渲染日志已收集（如无错误则为空）')
      try { log(`失败时主进程事件日志：${fs.readFileSync(path.join(RUN_DIR, 'events.log'), 'utf8')}`) } catch { /* no log */ }
      await page.screenshot({ path: path.join(RUN_DIR, 'failure.png') })
    }
  } catch { /* ignore */ }
} finally {
  try { if (app && originalClipboard !== undefined) await app.evaluate(async ({ clipboard }, value) => { await clipboard.writeText(value) }, originalClipboard) } catch { /* best effort */ }
  try { await app?.close() } catch { /* ignore */ }
  server.close()
  if (!failed) { try { fs.rmSync(RUN_DIR, { recursive: true, force: true }) } catch { /* ignore */ } }
  else process.stderr.write(`[e2e] 失败现场保留在 ${RUN_DIR}\n`)
}
if (failed) process.exitCode = 1
