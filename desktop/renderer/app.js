/* global window, document */
const api = window.forge
const $ = (id) => document.getElementById(id)
const els = {
  versionLabel: $('versionLabel'), hotkeyPill: $('hotkeyPill'), settingsBtn: $('settingsBtn'), hideBtn: $('hideBtn'),
  sourceInput: $('sourceInput'), charCount: $('charCount'), pasteBtn: $('pasteBtn'),
  termBtn: $('termBtn'), wildBtn: $('wildBtn'), errorBanner: $('errorBanner'), errorTitle: $('errorTitle'), errorText: $('errorText'), errorClose: $('errorClose'),
  resultKind: $('resultKind'), clipboardChip: $('clipboardChip'), clipboardText: $('clipboardText'),
  idleState: $('idleState'), busyState: $('busyState'), busyTitle: $('busyTitle'), cancelBtn: $('cancelBtn'),
  resultText: $('resultText'), resultMeta: $('resultMeta'), metaVersion: $('metaVersion'), metaModel: $('metaModel'), metaTiming: $('metaTiming'),
  undoBtn: $('undoBtn'), redoBtn: $('redoBtn'), copyBtn: $('copyBtn'), historyDots: $('historyDots'),
  apiStatus: $('apiStatus'), apiStatusText: $('apiStatusText'), toast: $('toast'),
  settingsView: $('settingsView'), settingsClose: $('settingsClose'), settingsCancel: $('settingsCancel'), settingsSave: $('settingsSave'), settingsError: $('settingsError'),
  setBaseUrl: $('setBaseUrl'), setModel: $('setModel'), setEffort: $('setEffort'), setApiKey: $('setApiKey'), keyHint: $('keyHint'), clearKeyRow: $('clearKeyRow'), clearKey: $('clearKey'),
  setHotkey: $('setHotkey'), recordHotkey: $('recordHotkey'), hotkeyHelp: $('hotkeyHelp'), setPort: $('setPort'), endpointText: $('endpointText'),
}

let state = null
let runtime = null
let settings = null
let editing = false
let inputTimer = null
let inputEpoch = 0
let toastTimer = null
let dismissedErrorRevision = -1
let capturingHotkey = false
let savingSettings = false
let lastRenderedDraft = ''
const appEl = $('app')
let unfoldTimer = null

function playUnfold() {
  clearTimeout(unfoldTimer)
  document.body.classList.remove('unfold-prep', 'folding', 'unfolding')
  void appEl.offsetWidth
  document.body.classList.add('unfolding')
  const ms = Number(getComputedStyle(document.documentElement).getPropertyValue('--forge-unfold-ms').replace('ms', '').trim()) || 420
  unfoldTimer = setTimeout(() => document.body.classList.remove('unfolding'), ms + 60)
}

function showToast(message, kind = 'info') {
  clearTimeout(toastTimer)
  els.toast.textContent = message
  els.toast.className = `toast show${kind === 'error' ? ' error' : ''}`
  toastTimer = setTimeout(() => { els.toast.className = 'toast' }, 2600)
}

function updateCharCount() {
  const count = [...els.sourceInput.value].length
  els.charCount.textContent = `${count.toLocaleString('en-US')} / 12,000`
  els.charCount.classList.toggle('over', count > 12000)
}

function applyState(next, { forceInput = false } = {}) {
  if (!next) return
  state = next
  if ((forceInput || (!editing && inputTimer === null)) && els.sourceInput.value !== state.draft) {
    els.sourceInput.value = state.draft
    lastRenderedDraft = state.draft
  }
  render()
}

function setDotVisible(el, visible) { if (el) el.style.display = visible ? '' : 'none' }

function renderClipboard() {
  const last = state.lastClipboard
  let cls = 'idle'; let text = state.resultText === null && state.draft.trim() ? '等待生成' : '尚未写入'
  if (last) {
    if (!last.written) { cls = 'warn'; text = '写回剪贴板失败' }
    else if (!last.matched) { cls = 'warn'; text = '写入后回读不一致' }
    else {
      cls = 'ok'
      text = last.action === 'generated' ? '结果已写入剪贴板'
        : last.action === 'undo' ? '已回退并写回剪贴板'
        : last.action === 'redo' ? '已重做并写回剪贴板' : '已复制到剪贴板'
    }
  }
  els.clipboardChip.className = `clip-chip ${cls}`
  els.clipboardText.textContent = text
}

function renderHistory() {
  els.historyDots.replaceChildren()
  const versions = state.versions || []
  if (versions.length === 0) return
  const base = document.createElement('span')
  base.className = `dot${state.cursor < 0 ? ' current' : ' done'}`
  base.title = '原输入基线'
  els.historyDots.append(base)
  versions.forEach((v, i) => {
    const dot = document.createElement('span')
    dot.className = `dot${i === state.cursor ? ' current' : (i < state.cursor ? ' done' : '')}`
    dot.title = `${v.levelLabel} · ${v.label}`
    els.historyDots.append(dot)
  })
  const label = document.createElement('span')
  label.className = 'baseline-label'
  label.textContent = state.cursor < 0 ? '原输入基线 · 可重做' : `${versions[state.cursor].label} / 共 ${versions.length} 版`
  els.historyDots.append(label)
}

function renderError() {
  const error = state.lastError
  if (!error || state.revision === dismissedErrorRevision) { els.errorBanner.hidden = true; return }
  els.errorBanner.hidden = false
  els.errorTitle.textContent = error.code === 'cancelled' ? '已取消，什么都没丢'
    : error.code === 'unconfigured' ? '先配置模型 API Key' : '这次没锻成'
  els.errorText.textContent = error.message
}

function render() {
  if (!state) return
  updateCharCount()
  const busy = state.busy
  els.sourceInput.disabled = busy
  // 忙碌时 draft 不会被模型结果替换；只在初始化 / 外部读剪贴板 / 回退失败等由主进程确认后同步。
  if (!editing && inputTimer === null && !busy && els.sourceInput.value !== state.draft) els.sourceInput.value = state.draft
  const hasInput = state.draft.trim() !== ''
  els.termBtn.disabled = busy || !hasInput
  els.wildBtn.disabled = busy || !hasInput
  for (const btn of [els.termBtn, els.wildBtn]) {
    const level = btn.dataset.level
    btn.setAttribute('aria-pressed', String(state.level === level))
    btn.classList.toggle('busy', busy && state.activeRun?.level === level)
  }
  els.pasteBtn.disabled = busy

  if (runtime) {
    els.versionLabel.textContent = runtime.version || '0.5.0'
    const hot = runtime.hotkeyOk && runtime.hotkey
    els.hotkeyPill.textContent = hot || '热键未注册'
    els.hotkeyPill.title = runtime.hotkeyOk ? '全局热键，应用不在前台也会唤起' : (runtime.hotkeyError || '全局热键未注册，请打开设置换一个组合键')
    els.hotkeyPill.classList.toggle('warn', !runtime.hotkeyOk)
    const apiInfo = runtime.api
    if (apiInfo?.ok) {
      els.apiStatus.className = 'api-status ok'
      els.apiStatusText.textContent = `本地接口 :${apiInfo.port} 在线`
      els.apiStatus.title = `${apiInfo.url}/v1/rewrite · 点击查看 HTTP / MCP / CLI 接入方式`
    } else {
      els.apiStatus.className = 'api-status bad'
      els.apiStatusText.textContent = '本地接口未启动'
      els.apiStatus.title = apiInfo?.error || '打开设置查看本地接口配置'
    }
  }
  renderError()

  if (busy) {
    els.idleState.hidden = true
    els.resultText.hidden = true
    els.busyState.hidden = false
    els.busyTitle.textContent = state.activeRun?.level === 'term' ? '正在精修术语与原话…' : '正在增强提示词…'
    els.resultKind.hidden = true
    els.resultMeta.hidden = true
  } else if (state.resultText !== null) {
    els.idleState.hidden = true
    els.busyState.hidden = true
    els.resultText.hidden = false
    els.resultText.textContent = state.resultText
    const originalView = state.displayKind === 'original'
    els.resultText.classList.toggle('original-view', originalView)
    els.resultKind.hidden = false
    els.resultKind.className = `kind-badge${originalView ? ' original' : ''}`
    els.resultKind.textContent = originalView ? '原输入 · 基线' : `${state.activeVersion?.levelLabel || ''}档 · ${state.activeVersion?.label || ''}`
    const version = state.activeVersion
    if (version) {
      els.resultMeta.hidden = false
      els.metaVersion.textContent = originalView ? '已回到原输入' : `${version.levelLabel} · ${version.label}`
      els.metaModel.textContent = version.model || ''
      const timing = []
      if (version.elapsedMs !== null && version.elapsedMs !== undefined) timing.push(`${(version.elapsedMs / 1000).toFixed(version.elapsedMs < 10000 ? 1 : 0)}s`)
      const total = Number(version.usage?.totalTokens) || 0
      if (total > 0) timing.push(`${total.toLocaleString('en-US')} tokens`)
      els.metaTiming.textContent = timing.join(' · ')
      const dots = els.resultMeta.querySelectorAll('.meta-dot')
      setDotVisible(dots[0], !!els.metaModel.textContent)
      setDotVisible(dots[1], !!els.metaTiming.textContent)
    } else { els.resultMeta.hidden = true }
  } else {
    els.idleState.hidden = false
    els.busyState.hidden = true
    els.resultText.hidden = true
    els.resultKind.hidden = true
    els.resultMeta.hidden = true
  }
  els.undoBtn.disabled = !state.canUndo
  els.redoBtn.disabled = !state.canRedo
  els.copyBtn.disabled = busy || state.resultText === null
  renderClipboard()
  renderHistory()
}

async function refreshState() {
  const res = await api.getState()
  if (res?.ok) applyState(res.state, { forceInput: !editing && inputTimer === null })
}

function scheduleDraftSync() {
  editing = true
  const epoch = ++inputEpoch
  clearTimeout(inputTimer)
  inputTimer = setTimeout(async () => {
    inputTimer = null
    const value = els.sourceInput.value
    try {
      const res = await api.setDraft(value)
      if (epoch !== inputEpoch || els.sourceInput.value !== value) return
      editing = false
      if (res.ok) { state = res.state; render() }
      else if (state?.busy) { showToast('正在生成，原话暂时锁定；可先取消生成。') }
    } catch { if (epoch === inputEpoch) { editing = false; showToast('同步原话失败，请重试。', 'error') } }
  }, 70)
}

async function flushDraft() {
  clearTimeout(inputTimer)
  inputTimer = null
  inputEpoch += 1
  const value = els.sourceInput.value
  const res = await api.setDraft(value)
  editing = false
  if (res.ok) { state = res.state; render() }
  else { showToast(res.error?.message || '原话同步失败。', 'error') }
  return res.ok
}

async function generate(level) {
  if (!state || state.busy) return
  if (!(await flushDraft())) return
  editing = false
  let res
  try { res = await api.generate(level) } catch {
    await refreshState()
    showToast('生成中断，原输入还在。', 'error')
    return
  }
  if (res.state) { state = res.state; render() }
  if (!res.ok) {
    await refreshState()
    if (res.error?.code === 'cancelled') showToast('已取消，原输入和剪贴板保持原样。')
    return
  }
  if (res.matched) showToast(`${level === 'term' ? '术语档' : '增强档'}已完成，结果已进剪贴板。`)
  else showToast('结果已生成，但回读剪贴板不一致，请检查是否被其他程序占用。', 'error')
}

async function pasteClipboard() {
  if (!state || state.busy) return
  clearTimeout(inputTimer); inputTimer = null; inputEpoch += 1
  const res = await api.pasteClipboard()
  if (!res.ok) { showToast(res.error?.message || '读剪贴板失败。', 'error'); return }
  editing = false
  state = res.state
  els.sourceInput.value = state.draft
  render()
  els.sourceInput.focus()
  els.sourceInput.setSelectionRange(state.draft.length, state.draft.length)
  showToast('已从剪贴板读入原话。')
}

async function undo() {
  if (!state || state.busy) return
  const res = await api.undo()
  if (res.state) state = res.state
  render()
  if (!res.ok) { showToast(res.error?.message || '回退失败。', 'error'); await refreshState(); return }
  if (!res.changed) { if (res.reason === 'already_original') showToast('已经是最初的原输入了。'); return }
  const label = res.target?.kind === 'original' ? '原输入' : (res.target?.version?.label || '上一版')
  showToast(`已回退到 ${label}${res.matched ? '，剪贴板已同步。' : '，但回读剪贴板不一致。'}`, res.matched ? 'info' : 'error')
}

async function redo() {
  if (!state || state.busy) return
  const res = await api.redo()
  if (res.state) state = res.state
  render()
  if (!res.ok) { showToast(res.error?.message || '重做失败。', 'error'); await refreshState(); return }
  if (!res.changed) return
  showToast(`已恢复到 ${res.target?.version?.label || '下一版'}${res.matched ? '，剪贴板已同步。' : '。'}`)
}

async function copyCurrent() {
  const res = await api.copyCurrent()
  if (res.state) state = res.state
  render()
  if (!res.ok) showToast(res.error?.message || '复制失败。', 'error')
  else showToast(res.matched ? '当前版本已再复制到剪贴板。' : '已写入，但回读不一致。', res.matched ? 'info' : 'error')
}

function setLocked(input, locked, hint) {
  input.disabled = !!locked
  if (locked && hint) input.title = hint
  else input.removeAttribute('title')
}

function fillSettings() {
  if (!settings) return
  els.setBaseUrl.value = settings.baseUrl
  els.setModel.value = settings.model
  els.setEffort.value = settings.reasoningEffort
  els.setApiKey.value = ''
  els.setApiKey.type = 'password'
  const locked = settings.locked || {}
  setLocked(els.setBaseUrl, locked.baseUrl, '由环境变量管理')
  setLocked(els.setModel, locked.model, '由环境变量管理')
  setLocked(els.setEffort, !!locked.reasoningEffort, '由环境变量管理')
  setLocked(els.setApiKey, locked.apiKey, '由环境变量管理')
  if (locked.apiKey) { els.setApiKey.placeholder = '由环境变量 PROMPT_FORGE_API_KEY 提供'; els.keyHint.textContent = '· 环境变量' }
  else if (settings.apiKeySource === 'encrypted') { els.setApiKey.placeholder = '已安全保存 · 留空不修改'; els.keyHint.textContent = '· 已加密保存' }
  else { els.setApiKey.placeholder = 'sk-…'; els.keyHint.textContent = '· 尚未配置' }
  const canClear = settings.apiKeySource === 'encrypted' && !locked.apiKey
  els.clearKeyRow.hidden = !canClear
  els.clearKey.checked = false
  els.setHotkey.value = settings.hotkey
  setLocked(els.setHotkey, locked.hotkey, '由环境变量管理')
  els.recordHotkey.disabled = !!locked.hotkey
  els.setPort.value = settings.apiPort
  setLocked(els.setPort, locked.apiPort, '由环境变量管理')
  els.endpointText.textContent = runtime?.api?.ok ? `${runtime.api.url}` : `端口 ${settings.apiPort}（尚未启动）`
  els.settingsError.hidden = true
  capturingHotkey = false
  els.recordHotkey.textContent = '录制热键'
  els.recordHotkey.classList.remove('recording')
  els.hotkeyHelp.textContent = '点「录制热键」后直接按组合键，例如 Alt+Shift+F 或 Ctrl+Alt+Space。至少需要一个普通按键。'
}

async function openSettings() {
  const res = await api.getSettings()
  if (!res.ok) { showToast(res.error?.message || '读取设置失败。', 'error'); return }
  settings = res.settings
  runtime = res.runtime || runtime
  fillSettings()
  els.settingsView.hidden = false
  els.settingsClose.focus()
}

function closeSettings() {
  if (savingSettings) return
  els.settingsView.hidden = true
  capturingHotkey = false
  els.settingsError.hidden = true
}

function keyFromEvent(e) {
  if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3)
  if (/^Digit[0-9]$/.test(e.code)) return e.code.slice(5)
  if (/^F([1-9]|1\d|2[0-4])$/.test(e.code)) return e.code
  const map = {
    Space: 'Space', Enter: 'Return', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete',
    ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
    Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert',
    Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'",
    Comma: ',', Period: '.', Slash: '/', Backquote: '`', NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult', NumpadDivide: 'numdiv', NumpadDecimal: 'numdec',
  }
  return map[e.code] || null
}

async function saveSettings() {
  if (savingSettings) return
  savingSettings = true
  els.settingsSave.disabled = true
  els.settingsSave.textContent = '保存中…'
  els.settingsError.hidden = true
  const payload = {
    baseUrl: els.setBaseUrl.value.trim(),
    model: els.setModel.value.trim(),
    reasoningEffort: els.setEffort.value,
    hotkey: els.setHotkey.value.trim(),
    apiPort: Number(els.setPort.value),
    clearApiKey: els.clearKey.checked,
  }
  if (els.setApiKey.value.trim() !== '') payload.apiKey = els.setApiKey.value.trim()
  let res
  try { res = await api.saveSettings(payload) } catch { res = { ok: false, error: { message: '保存时出了意外，请重试。' } } }
  savingSettings = false
  els.settingsSave.disabled = false
  els.settingsSave.textContent = '保存设置'
  if (!res.ok) {
    els.settingsError.textContent = res.error?.message || '保存失败。'
    els.settingsError.hidden = false
    return
  }
  runtime = res.runtime || runtime
  settings = res.settings || settings
  els.settingsView.hidden = true
  render()
  showToast('设置已保存。')
}

async function onKeyDown(e) {
  if (capturingHotkey) {
    e.preventDefault(); e.stopPropagation()
    if (e.key === 'Escape') {
      capturingHotkey = false; els.recordHotkey.textContent = '录制热键'; els.recordHotkey.classList.remove('recording')
      els.hotkeyHelp.textContent = '已取消录制，热键未改动。'
      return
    }
    const key = keyFromEvent(e)
    if (!key || e.repeat) return
    const mods = []
    if (e.ctrlKey) mods.push('Ctrl')
    if (e.altKey) mods.push('Alt')
    if (e.shiftKey) mods.push('Shift')
    if (e.metaKey) mods.push('Super')
    if (mods.length === 0 && !/^F([1-9]|1\d|2[0-4])$/.test(key)) {
      els.hotkeyHelp.textContent = '普通按键需要搭配至少一个修饰键（如 Alt+Q），或单按 F1–F12。请重新输入。'
      return
    }
    els.setHotkey.value = [...mods, key].join('+')
    capturingHotkey = false
    els.recordHotkey.textContent = '重新录制'
    els.recordHotkey.classList.remove('recording')
    els.hotkeyHelp.textContent = `已录制 ${els.setHotkey.value}；保存后立即生效。`
    return
  }
  if (!els.settingsView.hidden) { if (e.key === 'Escape') { e.preventDefault(); closeSettings() } return }
  if (e.key === 'Escape') { e.preventDefault(); await api.hide(); return }
  if (e.altKey && e.key === 'Backspace') { e.preventDefault(); await undo(); return }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); await redo(); return }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); await generate(state?.level || 'wild') }
}

els.sourceInput.addEventListener('input', () => { updateCharCount(); scheduleDraftSync() })
els.sourceInput.addEventListener('compositionstart', () => { editing = true })
els.sourceInput.addEventListener('compositionend', () => { scheduleDraftSync() })
els.pasteBtn.addEventListener('click', pasteClipboard)
els.termBtn.addEventListener('click', () => generate('term'))
els.wildBtn.addEventListener('click', () => generate('wild'))
els.cancelBtn.addEventListener('click', async () => { const res = await api.cancel(); showToast(res.cancelled ? '正在取消…' : '当前没有进行中的请求。') })
els.undoBtn.addEventListener('click', undo)
els.redoBtn.addEventListener('click', redo)
els.copyBtn.addEventListener('click', copyCurrent)
els.hideBtn.addEventListener('click', () => api.hide())
els.errorClose.addEventListener('click', () => { dismissedErrorRevision = state?.revision ?? -1; els.errorBanner.hidden = true })
els.settingsBtn.addEventListener('click', openSettings)
els.apiStatus.addEventListener('click', openSettings)
els.settingsClose.addEventListener('click', closeSettings)
els.settingsCancel.addEventListener('click', closeSettings)
els.settingsSave.addEventListener('click', saveSettings)
els.recordHotkey.addEventListener('click', () => {
  if (els.recordHotkey.disabled) return
  capturingHotkey = !capturingHotkey
  els.recordHotkey.classList.toggle('recording', capturingHotkey)
  els.recordHotkey.textContent = capturingHotkey ? '请按组合键…' : '录制热键'
  els.hotkeyHelp.textContent = capturingHotkey ? '正在录制：直接按新组合键；Esc 取消。' : '点「录制热键」后直接按组合键，例如 Alt+Shift+F 或 Ctrl+Alt+Space。'
})
document.addEventListener('keydown', onKeyDown, true)

api.onState((next) => applyState(next))
api.onPrepareUnfold((payload) => {
  clearTimeout(unfoldTimer)
  const root = document.documentElement.style
  root.setProperty('--forge-origin-x', `${Number(payload?.originX) || 0}px`)
  root.setProperty('--forge-origin-y', `${Number(payload?.originY) || 0}px`)
  if (Number(payload?.duration) > 0) root.setProperty('--forge-unfold-ms', `${Number(payload.duration)}ms`)
  document.body.classList.remove('unfolding', 'folding')
  document.body.classList.add('unfold-prep')
})
api.onFold((payload) => {
  clearTimeout(unfoldTimer)
  const root = document.documentElement.style
  if (Number(payload?.duration) > 0) root.setProperty('--forge-fold-ms', `${Number(payload.duration)}ms`)
  document.body.classList.remove('unfold-prep', 'unfolding')
  void appEl.offsetWidth
  document.body.classList.add('folding')
})
api.onShown(async (payload) => {
  playUnfold()
  if (payload?.bootstrapped) {
    const fresh = await api.getState()
    if (fresh?.ok) applyState(fresh.state, { forceInput: true })
    showToast('已把剪贴板里的文字带入原话框，原话不会被结果覆盖。')
  }
  els.sourceInput.focus()
  if (state?.draft) { try { els.sourceInput.setSelectionRange(state.draft.length, state.draft.length) } catch { /* ignore */ } }
})
api.onOpenSettings(() => { if (els.settingsView.hidden) openSettings() })

;(async () => {
  try {
    const [stateRes, runtimeRes] = await Promise.all([api.getState(), api.getRuntime()])
    runtime = runtimeRes.runtime || runtimeRes
    if (runtimeRes.ok === false) runtime = runtimeRes.error ? runtime : runtimeRes
    applyState(stateRes.state, { forceInput: true })
    if (els.sourceInput.value === '') els.sourceInput.focus()
  } catch { showToast('加载桌面界面失败，请重开应用。', 'error') }
})()
