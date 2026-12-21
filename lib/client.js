/**
 * dsh-prompt-forge — 浏览器端。
 *
 * composer 右侧一枚龙头按钮。点它 → 小菜单选两档之一：「术语」（精修）或「增强」（补必要约束、交付与验收）。
 * 选中后龙头旋转等待，任务在宿主端后台跑：用户可以继续忙别的、切会话或离开页面；
 * 完成后结果自动贴回输入框，不需要复制或点「写回」。出错只在角落提示，不动原稿。
 *
 * 图标：game-icons.net 的 dragon-head（作者 Lorc，CC BY 3.0），已去底色、改成 currentColor，见 icon.svg。
 *
 * @module dsh-prompt-forge/client
 */

window.__ModuleLoader__.load({
  id: 'dsh-prompt-forge',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports

    'use strict'

    const React = require('react')
    const h = React.createElement

    /** 端点前缀。 */
    const API = '/prompt-forge'

    /** 只有两档：术语 / 增强；wild 是兼容旧接口的内部 id。 */
    const LEVELS = [
  { id: 'term', label: '术语', tip: '参考土豆姐 poteto 的 reframe：把口语换成真实专业术语并附白话解释，只替换说法、不加任务' },
  { id: 'wild', label: '增强', tip: '同样真正术语化，再只补必要约束、交付与验收；不乱加功能、交互或实现方案' },
    ]

    /** 本地暂存未完成任务：刷新或重开后回来接着取，不重复扣费。 */
    const STORAGE_KEY = 'dsh-prompt-forge.pending-job.v1'

    /** 龙头图标（game-icons.net / Lorc / CC BY 3.0，去掉底色与白色填充）。 */
    const DRAGON_PATH = 'M200.947 18.686c-6.98.087-14.64.774-22.85 1.9 27.57 20.468 51.098 45.25 67.594 70.527 1.66 0 3.312.012 4.958.047 18.066.39 35.487 2.906 53.217 7.2-15.695-28.457-29.935-50.19-47.45-63.22-13.817-10.278-30.063-16.168-52.52-16.454-.967-.013-1.95-.013-2.948 0zm-91.66 22.96c-.73-.002-1.46.006-2.195.022-14.045.31-29.36 3.92-46.86 11.13 56.18 18.807 106.985 50.468 133.907 83.585 18.377-5.13 29.44-14.72 36.454-28.817C195.84 78.18 168.118 56.19 140.65 46.96c-10.168-3.418-20.433-5.306-31.363-5.315zm-.203 52.786c-39.42 6.758-74.73 31.854-87.822 74.19v322.345h212.73C100.352 442.58 61.19 206.49 187.115 230.104c5.838-14.164 9.92-28.027 11.018-41.465l18.627 1.522c-1.684 20.592-8.828 40.49-18.033 59.943-.732 2.035-1.472 4.12-2.186 6.063 32.842 85.24 113.77 160.69 169.495 168.197.915.033 1.905-.002 2.953-.09 17.016 1.035 35.86-4.222 52.21-22.304l7.984-8.83-10.473-5.658c-6.507-3.515-14.29-7.094-18.167-10.925-1.938-1.916-2.793-3.47-3.074-5.194-.282-1.725-.13-4.227 2.23-8.578l10.673-19.656-21.484 6.222c-6.304 1.825-17.305-3.032-23.224-10.71-2.96-3.84-4.408-7.907-4.387-10.843.02-2.938.72-5.125 4.747-8.05l19.453-14.125-23.884-2.72c-9.974-1.137-16.37-6.658-19.17-12.294-2.802-5.634-2.312-10.084 1.375-13.31l12.204-10.677-15.358-5.205c-6.717-2.276-10.296-7.555-10.357-10.633-.028-1.373.238-2.666 1.843-4.476 10.93-2.39 21.258-.45 28.088 6.374 6.154 6.146 8.35 15.128 6.977 24.832 8.55-2.254 16.985-1.616 24.112 2.494 9.34 5.387 14.647 15.692 15.67 27.965 15.212-10.132 32.152-12.725 45.262-5.164 15.467 8.92 21.36 29.513 16.805 51.75 23.992-33.355 34.588-75.717 5.617-120.43-46.726-4.442-81.693-30.676-93.293-67.64-5.026-16.016-21.284-28.67-42-37.904l-.08.217c-29.74-10.823-55.575-17.35-82.604-18.733l.08.155c-2.294-.093-4.56-.16-6.762-.172-9.537 22.874-28.662 39.9-57.436 46.054l-5.906 1.262-3.576-4.864c-14.216-19.33-41.23-40.452-74.002-58.074zm156.215 65.26c27.927-.073 44.874 11.617 42.09 44.45-35.844 3.39-51.933-16.683-63.074-42.632 7.507-1.155 14.538-1.8 20.983-1.817zm48.407 66.363c3.708.07 7.14.994 10.014 2.812-1.51 1.102-2.898 2.28-4.16 3.543-5.246 5.24-8.087 12.122-7.956 18.742.183 9.322 5.27 17.184 12.68 22.56-3.14 8.103-2.452 17.455 1.407 25.22 3.813 7.668 10.54 14.273 19.302 18.398-1.445 3.366-2.375 6.862-2.4 10.33-.062 8.407 3.38 16.042 8.273 22.39 6.792 8.81 16.862 15.936 28.026 17.91-.183 2.18-.204 4.333.133 6.407 1.05 6.444 4.515 11.66 8.38 15.48 3.41 3.37 7.19 5.892 10.798 7.993-6.345 4.792-12.414 7.056-18.618 7.79-6.515-7.937-9.71-19.084-9.41-31.454-11.767 6.177-24.21 7.156-34.12 1.44-14.668-8.46-19.393-29.036-13.187-50.33-11.336 2.77-22.13.92-29.187-6.132-8.875-8.865-9.535-23.626-3.094-37.95-3.676-.615-6.963-2.166-9.525-4.725-8.808-8.798-5.773-26.09 6.776-38.626 7.843-7.835 17.546-11.957 25.87-11.8z'

    /** 注入一次样式（全局只做一次）。 */
    let styled = false
    function ensureStyles() {
      if (styled) return
      styled = true
      bindGlobal()
      const style = document.createElement('style')
      style.id = 'dsh-prompt-forge-style'
      style.textContent = `
.dsh-pf-btn { display:inline-flex; align-items:center; justify-content:center; width:30px; height:30px; border:0; border-radius:8px; background:transparent; cursor:pointer; padding:0; color:inherit; opacity:.62; transition:opacity .15s ease, background .15s ease, transform .15s ease, box-shadow .15s ease; }
.dsh-pf-btn:hover { opacity:1; background:rgba(127,127,127,.14); transform:translateY(-1px); }
.dsh-pf-btn.is-busy { opacity:1; cursor:progress; box-shadow:0 0 0 2px rgba(138,106,47,.20); }
.dsh-pf-btn.is-busy:hover { transform:none; }
.dsh-pf-btn svg { width:19px; height:19px; display:block; fill:currentColor; transform-origin:50% 50%; }
.dsh-pf-btn.is-busy svg { animation:dsh-pf-spin .9s linear infinite; }
@keyframes dsh-pf-spin { from { transform:rotate(0deg) } to { transform:rotate(360deg) } }
.dsh-pf-menu { position:fixed; z-index:2147483000; width:268px; max-width:calc(100vw - 16px); padding:6px; border-radius:12px; background:#fffdf7; color:#22201b; border:1px solid #e7dfcc; box-shadow:0 14px 40px rgba(0,0,0,.24); font:12.5px/1.5 -apple-system,"Segoe UI","Microsoft YaHei",system-ui,sans-serif; }
.dsh-pf-menu * { box-sizing:border-box; }
.dsh-pf-opt { display:flex; flex-direction:column; gap:1px; width:100%; text-align:left; border:0; background:transparent; border-radius:9px; padding:8px 10px; cursor:pointer; color:inherit; font:inherit; }
.dsh-pf-opt:hover { background:#f3ead6; }
.dsh-pf-opt-label { font-size:13.5px; font-weight:700; color:#2b2416; }
.dsh-pf-opt-tip { font-size:11.5px; color:#8b7f69; }
.dsh-pf-busybox { padding:9px 10px; display:flex; flex-direction:column; gap:3px; }
.dsh-pf-busytitle { font-size:13px; font-weight:700; color:#2b2416; }
.dsh-pf-busyhint { font-size:11.5px; color:#8b7f69; }
.dsh-pf-cancel { margin-top:6px; align-self:flex-start; border:1px solid #ddd3bd; background:#fff; border-radius:7px; padding:3px 10px; font-size:12px; cursor:pointer; color:#5a4a2c; }
.dsh-pf-cancel:hover { background:#f5efdf; }
.dsh-pf-toast { position:fixed; right:22px; bottom:22px; z-index:2147483001; max-width:min(440px, calc(100vw - 32px)); padding:9px 14px; border-radius:10px; background:#2a2418; color:#fbf4e4; box-shadow:0 12px 34px rgba(0,0,0,.28); font:12.5px/1.55 -apple-system,"Segoe UI","Microsoft YaHei",system-ui,sans-serif; opacity:0; transform:translateY(6px); pointer-events:none; transition:opacity .18s ease, transform .18s ease; }
.dsh-pf-toast.show { opacity:1; transform:translateY(0); }
.dsh-pf-toast.err { background:#7c241b; color:#fff1ee; }
@media (prefers-color-scheme: dark) {
  .dsh-pf-menu { background:#242119; color:#e8e3d6; border-color:#3d362a; box-shadow:0 14px 40px rgba(0,0,0,.5); }
  .dsh-pf-opt:hover { background:#332d21; }
  .dsh-pf-opt-label, .dsh-pf-busytitle { color:#f0e9d8; }
  .dsh-pf-opt-tip, .dsh-pf-busyhint { color:#a89a80; }
  .dsh-pf-cancel { background:#2b261d; border-color:#3d362a; color:#e8e3d6; }
  .dsh-pf-cancel:hover { background:#3a3325; }
  .dsh-pf-toast { background:#f0e6cf; color:#2a2418; }
  .dsh-pf-toast.err { background:#ffd9d2; color:#7c241b; }
  .dsh-pf-btn.is-busy { box-shadow:0 0 0 2px rgba(216,180,106,.25); }
}
`
      document.head.appendChild(style)
    }

    // ---------------------------------------------------------------- 全局状态
    // 任务跨越 React 重挂载：切会话、暂时离开不会丢旋转状态与结果。
    const g = { job: undefined, listeners: new Set(), pollingFor: undefined, startToken: 0 }
    let menuEl
    let toastEl
    let toastTimer
    let globalBound = false

    function emit() {
      for (const fn of [...g.listeners]) {
        try { fn() } catch { /* 一个订阅者出错不影响其他 */ }
      }
    }

    function saveJob() {
      try {
        if (g.job && g.job.jobId) {
          localStorage.setItem(STORAGE_KEY, JSON.stringify({
            jobId: g.job.jobId, level: g.job.level, sessionId: g.job.sessionId, startedAt: g.job.startedAt,
          }))
        } else {
          localStorage.removeItem(STORAGE_KEY)
        }
      } catch { /* 隐私模式 / 存储满：忽略 */ }
    }

    function clearJob() {
      g.job = undefined
      saveJob()
      emit()
    }

    function loadJob() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (!raw) return undefined
        const p = JSON.parse(raw)
        if (p && typeof p.jobId === 'string' && p.jobId !== '') return p
      } catch { /* 坏数据当没有 */ }
      return undefined
    }

    function isBusy(job) {
      return !!job && (job.status === 'starting' || job.status === 'running')
    }

    function labelOf(level) {
      return level === 'term' ? '术语' : '增强'
    }

    function bindGlobal() {
      if (globalBound) return
      globalBound = true
      document.addEventListener('pointerdown', (e) => {
        if (!menuEl) return
        if (e.target.closest && (e.target.closest('.dsh-pf-menu') || e.target.closest('.dsh-pf-btn'))) return
        closeMenu()
      }, true)
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeMenu()
      }, true)
    }

    // ---------------------------------------------------------------- 小菜单
    function closeMenu() {
      if (menuEl) { menuEl.remove(); menuEl = undefined }
    }

    /**
     * 在龙头按钮旁弹出小菜单：空闲时给两档选择，忙时给状态与取消。
     * @param {HTMLElement} anchor 按钮元素。
     * @param {object} options 菜单内容与回调。
     */
    function showMenu(anchor, options) {
      closeMenu()
      ensureStyles()
      const el = document.createElement('div')
      el.className = 'dsh-pf-menu'
      el.setAttribute('role', 'menu')
      if (options.mode === 'choose') {
        for (const lv of LEVELS) {
          const b = document.createElement('button')
          b.type = 'button'
          b.className = 'dsh-pf-opt'
          b.dataset.lv = lv.id
          b.title = lv.tip
          const strong = document.createElement('span')
          strong.className = 'dsh-pf-opt-label'
          strong.textContent = lv.label
          const small = document.createElement('span')
          small.className = 'dsh-pf-opt-tip'
          small.textContent = lv.tip
          b.append(strong, small)
          b.addEventListener('click', (ev) => { ev.stopPropagation(); options.onPick(lv.id) })
          el.appendChild(b)
        }
      } else {
        const box = document.createElement('div')
        box.className = 'dsh-pf-busybox'
        const title = document.createElement('div')
        title.className = 'dsh-pf-busytitle'
        title.textContent = labelOf(options.level) + '中… 龙头在转'
        const hint = document.createElement('div')
        hint.className = 'dsh-pf-busyhint'
        hint.textContent = '可以继续忙别的或离开页面，完成后自动贴入输入框。'
        box.append(title, hint)
        if (options.onCancel) {
          const c = document.createElement('button')
          c.type = 'button'
          c.className = 'dsh-pf-cancel'
          c.textContent = '取消这次'
          c.addEventListener('click', (ev) => { ev.stopPropagation(); options.onCancel() })
          box.appendChild(c)
        }
        el.appendChild(box)
      }
      document.body.appendChild(el)
      menuEl = el
      const r = anchor.getBoundingClientRect()
      const w = el.offsetWidth
      const hgt = el.offsetHeight
      let left = r.right - w
      if (left < 8) left = 8
      let top = r.top - hgt - 8
      if (top < 8) top = r.bottom + 8
      el.style.left = Math.round(left) + 'px'
      el.style.top = Math.round(top) + 'px'
    }

    // ---------------------------------------------------------------- 角落提示
    function showToast(text, opts) {
      ensureStyles()
      const error = !!(opts && opts.error)
      if (!toastEl) {
        toastEl = document.createElement('div')
        toastEl.className = 'dsh-pf-toast'
        toastEl.setAttribute('role', 'status')
        document.body.appendChild(toastEl)
      }
      toastEl.textContent = text
      toastEl.classList.toggle('err', error)
      toastEl.classList.add('show')
      clearTimeout(toastTimer)
      toastTimer = window.setTimeout(() => { if (toastEl) toastEl.classList.remove('show') }, error ? 8000 : 4500)
    }

    // ---------------------------------------------------------------- 任务
    async function fetchJson(url, init) {
      const res = await fetch(url, init)
      let json
      try { json = await res.json() } catch { throw new Error(`服务返回了无法解析的响应（HTTP ${res.status}）。`) }
      return { res, json }
    }

    function failJob(jobId, message, code) {
      if (!g.job || g.job.jobId !== jobId || g.job.status !== 'running') return
      g.job = { ...g.job, status: 'error', error: { code: code || 'upstream', message }, finishedAt: Date.now() }
      emit()
    }

    /** 轮询后台任务；与浏览器连接解耦，用户离开后宿主继续跑。 */
    async function pollJob(jobId) {
      if (g.pollingFor === jobId) return
      g.pollingFor = jobId
      let failures = 0
      try {
        while (g.job && g.job.jobId === jobId && g.job.status === 'running') {
          await new Promise((resolve) => window.setTimeout(resolve, 800))
          if (!g.job || g.job.jobId !== jobId || g.job.status !== 'running') return
          let out
          try {
            out = await fetchJson(API + '/job?id=' + encodeURIComponent(jobId), { cache: 'no-store' })
          } catch {
            failures += 1
            if (failures >= 4) { failJob(jobId, '连不上 DSH 宿主后台，结果未取回（原稿未改动）。', 'network'); return }
            continue
          }
          failures = 0
          const { res, json } = out
          if (res.status === 404 || json?.ok !== true) {
            failJob(jobId, json?.error?.message || `查询结果失败（HTTP ${res.status}）。`)
            return
          }
          const value = json.value
          if (!value || !g.job || g.job.jobId !== jobId) return
          if (value.status === 'done') {
            // 宿主返回 { status:'done', value:{ text, usage, elapsedMs, … } }；这里解包结果本体。
            g.job = { ...g.job, status: 'done', value: value.value || {}, finishedAt: Date.now() }
            emit()
            return
          }
          if (value.status === 'error') {
            g.job = { ...g.job, status: 'error', error: value.error || { message: '未知错误' }, finishedAt: Date.now() }
            emit()
            return
          }
        }
      } finally {
        if (g.pollingFor === jobId) g.pollingFor = undefined
      }
    }

    /** 从 localStorage 恢复未完成任务（刷新 / 重开页面后继续等，不重复扣费）。 */
    function resumePending() {
      if (g.job) return
      const p = loadJob()
      if (!p) return
      g.job = {
        jobId: p.jobId, status: 'running', level: p.level === 'term' ? 'term' : 'wild',
        sessionId: p.sessionId, startedAt: p.startedAt || Date.now(),
      }
      emit()
      void pollJob(p.jobId)
    }

    /** 提交一条新任务：先亮起龙头，POST 只负责拿任务号，随后轮询结果。 */
    async function startJob(input) {
      const startedAt = Date.now()
      const token = ++g.startToken
      g.job = { status: 'starting', level: input.level, sessionId: input.sessionId, startedAt }
      saveJob()
      emit()
      try {
        const { res, json } = await fetchJson(API + '/run', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text: input.text, level: input.level, sessionId: input.sessionId }),
        })
        if (!res.ok || json?.ok !== true) throw new Error(json?.error?.message || `请求失败（HTTP ${res.status}）。`)
        if (token !== g.startToken) return
        const jobId = json.value && json.value.jobId
        if (typeof jobId !== 'string' || jobId === '') throw new Error('服务没有返回任务 id。')
        g.job = { jobId, status: 'running', level: input.level, sessionId: input.sessionId, startedAt }
        saveJob()
        emit()
        void pollJob(jobId)
      } catch (error) {
        if (token !== g.startToken) return
        g.job = { status: 'error', level: input.level, startedAt, error: { code: 'request', message: String(error?.message || error) } }
        emit()
      }
    }

    async function cancelCurrent() {
      closeMenu()
      const job = g.job
      if (!isBusy(job)) return
      g.startToken += 1
      if (job.jobId) {
        try {
          await fetchJson(API + '/cancel', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ id: job.jobId }),
          })
        } catch { /* 取消失败也先停本地旋转；宿主端超时会自己收尾 */ }
      }
      clearJob()
      showToast('已取消，原稿没被改动。')
    }

    // ---------------------------------------------------------------- 按钮
    /** composer 右侧那枚龙头按钮。 */
    function ForgeButton(props) {
      ensureStyles()
      const { useInput, inputActions, sessionId } = props
      const draft = useInput((state) => (state !== null && typeof state === 'object' && typeof state.draft === 'string' ? state.draft : ''))
      const [, bump] = React.useState(0)

      React.useEffect(() => {
        const onChange = () => bump((n) => n + 1)
        g.listeners.add(onChange)
        resumePending()
        bump((n) => n + 1)
        return () => { g.listeners.delete(onChange) }
      }, [])

      // 结果完成：同一会话的输入框自动贴上结果，角标报 token 与耗时；不弹面板。
      const job = g.job
      const rev = React.useRef(0)
      rev.current += 1
      React.useEffect(() => {
        const current = g.job
        if (!current) return
        const sameSession = !current.sessionId || !sessionId || current.sessionId === sessionId
        if (current.status === 'done') {
          if (!sameSession) return
          const value = current.value || {}
          const result = typeof value.text === 'string' ? value.text : ''
          if (result !== '') {
            inputActions.setDraft(result)
            const secs = Math.round(((value.elapsedMs || 0) / 100) / 10)
            const total = value.usage && typeof value.usage.totalTokens === 'number'
              ? ' · ' + value.usage.totalTokens.toLocaleString('en-US') + ' tokens'
              : ''
            showToast(labelOf(current.level) + '完成 · ' + secs + 's' + total + ' · 已贴入输入框')
          }
          clearJob()
        } else if (current.status === 'error') {
          showToast(labelOf(current.level) + '失败：' + (current.error?.message || '未知错误') + '（原稿未改动）', { error: true })
          clearJob()
        }
      }, [rev.current, sessionId, inputActions])

      const busy = isBusy(job)
      const onClick = React.useCallback((event) => {
        const anchor = event.currentTarget
        const current = g.job
        if (isBusy(current)) {
          showMenu(anchor, {
            mode: 'busy', level: current.level,
            onCancel: current.status === 'running' ? () => { void cancelCurrent() } : undefined,
          })
          return
        }
        const text = String(draft || '').trim()
        if (text === '') { showToast('先在输入框写一句需求，再点龙头。'); return }
        showMenu(anchor, {
          mode: 'choose',
          onPick: (level) => {
            closeMenu()
            void startJob({ text, level, sessionId: typeof sessionId === 'string' ? sessionId : undefined })
          },
        })
      }, [draft, sessionId])

      return h(
        'button',
        {
          type: 'button',
          className: 'dsh-pf-btn' + (busy ? ' is-busy' : ''),
    title: busy ? (labelOf(job.level) + '中… 可离开，完成后自动贴入输入框') : '提示词锻炉：术语 / 增强（两档都真正术语化；先写一句需求，再点龙头）',
          'aria-label': '提示词锻炉',
          'aria-busy': busy ? 'true' : 'false',
          onClick,
        },
        h('span', {
          'aria-hidden': true,
          style: { display: 'flex' },
          dangerouslySetInnerHTML: {
            __html: '<svg viewBox="0 0 512 512"><path d="' + DRAGON_PATH + '"/></svg>',
          },
        }),
      )
    }

    /** 无硬性依赖：服务缺席时降级，不阻塞宿主启动。 */
    exports.inject = []

    /**
     * 挂载浏览器端。
     * @param {object} ctx 客户端 cordis 上下文。
     */
    exports.apply = function apply(ctx) {
      ctx.inject(['slots'], (slotsCtx) => {
        const slots = slotsCtx.slots
        return slots.inject('conversation.input.right', () => {
          try {
            return slots.register(
              { name: 'conversation.input.right', id: 'prompt-forge', order: 65 },
              ForgeButton,
            )
          } catch {
            return () => {}
          }
        })
      })
    }

    return module.exports
  },
})
