/** 提示词锻炉独立桌面主进程：窗口、热键、剪贴板、版本回退、本地 API 都在这里。 */
import electron from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  APP_NAME, APP_VERSION, DEFAULT_API_PORT, DEFAULT_BASE_URL, DEFAULT_HOTKEY, DEFAULT_MODEL,
  ForgeError, completeWithOpenAICompatible, safeMessage,
} from './core.mjs'
import { SessionState } from './session.mjs'
import { startApiServer } from './api-server.mjs'

const { app, BrowserWindow, clipboard, globalShortcut, ipcMain, Menu, nativeImage, safeStorage, screen, Tray } = electron
const __dirname = path.dirname(fileURLToPath(import.meta.url))

// 打包后的 EXE 也能作为 MCP stdio 工具进程：PromptForge.exe --mcp-stdio
if (process.argv.includes('--mcp-stdio')) {
  const { runMcpStdio } = await import('./mcp-stdio.mjs')
  await runMcpStdio()
  process.exit(0)
}
if (process.argv.includes('--cli')) {
  const { main } = await import('./cli.mjs')
  process.exitCode = await main(process.argv.slice(2).filter((arg) => arg !== '--cli'))
  process.exit(process.exitCode)
}

app.setName(APP_NAME)
const dataDir = path.resolve(process.env.PROMPT_FORGE_DATA_DIR || path.join(app.getPath('appData'), 'PromptForge'))
fs.mkdirSync(dataDir, { recursive: true })
app.setPath('userData', dataDir)
const settingsPath = path.join(dataDir, 'settings.json')
const runtimePath = path.join(dataDir, 'runtime.json')
const orbPositionPath = path.join(dataDir, 'orb-position.json')
// 整窗同比缩到一半：原生窗口减半，渲染层同步 0.5 缩放，保持原设计的排版、圆角与留白比例。
const DESKTOP_UI_SCALE = 0.5
const ORB_SIZE = 38
const PANEL_WIDTH = 320
const PANEL_HEIGHT = 395
const ORB_ANCHOR_RADIUS = ORB_SIZE / 2
const UNFOLD_MS = 420
const FOLD_MS = 280

let win = null
let orbWin = null
let warmupWin = null
let creatingWindowPromise = null
let orbSaveTimer = null
let tray = null
let session = null
let apiHandle = null
let apiError = null
let activeHotkey = null
let hotkeyError = null
let currentRequest = null
let requestSeq = 0
let isQuitting = false
let transitionToken = 0
let folding = false
let runtimeInfo = { name: 'prompt-forge-desktop', version: APP_VERSION, api: { ok: false, port: null, url: '' }, hotkey: null, hotkeyOk: false }

const envValue = (name) => {
  const value = process.env[name]
  return value === undefined || value === '' ? undefined : value
}

function readDiskSettings() {
  try {
    const parsed = JSON.parse(fs.readFileSync(settingsPath, 'utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch { return {} }
}

function writeDiskSettings(value) {
  fs.mkdirSync(dataDir, { recursive: true })
  const temporary = `${settingsPath}.${process.pid}.tmp`
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(temporary, settingsPath)
}

function decryptApiKey(encoded) {
  if (!encoded || typeof encoded !== 'string') return ''
  try { return safeStorage.decryptString(Buffer.from(encoded, 'base64')) } catch { return '' }
}

function effectiveSettings() {
  const disk = readDiskSettings()
  const apiKeyFromEnv = envValue('PROMPT_FORGE_API_KEY')
  const portRaw = envValue('PROMPT_FORGE_API_PORT') ?? disk.apiPort ?? DEFAULT_API_PORT
  const parsedPort = Number(portRaw)
  const timeoutRaw = envValue('PROMPT_FORGE_TIMEOUT_MS') ?? disk.timeoutMs ?? 90_000
  return {
    baseUrl: envValue('PROMPT_FORGE_BASE_URL') || String(disk.baseUrl || DEFAULT_BASE_URL).trim(),
    model: envValue('PROMPT_FORGE_MODEL') || String(disk.model || DEFAULT_MODEL).trim(),
    reasoningEffort: envValue('PROMPT_FORGE_REASONING_EFFORT') ?? (disk.reasoningEffort === undefined ? 'none' : String(disk.reasoningEffort)),
    hotkey: envValue('PROMPT_FORGE_HOTKEY') || String(disk.hotkey || DEFAULT_HOTKEY).trim(),
    apiPort: Number.isInteger(parsedPort) && parsedPort >= 0 && parsedPort <= 65535 ? parsedPort : DEFAULT_API_PORT,
    timeoutMs: Number(timeoutRaw) > 0 ? Number(timeoutRaw) : 90_000,
    apiKey: apiKeyFromEnv || decryptApiKey(disk.encryptedApiKey),
    apiKeySource: apiKeyFromEnv ? 'env' : (disk.encryptedApiKey ? 'encrypted' : 'none'),
    apiToken: envValue('PROMPT_FORGE_API_TOKEN') || '',
  }
}

function modelConfig() {
  const effective = effectiveSettings()
  return { apiKey: effective.apiKey, baseUrl: effective.baseUrl, model: effective.model, reasoningEffort: effective.reasoningEffort, timeoutMs: effective.timeoutMs }
}

function publicSettings() {
  const effective = effectiveSettings()
  return {
    version: APP_VERSION,
    baseUrl: effective.baseUrl,
    model: effective.model,
    reasoningEffort: effective.reasoningEffort === null ? '' : effective.reasoningEffort,
    hotkey: effective.hotkey,
    apiPort: effective.apiPort,
    apiTokenConfigured: effective.apiToken !== '',
    apiKeyConfigured: effective.apiKey !== '',
    apiKeySource: effective.apiKeySource,
    dataDir,
    locked: {
      baseUrl: !!envValue('PROMPT_FORGE_BASE_URL'), model: !!envValue('PROMPT_FORGE_MODEL'),
      hotkey: !!envValue('PROMPT_FORGE_HOTKEY'), apiPort: !!envValue('PROMPT_FORGE_API_PORT'),
      apiKey: !!envValue('PROMPT_FORGE_API_KEY'), reasoningEffort: !!envValue('PROMPT_FORGE_REASONING_EFFORT'),
    },
  }
}

function sendState() {
  if (win && !win.isDestroyed()) win.webContents.send('forge:state', session.snapshot())
}

function failPayload(error) {
  return { ok: false, error: { code: error?.code || 'error', message: safeMessage(error?.message || error) } }
}

/** Electron 45 的 clipboard 是异步 API；await 同时兼容旧版同步返回的字符串。 */
async function readClipboardText() {
  const value = await clipboard.readText()
  return typeof value === 'string' ? value : String(value ?? '')
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function currentOrbRect() {
  if (orbWin && !orbWin.isDestroyed()) {
    const bounds = orbWin.getBounds()
    return { x: bounds.x, y: bounds.y, width: bounds.width || ORB_SIZE, height: bounds.height || ORB_SIZE }
  }
  const fallback = readOrbPosition()
  return { ...fallback, width: ORB_SIZE, height: ORB_SIZE }
}

/** 面板贴着悬浮球当前坐标展开：球心就是缩放锚点；尽量向屏幕内侧长，绝不挪动球去迁就面板。 */
function computePanelLayout(orb = currentOrbRect()) {
  const area = screen.getDisplayNearestPoint({ x: Math.round(orb.x + orb.width / 2), y: Math.round(orb.y + orb.height / 2) }).workArea
  const cx = orb.x + orb.width / 2
  const cy = orb.y + orb.height / 2
  const desiredX = (area.x + area.width - cx) >= (cx - area.x)
    ? cx - ORB_ANCHOR_RADIUS
    : cx - (PANEL_WIDTH - ORB_ANCHOR_RADIUS)
  const desiredY = (area.y + area.height - cy) >= (cy - area.y)
    ? cy - ORB_ANCHOR_RADIUS
    : cy - (PANEL_HEIGHT - ORB_ANCHOR_RADIUS)
  const x = Math.round(Math.min(Math.max(desiredX, area.x), Math.max(area.x, area.x + area.width - PANEL_WIDTH)))
  const y = Math.round(Math.min(Math.max(desiredY, area.y), Math.max(area.y, area.y + area.height - PANEL_HEIGHT)))
  return {
    bounds: { x, y, width: PANEL_WIDTH, height: PANEL_HEIGHT },
    originX: Math.round(Math.min(PANEL_WIDTH, Math.max(0, cx - x))),
    originY: Math.round(Math.min(PANEL_HEIGHT, Math.max(0, cy - y))),
  }
}

async function ensureMainWindow() {
  if (win && !win.isDestroyed()) return win
  if (!creatingWindowPromise) {
    creatingWindowPromise = createWindow().finally(() => { creatingWindowPromise = null })
  }
  await creatingWindowPromise
  return win && !win.isDestroyed() ? win : null
}

async function showFloating(source = 'manual') {
  const token = ++transitionToken
  folding = false
  // 悬浮球只是藏起来当锚点，不销毁也不挪位置；收起动画结束会在同一坐标原样出现。
  if (orbWin && !orbWin.isDestroyed() && orbWin.isVisible()) orbWin.hide()
  const orb = currentOrbRect()
  const layout = computePanelLayout(orb)
  const active = await ensureMainWindow()
  if (!active || token !== transitionToken || active.isDestroyed()) return !!active
  // 原话只取一次：框里已有草稿时 bootstrapFromClipboard 不会动它；唤起、展开都不覆盖输入。
  let clipboardText = ''
  try { clipboardText = await readClipboardText() } catch { /* 剪贴板被其他程序占用时仍显示窗口与原稿 */ }
  const bootstrapped = session.bootstrapFromClipboard(clipboardText)
  if (token !== transitionToken || active.isDestroyed()) return true
  active.setBounds(layout.bounds, false)
  if (active.isMinimized()) active.restore()
  if (active.webContents && !active.webContents.isDestroyed()) {
    active.webContents.send('forge:prepare-unfold', { originX: layout.originX, originY: layout.originY, duration: UNFOLD_MS })
  }
  active.setAlwaysOnTop(false)
  active.setAlwaysOnTop(true, 'screen-saver')
  active.showInactive()
  // Windows 在从隐藏恢复显示后可能清掉一次 TOPMOST 样式，show 后再钉一次。
  active.setAlwaysOnTop(true, 'screen-saver')
  active.moveTop()
  active.focus()
  for (const delay of [30, 80, 320, 800]) {
    const timer = setTimeout(() => {
      if (win === active && !active.isDestroyed() && active.isVisible()) active.setAlwaysOnTop(true, 'screen-saver')
    }, delay)
    timer.unref?.()
  }
  sendState()
  if (active.webContents && !active.webContents.isDestroyed()) active.webContents.send('forge:shown', { source, bootstrapped })
  return true
}

async function hideFloating() {
  const active = win
  if (!active || active.isDestroyed() || folding) return
  folding = true
  const token = ++transitionToken
  if (active.webContents && !active.webContents.isDestroyed()) {
    active.webContents.send('forge:fold', { originX: 0, originY: 0, duration: FOLD_MS })
  }
  await sleep(FOLD_MS)
  // 收起途中被热键/托盘再次唤起：让新的展开接管同一个窗口，不销毁。
  if (token !== transitionToken || win !== active) return
  folding = false
  win = null
  if (!active.isDestroyed()) {
    active.hide()
    const timer = setTimeout(() => { if (!active.isDestroyed()) active.destroy() }, 60)
    timer.unref?.()
  }
  if (isQuitting) return
  try {
    if (!orbWin || orbWin.isDestroyed()) await createOrb()
    showOrb()
  } catch { /* 下次唤起重试创建悬浮球 */ }
}

function clampOrbPosition(x, y) {
  const px = Number(x), py = Number(y)
  const safeX = Number.isFinite(px) ? Math.round(px) : 0
  const safeY = Number.isFinite(py) ? Math.round(py) : 0
  const display = screen.getDisplayNearestPoint({ x: safeX + Math.floor(ORB_SIZE / 2), y: safeY + Math.floor(ORB_SIZE / 2) })
  const area = display.workArea
  const pad = 6
  return {
    x: Math.min(Math.max(safeX, area.x + pad), area.x + area.width - ORB_SIZE - pad),
    y: Math.min(Math.max(safeY, area.y + pad), area.y + area.height - ORB_SIZE - pad),
  }
}

function defaultOrbPosition() {
  const area = screen.getPrimaryDisplay().workArea
  return { x: area.x + area.width - ORB_SIZE - 18, y: area.y + Math.round((area.height - ORB_SIZE) * 0.36) }
}

function readOrbPosition() {
  try {
    const saved = JSON.parse(fs.readFileSync(orbPositionPath, 'utf8'))
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) return clampOrbPosition(saved.x, saved.y)
  } catch { /* 第一次启动还没有位置文件 */ }
  return clampOrbPosition(defaultOrbPosition().x, defaultOrbPosition().y)
}

function scheduleSaveOrbPosition() {
  if (!orbWin || orbWin.isDestroyed()) return
  const [x, y] = orbWin.getPosition()
  clearTimeout(orbSaveTimer)
  orbSaveTimer = setTimeout(() => {
    try { fs.writeFileSync(orbPositionPath, JSON.stringify({ x, y }) + '\n', 'utf8') } catch { /* 位置持久化失败不影响拖动 */ }
  }, 120)
  orbSaveTimer.unref?.()
}

function showOrb() {
  if (!orbWin || orbWin.isDestroyed()) return
  orbWin.setAlwaysOnTop(false)
  orbWin.setAlwaysOnTop(true, 'screen-saver')
  orbWin.showInactive()
  orbWin.setAlwaysOnTop(true, 'screen-saver')
  for (const delay of [30, 80, 320, 800]) {
    const timer = setTimeout(() => {
      if (orbWin && !orbWin.isDestroyed() && orbWin.isVisible()) {
        orbWin.setAlwaysOnTop(true, 'screen-saver')
      }
    }, delay)
    timer.unref?.()
  }
}

async function createOrb() {
  orbWin = new BrowserWindow({
    width: ORB_SIZE, height: ORB_SIZE, show: false, frame: false, transparent: true, hasShadow: false,
    backgroundColor: '#00000000', resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    alwaysOnTop: true, skipTaskbar: true, title: '提示词锻炉 · 悬浮球', icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, zoomFactor: DESKTOP_UI_SCALE },
  })
  orbWin.setAlwaysOnTop(true, 'floating')
  try { orbWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }) } catch { /* Windows 不适用时忽略 */ }
  orbWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  orbWin.webContents.on('will-navigate', (event) => event.preventDefault())
  await orbWin.loadFile(path.join(__dirname, 'renderer', 'orb.html'))
  const position = readOrbPosition()
  orbWin.setPosition(position.x, position.y, false)
  const createdOrb = orbWin
  orbWin.on('closed', () => { if (orbWin === createdOrb) orbWin = null })
  try { orbWin.webContents.setZoomFactor(DESKTOP_UI_SCALE) } catch { /* ignore */ }
}

function registerHotkey(accelerator) {
  const candidate = String(accelerator || '').trim()
  if (!candidate) throw new ForgeError('invalid_hotkey', '全局热键不能为空，例如 Alt+Shift+F。', 400)
  const lastKey = candidate.split('+').at(-1).trim()
  if (!lastKey || /^(Alt|Ctrl|Control|Shift|Super|Meta|Command|Cmd|Option)$/i.test(lastKey)) {
    throw new ForgeError('invalid_hotkey', '全局热键需要至少一个普通按键，例如 Alt+Shift+F。', 400)
  }
  const previous = activeHotkey
  if (previous) globalShortcut.unregister(previous)
  let registered = false
  try { registered = globalShortcut.register(candidate, () => showFloating('hotkey')) } catch { registered = false }
  if (!registered) {
    if (previous) { try { globalShortcut.register(previous, () => showFloating('hotkey')); } catch { /* 旧键恢复失败会在 runtime 标出 */ } }
    throw new ForgeError('hotkey_unavailable', `全局热键 ${candidate} 无法注册，可能被系统或其他程序占用。`, 409)
  }
  activeHotkey = candidate
  hotkeyError = null
  runtimeInfo.hotkey = candidate
  runtimeInfo.hotkeyOk = true
  return candidate
}

function persistRuntime() {
  try {
    fs.mkdirSync(dataDir, { recursive: true })
    fs.writeFileSync(runtimePath, JSON.stringify({ ...runtimeInfo, pid: process.pid, updatedAt: new Date().toISOString() }, null, 2) + '\n', 'utf8')
  } catch { /* 运行状态写失败不影响 API */ }
}

async function startLocalApi() {
  if (apiHandle) { try { await apiHandle.close() } catch { /* ignore */ } apiHandle = null }
  const effective = effectiveSettings()
  try {
    apiHandle = await startApiServer({
      port: effective.apiPort,
      apiToken: effective.apiToken,
      getModel: () => effectiveSettings().model,
      forge: (text, level, deps) => completeWithOpenAICompatible(text, level, modelConfig(), deps),
    })
    apiError = null
    runtimeInfo.api = { ok: true, port: apiHandle.port, url: apiHandle.url }
  } catch (error) {
    apiError = safeMessage(error?.message || error)
    runtimeInfo.api = { ok: false, port: null, url: '', error: apiError }
  }
  runtimeInfo.hotkey = activeHotkey
  runtimeInfo.hotkeyOk = !!activeHotkey
  runtimeInfo.hotkeyError = hotkeyError || undefined
  persistRuntime()
}

async function saveSettings(payload) {
  try {
    if (!payload || typeof payload !== 'object') throw new ForgeError('invalid_settings', '设置内容无效。', 400)
    const current = effectiveSettings()
    const disk = readDiskSettings()
    const next = {
      baseUrl: String(disk.baseUrl || DEFAULT_BASE_URL).trim(),
      model: String(disk.model || DEFAULT_MODEL).trim(),
      reasoningEffort: disk.reasoningEffort === undefined ? 'none' : String(disk.reasoningEffort),
      hotkey: String(disk.hotkey || DEFAULT_HOTKEY).trim(),
      apiPort: Number.isInteger(disk.apiPort) ? disk.apiPort : DEFAULT_API_PORT,
      timeoutMs: Number.isInteger(disk.timeoutMs) ? disk.timeoutMs : 90_000,
      ...(disk.encryptedApiKey ? { encryptedApiKey: disk.encryptedApiKey } : {}),
    }
    if (payload.baseUrl !== undefined) {
      if (envValue('PROMPT_FORGE_BASE_URL')) throw new ForgeError('locked_by_env', '模型地址由 PROMPT_FORGE_BASE_URL 环境变量管理。', 409)
      let parsed
      try { parsed = new URL(String(payload.baseUrl).trim()) } catch { throw new ForgeError('invalid_base_url', '模型服务地址不是有效 URL。', 400) }
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new ForgeError('invalid_base_url', '模型服务地址只支持 http / https。', 400)
      next.baseUrl = String(payload.baseUrl).trim().replace(/\/+$/, '')
    }
    if (payload.model !== undefined) {
      if (envValue('PROMPT_FORGE_MODEL')) throw new ForgeError('locked_by_env', '模型名由 PROMPT_FORGE_MODEL 环境变量管理。', 409)
      const model = String(payload.model).trim()
      if (!model || model.length > 200) throw new ForgeError('invalid_model', '模型名不能为空，且不超过 200 字符。', 400)
      next.model = model
    }
    if (payload.reasoningEffort !== undefined) {
      if (envValue('PROMPT_FORGE_REASONING_EFFORT')) throw new ForgeError('locked_by_env', '思考档由环境变量管理。', 409)
      const effort = String(payload.reasoningEffort ?? '').trim()
      if (!['', 'none', 'low', 'medium', 'high'].includes(effort)) throw new ForgeError('invalid_reasoning', '思考档只支持 none / low / medium / high，或留空不发送该参数。', 400)
      next.reasoningEffort = effort
    }
    if (payload.apiPort !== undefined) {
      if (envValue('PROMPT_FORGE_API_PORT')) throw new ForgeError('locked_by_env', '本地接口端口由 PROMPT_FORGE_API_PORT 环境变量管理。', 409)
      const port = Number(payload.apiPort)
      if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new ForgeError('invalid_port', '本地接口端口需在 1024–65535 之间。', 400)
      next.apiPort = port
    }
    if (typeof payload.apiKey === 'string' && payload.apiKey.trim() !== '') {
      if (envValue('PROMPT_FORGE_API_KEY')) throw new ForgeError('locked_by_env', '模型 Key 由 PROMPT_FORGE_API_KEY 环境变量提供。', 409)
      if (!safeStorage.isEncryptionAvailable()) throw new ForgeError('secure_storage_unavailable', '系统安全存储当前不可用，Key 没有保存；可改用环境变量 PROMPT_FORGE_API_KEY。', 503)
      next.encryptedApiKey = safeStorage.encryptString(payload.apiKey.trim()).toString('base64')
    } else if (payload.clearApiKey === true) {
      if (envValue('PROMPT_FORGE_API_KEY')) throw new ForgeError('locked_by_env', '模型 Key 由环境变量提供，不能在界面清除。', 409)
      delete next.encryptedApiKey
    }
    let nextHotkey = current.hotkey
    if (payload.hotkey !== undefined) {
      if (envValue('PROMPT_FORGE_HOTKEY')) throw new ForgeError('locked_by_env', '全局热键由 PROMPT_FORGE_HOTKEY 环境变量管理。', 409)
      nextHotkey = String(payload.hotkey).trim()
      if (nextHotkey !== activeHotkey) registerHotkey(nextHotkey)
      next.hotkey = nextHotkey
    }
    writeDiskSettings(next)
    const updated = effectiveSettings()
    if (updated.apiPort !== current.apiPort || !apiHandle) await startLocalApi()
    sendState()
    return { ok: true, settings: publicSettings(), runtime: runtimeInfo }
  } catch (error) { return failPayload(error) }
}

function setupSessionAndIpc() {
  session = new SessionState({ maxVersions: 40, onChange: () => sendState() })

  const invoke = (channel, handler) => ipcMain.handle(channel, async (_event, ...args) => {
    try { return await handler(...args) } catch (error) { return failPayload(error) }
  })

  invoke('forge:get-state', () => ({ ok: true, state: session.snapshot() }))
  ipcMain.handle('orb:position', () => {
    if (!orbWin || orbWin.isDestroyed()) return { ok: false, x: 0, y: 0 }
    const [x, y] = orbWin.getPosition()
    return { ok: true, x, y }
  })
  ipcMain.on('orb:move', (event, position) => {
    if (!orbWin || orbWin.isDestroyed() || event.sender !== orbWin.webContents) return
    if (!Number.isFinite(position?.x) || !Number.isFinite(position?.y)) return
    const next = clampOrbPosition(position.x, position.y)
    orbWin.setPosition(next.x, next.y, false)
    scheduleSaveOrbPosition()
  })
  invoke('orb:expand', async () => { await showFloating('orb'); return { ok: true } })
  invoke('orb:menu', () => {
    if (!orbWin || orbWin.isDestroyed()) return { ok: false }
    Menu.buildFromTemplate([
      { label: '展开提示词锻炉', click: () => showFloating('orb-menu') },
      { label: '设置…', click: async () => { await showFloating('orb-menu'); orbWin?.webContents.send('forge:open-settings') } },
      { type: 'separator' },
      { label: '退出提示词锻炉', click: () => { isQuitting = true; app.quit() } },
    ]).popup({ window: orbWin })
    return { ok: true }
  })
  invoke('forge:set-draft', (text) => { session.setDraft(text); return { ok: true, state: session.snapshot() } })
  invoke('forge:set-level', (level) => { session.setLevel(level); return { ok: true, state: session.snapshot() } })
  invoke('forge:paste-clipboard', async () => {
    const text = await readClipboardText()
    session.pasteFromClipboard(text)
    return { ok: true, state: session.snapshot() }
  })
  invoke('forge:generate', async (level) => {
    if (currentRequest) throw new ForgeError('busy', '上一次生成还没结束；原稿未被改动。', 409)
    const requestId = `req-${++requestSeq}`
    const run = session.beginGeneration({ level, requestId })
    const controller = new AbortController()
    currentRequest = { id: requestId, controller }
    try {
      const result = await completeWithOpenAICompatible(run.baseText, run.level, modelConfig(), { signal: controller.signal })
      if (!session.isCurrent(requestId)) return failPayload(new ForgeError('stale_request', '本次请求已失效，原稿未改动。', 409))
      let matched = false
      try { await clipboard.writeText(result.text); matched = (await readClipboardText()) === result.text } catch (error) {
        session.failGeneration(requestId, { code: 'clipboard_error', message: `写回剪贴板失败：${safeMessage(error?.message || error)}` })
        return failPayload(new ForgeError('clipboard_error', '写回剪贴板失败，原输入未改动。', 500))
      }
      const version = session.completeGeneration(requestId, result)
      if (!version) return failPayload(new ForgeError('stale_request', '本次请求已失效，原稿未改动。', 409))
      session.markClipboard('generated', matched)
      return { ok: true, state: session.snapshot(), matched, version }
    } catch (error) {
      if (session.isCurrent(requestId)) session.failGeneration(requestId, error)
      return failPayload(error)
    } finally { if (currentRequest?.id === requestId) currentRequest = null }
  })
  invoke('forge:cancel', () => {
    if (!currentRequest) return { ok: true, cancelled: false, state: session.snapshot() }
    currentRequest.controller.abort()
    return { ok: true, cancelled: true, state: session.snapshot() }
  })
  invoke('forge:undo', async () => {
    const outcome = session.undo()
    if (!outcome.changed) return { ok: true, changed: false, reason: outcome.reason, state: session.snapshot(), matched: true }
    let matched = false
    try { await clipboard.writeText(outcome.text); matched = (await readClipboardText()) === outcome.text } catch (error) {
      session.redo()
      session.markClipboardFailed('undo', error)
      throw new ForgeError('clipboard_error', '写回上一版失败，当前版本与剪贴板保持原样。', 500)
    }
    session.markClipboard('undo', matched)
    return { ok: true, changed: true, matched, target: outcome.target, state: session.snapshot() }
  })
  invoke('forge:redo', async () => {
    const outcome = session.redo()
    if (!outcome.changed) return { ok: true, changed: false, reason: outcome.reason, state: session.snapshot(), matched: true }
    let matched = false
    try { await clipboard.writeText(outcome.text); matched = (await readClipboardText()) === outcome.text } catch (error) {
      session.undo()
      session.markClipboardFailed('redo', error)
      throw new ForgeError('clipboard_error', '恢复下一版失败，剪贴板保持原样。', 500)
    }
    session.markClipboard('redo', matched)
    return { ok: true, changed: true, matched, target: outcome.target, state: session.snapshot() }
  })
  invoke('forge:copy-current', async () => {
    const text = session.resultText
    if (text === null) throw new ForgeError('nothing_to_copy', '还没有可复制的改写结果。', 400)
    await clipboard.writeText(text)
    const matched = (await readClipboardText()) === text
    session.markClipboard('copy', matched)
    return { ok: true, matched, state: session.snapshot() }
  })
  invoke('forge:runtime', () => ({ ok: true, runtime: { ...runtimeInfo, dataDir, apiKeyConfigured: effectiveSettings().apiKey !== '' } }))
  invoke('forge:hide', () => { hideFloating(); return { ok: true } })
  invoke('app:quit', () => { isQuitting = true; app.quit(); return { ok: true } })
  invoke('settings:get', () => ({ ok: true, settings: publicSettings(), runtime: runtimeInfo }))
  invoke('settings:save', (payload) => saveSettings(payload))
}

function createTray() {
  try {
    const iconPath = path.join(__dirname, 'assets', 'icon.png')
    const image = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath).resize({ width: 20, height: 20 }) : nativeImage.createEmpty()
    tray = new Tray(image)
    tray.setToolTip(`${APP_NAME} · ${effectiveSettings().hotkey}`)
    const refresh = () => tray?.setContextMenu(Menu.buildFromTemplate([
      { label: `显示悬浮窗（${activeHotkey || effectiveSettings().hotkey}）`, click: () => showFloating('tray') },
      { label: '设置…', click: () => { showFloating('tray'); win?.webContents.send('forge:open-settings') } },
      { type: 'separator' },
      { label: '退出提示词锻炉', click: () => { isQuitting = true; app.quit() } },
    ]))
    refresh()
    tray.on('double-click', () => showFloating('tray'))
  } catch { tray = null }
}

async function createWindow() {
  const created = new BrowserWindow({
    width: PANEL_WIDTH, height: PANEL_HEIGHT, show: false, frame: false, transparent: true, hasShadow: false,
    backgroundColor: '#00000000', alwaysOnTop: true, resizable: false, maximizable: false, minimizable: false,
    fullscreenable: false, skipTaskbar: true,
    title: APP_NAME, icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, zoomFactor: DESKTOP_UI_SCALE },
  })
  win = created
  created.setAlwaysOnTop(true, 'floating')
  created.on('close', (event) => { if (!isQuitting) { event.preventDefault(); hideFloating() } })
  created.on('closed', () => { if (win === created) win = null })
  created.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  created.webContents.on('will-navigate', (event) => event.preventDefault())
  await created.loadFile(path.join(__dirname, 'renderer', 'index.html'))
  try { created.webContents.setZoomFactor(DESKTOP_UI_SCALE) } catch { /* webPreferences.zoomFactor 已生效 */ }
  if (process.env.PROMPT_FORGE_DEVTOOLS === '1') created.webContents.openDevTools({ mode: 'detach' })
}

async function bootstrap() {
  if (!app.requestSingleInstanceLock()) { app.quit(); return }
  app.on('second-instance', () => showFloating('second-instance'))
  await app.whenReady()
  app.setAppUserModelId('com.huanweide.promptforge')
  setupSessionAndIpc()
  await startLocalApi()
  try { registerHotkey(effectiveSettings().hotkey) } catch (error) { hotkeyError = safeMessage(error?.message || error); runtimeInfo.hotkeyOk = false; runtimeInfo.hotkeyError = hotkeyError }
  persistRuntime()
  createTray()
  // Windows 打包版的第一个 BrowserWindow 无法获得原生 TOPMOST 样式；保留一个永不显示的预热窗口，
  // 之后创建的悬浮球与主面板都是后续窗口，系统级置顶稳定生效。
  await createWindow()
  warmupWin = win
  win = null
  await createOrb()
  showOrb()
  app.on('activate', () => showFloating('activate'))
  app.on('before-quit', () => { isQuitting = true })
  app.on('will-quit', () => { clearTimeout(orbSaveTimer); globalShortcut.unregisterAll(); if (apiHandle) apiHandle.close().catch(() => {}); warmupWin = null; try { fs.rmSync(runtimePath, { force: true }) } catch { /* ignore */ } })
}

bootstrap().catch((error) => {
  try { fs.appendFileSync(path.join(dataDir, 'crash.log'), `[${new Date().toISOString()}] ${safeMessage(error?.stack || error)}\n`) } catch { /* ignore */ }
  app.exit(1)
})
