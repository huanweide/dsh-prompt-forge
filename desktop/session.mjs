/** 可单测的悬浮窗会话：原话、版本时间线与忙碌状态。所有写操作都在主进程。 */
import { ForgeError, parseLevel, safeMessage, validateSource } from './core.mjs'

const cloneVersion = (v) => v ? structuredClone(v) : null

export class SessionState {
  constructor({ now = () => Date.now(), maxVersions = 50, onChange = () => {} } = {}) {
    this.now = now
    this.maxVersions = Math.max(2, Number(maxVersions) || 50)
    this.onChange = onChange
    this.draft = ''
    this.originalInput = null
    this.level = 'wild'
    this.busy = false
    this.activeRun = null
    this.versions = []
    this.cursor = -1
    this.seq = 0
    this.lastError = null
    this.lastClipboard = null
    this.revision = 0
  }

  emit() { try { this.onChange(this.snapshot()) } catch { /* 窗口销毁时忽略推送失败 */ } }

  get activeVersion() { return this.cursor >= 0 ? this.versions[this.cursor] : null }

  /** 有结果时显示当前版本；回退到基线后显示原输入；尚未生成时没有结果。 */
  get resultText() {
    if (this.cursor >= 0) return this.versions[this.cursor].text
    return this.versions.length > 0 ? this.originalInput : null
  }

  snapshot() {
    const active = this.activeVersion
    return {
      draft: this.draft,
      level: this.level,
      busy: this.busy,
      phase: this.busy ? 'generating' : (this.lastError ? 'error' : (this.resultText !== null ? 'ready' : 'idle')),
      activeRun: this.activeRun ? { ...this.activeRun } : null,
      versions: this.versions.map(cloneVersion),
      cursor: this.cursor,
      resultText: this.resultText,
      displayKind: this.cursor >= 0 ? 'result' : (this.versions.length > 0 ? 'original' : null),
      activeVersion: cloneVersion(active),
      canUndo: !this.busy && this.cursor >= 0,
      canRedo: !this.busy && this.cursor < this.versions.length - 1,
      hasOriginal: this.originalInput !== null,
      lastError: this.lastError,
      lastClipboard: this.lastClipboard,
      revision: this.revision,
    }
  }

  touch() { this.revision += 1 }

  /** 只在原话框为空时，从系统剪贴板带入原稿；已有输入绝不覆盖。 */
  bootstrapFromClipboard(text) {
    if (this.busy || this.draft !== '') return false
    if (typeof text !== 'string' || text.trim() === '') return false
    this.draft = text
    this.originalInput = null
    this.versions = []
    this.cursor = -1
    this.lastError = null
    this.lastClipboard = null
    this.touch()
    this.emit()
    return true
  }

  /** 手动编辑原话会开始一条全新的撤销时间线；原输入仍留在输入框，不被结果覆盖。 */
  setDraft(text) {
    if (this.busy) throw new ForgeError('busy', '正在生成中，稍等或先取消；原输入不会被覆盖。', 409)
    if (typeof text !== 'string') throw new ForgeError('invalid_text', '原话必须是文本。', 400)
    if (text === this.draft) return false
    this.draft = text
    this.originalInput = null
    this.versions = []
    this.cursor = -1
    this.lastError = null
    this.lastClipboard = null
    this.touch()
    this.emit()
    return true
  }

  /** 明确的“读剪贴板”动作：用剪贴板文字替换当前原话并重置时间线。 */
  pasteFromClipboard(text) {
    if (typeof text !== 'string') throw new ForgeError('clipboard_empty', '剪贴板里没有文本。', 400)
    if (text === '') throw new ForgeError('clipboard_empty', '剪贴板里没有文本。', 400)
    this.setDraft(text)
    return true
  }

  setLevel(level) {
    const tier = parseLevel(level)
    if (tier === this.level) return false
    this.level = tier
    this.touch()
    this.emit()
    return true
  }

  beginGeneration({ level, requestId }) {
    if (this.busy) throw new ForgeError('busy', '上一次生成还没结束；原稿未被改动。', 409)
    const tier = parseLevel(level ?? this.level)
    const baseText = validateSource(this.draft)
    this.level = tier
    this.busy = true
    this.lastError = null
    this.activeRun = { requestId, level: tier, baseText, startedAt: this.now() }
    this.touch()
    this.emit()
    return { requestId, level: tier, baseText }
  }

  isCurrent(requestId) { return !!this.activeRun && this.activeRun.requestId === requestId }

  completeGeneration(requestId, result) {
    if (!this.isCurrent(requestId)) return null
    const run = this.activeRun
    if (this.draft !== run.baseText) {
      this.failGeneration(requestId, { code: 'source_changed', message: '生成期间原话发生了变化，本次结果未采用。' })
      return null
    }
    if (this.originalInput === null) this.originalInput = run.baseText
    const kept = this.cursor >= 0 ? this.versions.slice(0, this.cursor + 1) : []
    const version = {
      id: ++this.seq,
      label: `v${this.seq}`,
      level: run.level,
      levelLabel: run.level === 'term' ? '术语' : '增强',
      text: result.text,
      baseText: run.baseText,
      createdAt: this.now(),
      elapsedMs: result.elapsedMs ?? null,
      model: result.model ?? '',
      finishReason: result.finishReason ?? null,
      usage: result.usage ? { ...result.usage } : null,
    }
    let versions = [...kept, version]
    if (versions.length > this.maxVersions) versions = versions.slice(-this.maxVersions)
    this.versions = versions
    this.cursor = this.versions.length - 1
    this.busy = false
    this.activeRun = null
    this.lastError = null
    this.touch()
    this.emit()
    return cloneVersion(version)
  }

  failGeneration(requestId, error) {
    if (!this.isCurrent(requestId)) return false
    this.busy = false
    this.activeRun = null
    this.lastError = { code: error?.code || 'error', message: safeMessage(error?.message || error) }
    this.touch()
    this.emit()
    return true
  }

  /** 撤销只移动版本指针，不修改 draft / originalInput。 */
  undo() {
    if (this.busy) throw new ForgeError('busy', '正在生成中，不能回退；原稿未改动。', 409)
    if (this.cursor < 0) {
      return { changed: false, reason: 'already_original', text: this.resultText ?? this.draft, cursor: this.cursor }
    }
    this.cursor -= 1
    const version = this.activeVersion
    const text = this.cursor >= 0 ? version.text : this.originalInput
    this.touch()
    this.emit()
    return {
      changed: true,
      action: 'undo',
      text,
      target: { kind: this.cursor >= 0 ? 'result' : 'original', version: cloneVersion(version) },
      cursor: this.cursor,
    }
  }

  redo() {
    if (this.busy) throw new ForgeError('busy', '正在生成中，不能重做；原稿未改动。', 409)
    if (this.cursor >= this.versions.length - 1) {
      return { changed: false, reason: 'already_latest', text: this.resultText ?? this.draft, cursor: this.cursor }
    }
    this.cursor += 1
    const version = this.activeVersion
    this.touch()
    this.emit()
    return {
      changed: true,
      action: 'redo',
      text: version.text,
      target: { kind: 'result', version: cloneVersion(version) },
      cursor: this.cursor,
    }
  }

  markClipboard(action, matched) {
    this.lastClipboard = {
      written: true,
      matched: !!matched,
      action,
      versionId: this.activeVersion?.id ?? null,
      kind: this.cursor >= 0 ? 'result' : (this.versions.length > 0 ? 'original' : 'source'),
      writtenAt: this.now(),
    }
    this.touch()
    this.emit()
  }

  markClipboardFailed(action, error) {
    this.lastClipboard = { written: false, matched: false, action, error: safeMessage(error?.message || error) }
    this.touch()
    this.emit()
  }
}
