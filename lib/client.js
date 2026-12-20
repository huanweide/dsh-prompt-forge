/**
 * dsh-prompt-forge — 浏览器端。
 *
 * 在 composer 右侧（conversation.input.right，order 65，紧挨着 ✨ 那个按钮）
 * 注册一枚龙头按钮。点它：读当前草稿 → POST /prompt-forge/run → 结果面板
 * 三档切换（术语 / 锻造 / 狂想）→ 一键写回输入框。
 *
 * 面板用原生 DOM 挂到 body（远离 React 树的渲染时序问题）；按钮本身是
 * React 组件，只负责读草稿、发请求、开面板。
 *
 * 图标：game-icons.net 的 dragon-head（作者 Lorc，CC BY 3.0），已去底色、
 * 改成 currentColor，见 icon.svg。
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

    /** 端点。 */
    const API = '/prompt-forge/run'

    /** 三档。 */
    const LEVELS = [
      { id: 'term', label: '术语', tip: '只做术语翻译：把口语补成专业词，范围不变' },
      { id: 'forge', label: '锻造', tip: '术语 + 结构化扩充 + 狂想一层' },
      { id: 'wild', label: '狂想', tip: '再叠一层：快 100 倍 / 删一半代码 / bug 变属性测试 / 不变量形式化' },
    ]

    /** 默认档位。 */
    let defaultLevel = 'forge'

    /** 龙头图标（game-icons.net / Lorc / CC BY 3.0，去掉底色与白色填充）。 */
    const DRAGON_PATH = 'M200.947 18.686c-6.98.087-14.64.774-22.85 1.9 27.57 20.468 51.098 45.25 67.594 70.527 1.66 0 3.312.012 4.958.047 18.066.39 35.487 2.906 53.217 7.2-15.695-28.457-29.935-50.19-47.45-63.22-13.817-10.278-30.063-16.168-52.52-16.454-.967-.013-1.95-.013-2.948 0zm-91.66 22.96c-.73-.002-1.46.006-2.195.022-14.045.31-29.36 3.92-46.86 11.13 56.18 18.807 106.985 50.468 133.907 83.585 18.377-5.13 29.44-14.72 36.454-28.817C195.84 78.18 168.118 56.19 140.65 46.96c-10.168-3.418-20.433-5.306-31.363-5.315zm-.203 52.786c-39.42 6.758-74.73 31.854-87.822 74.19v322.345h212.73C100.352 442.58 61.19 206.49 187.115 230.104c5.838-14.164 9.92-28.027 11.018-41.465l18.627 1.522c-1.684 20.592-8.828 40.49-18.033 59.943-.732 2.035-1.472 4.12-2.186 6.063 32.842 85.24 113.77 160.69 169.495 168.197.915.033 1.905-.002 2.953-.09 17.016 1.035 35.86-4.222 52.21-22.304l7.984-8.83-10.473-5.658c-6.507-3.515-14.29-7.094-18.167-10.925-1.938-1.916-2.793-3.47-3.074-5.194-.282-1.725-.13-4.227 2.23-8.578l10.673-19.656-21.484 6.222c-6.304 1.825-17.305-3.032-23.224-10.71-2.96-3.84-4.408-7.907-4.387-10.843.02-2.938.72-5.125 4.747-8.05l19.453-14.125-23.884-2.72c-9.974-1.137-16.37-6.658-19.17-12.294-2.802-5.634-2.312-10.084 1.375-13.31l12.204-10.677-15.358-5.205c-6.717-2.276-10.296-7.555-10.357-10.633-.028-1.373.238-2.666 1.843-4.476 10.93-2.39 21.258-.45 28.088 6.374 6.154 6.146 8.35 15.128 6.977 24.832 8.55-2.254 16.985-1.616 24.112 2.494 9.34 5.387 14.647 15.692 15.67 27.965 15.212-10.132 32.152-12.725 45.262-5.164 15.467 8.92 21.36 29.513 16.805 51.75 23.992-33.355 34.588-75.717 5.617-120.43-46.726-4.442-81.693-30.676-93.293-67.64-5.026-16.016-21.284-28.67-42-37.904l-.08.217c-29.74-10.823-55.575-17.35-82.604-18.733l.08.155c-2.294-.093-4.56-.16-6.762-.172-9.537 22.874-28.662 39.9-57.436 46.054l-5.906 1.262-3.576-4.864c-14.216-19.33-41.23-40.452-74.002-58.074zm156.215 65.26c27.927-.073 44.874 11.617 42.09 44.45-35.844 3.39-51.933-16.683-63.074-42.632 7.507-1.155 14.538-1.8 20.983-1.817zm48.407 66.363c3.708.07 7.14.994 10.014 2.812-1.51 1.102-2.898 2.28-4.16 3.543-5.246 5.24-8.087 12.122-7.956 18.742.183 9.322 5.27 17.184 12.68 22.56-3.14 8.103-2.452 17.455 1.407 25.22 3.813 7.668 10.54 14.273 19.302 18.398-1.445 3.366-2.375 6.862-2.4 10.33-.062 8.407 3.38 16.042 8.273 22.39 6.792 8.81 16.862 15.936 28.026 17.91-.183 2.18-.204 4.333.133 6.407 1.05 6.444 4.515 11.66 8.38 15.48 3.41 3.37 7.19 5.892 10.798 7.993-6.345 4.792-12.414 7.056-18.618 7.79-6.515-7.937-9.71-19.084-9.41-31.454-11.767 6.177-24.21 7.156-34.12 1.44-14.668-8.46-19.393-29.036-13.187-50.33-11.336 2.77-22.13.92-29.187-6.132-8.875-8.865-9.535-23.626-3.094-37.95-3.676-.615-6.963-2.166-9.525-4.725-8.808-8.798-5.773-26.09 6.776-38.626 7.843-7.835 17.546-11.957 25.87-11.8z'

    /** 注入一次样式。 */
    let styled = false
    function ensureStyles() {
      if (styled) return
      styled = true
      const style = document.createElement('style')
      style.id = 'dsh-prompt-forge-style'
      style.textContent = `
.dsh-pf-btn { display:inline-flex; align-items:center; justify-content:center; width:30px; height:30px; border:0; border-radius:8px; background:transparent; cursor:pointer; padding:0; color:inherit; opacity:.62; transition:opacity .15s ease, background .15s ease, transform .15s ease; }
.dsh-pf-btn:hover { opacity:1; background:rgba(127,127,127,.14); transform:translateY(-1px); }
.dsh-pf-btn.is-busy { opacity:1; }
.dsh-pf-btn svg { width:19px; height:19px; display:block; fill:currentColor; }
.dsh-pf-btn.is-busy svg { animation:dsh-pf-breathe 1.1s ease-in-out infinite; }
@keyframes dsh-pf-breathe { 0%,100% { transform:scale(1); opacity:.55 } 50% { transform:scale(1.14); opacity:1 } }
.dsh-pf-mask { position:fixed; inset:0; background:rgba(0,0,0,.42); backdrop-filter:blur(2px); z-index:2147483000; }
.dsh-pf-card { position:fixed; z-index:2147483001; left:50%; top:50%; transform:translate(-50%,-50%); width:min(760px, calc(100vw - 32px)); max-height:min(78vh, 760px); display:flex; flex-direction:column; border-radius:14px; background:#fffdf7; color:#22201b; box-shadow:0 24px 64px rgba(0,0,0,.34); font:13px/1.6 -apple-system, "Segoe UI", "Microsoft YaHei", system-ui, sans-serif; overflow:hidden; }
.dsh-pf-card * { box-sizing:border-box; }
.dsh-pf-head { display:flex; align-items:center; gap:10px; padding:11px 13px; border-bottom:1px solid #ece5d6; background:#faf6ea; flex:none; }
.dsh-pf-title { font-weight:700; font-size:13.5px; display:flex; align-items:center; gap:7px; }
.dsh-pf-title svg { width:17px; height:17px; fill:#8a6a2f; }
.dsh-pf-tabs { display:flex; gap:3px; margin-left:8px; padding:2px; border-radius:9px; background:#efe8d6; }
.dsh-pf-tab { border:0; background:transparent; border-radius:7px; padding:3px 10px; font-size:12px; color:#7a6e57; cursor:pointer; }
.dsh-pf-tab.on { background:#fff; color:#2b2416; font-weight:700; box-shadow:0 1px 3px rgba(0,0,0,.10); }
.dsh-pf-x { margin-left:auto; border:0; background:transparent; font-size:15px; color:#9a8f79; cursor:pointer; padding:2px 6px; border-radius:6px; }
.dsh-pf-x:hover { background:#eee6d4; color:#3b3324; }
.dsh-pf-body { padding:12px 14px; overflow:auto; display:flex; flex-direction:column; gap:11px; }
.dsh-pf-sec { display:flex; flex-direction:column; gap:5px; min-height:0; }
.dsh-pf-lbl { font-size:11.5px; color:#9a8f79; font-weight:600; letter-spacing:.03em; display:flex; gap:8px; align-items:baseline; }
.dsh-pf-meta { font-weight:400; color:#b3a68c; font-size:11px; }
.dsh-pf-pre { margin:0; padding:9px 11px; border-radius:9px; background:#f4efe1; border:1px solid #e7dfcc; white-space:pre-wrap; word-break:break-word; font:12.5px/1.62 "Cascadia Code", Consolas, "Microsoft YaHei", monospace; max-height:26vh; overflow:auto; }
.dsh-pf-pre.out { background:#fff; border-color:#dcd2bb; max-height:40vh; }
.dsh-pf-pre.err { color:#a12b1e; background:#fdf1ef; border-color:#f0cfc8; }
.dsh-pf-foot { display:flex; align-items:center; gap:8px; padding:10px 13px; border-top:1px solid #ece5d6; background:#faf6ea; flex:none; }
.dsh-pf-hint { font-size:11.5px; color:#9a8f79; margin-right:auto; }
.dsh-pf-act { border:1px solid #ddd3bd; background:#fff; border-radius:8px; padding:5px 12px; font-size:12.5px; cursor:pointer; color:#2b2416; }
.dsh-pf-act:hover { background:#f5efdf; }
.dsh-pf-act.primary { background:#8a6a2f; border-color:#8a6a2f; color:#fff; font-weight:600; }
.dsh-pf-act.primary:hover { background:#755726; }
.dsh-pf-act[disabled] { opacity:.45; cursor:not-allowed; }
@media (prefers-color-scheme: dark) {
  .dsh-pf-card { background:#1d1b17; color:#e8e3d6; }
  .dsh-pf-head, .dsh-pf-foot { background:#242119; border-color:#332e24; }
  .dsh-pf-pre { background:#232019; border-color:#352f24; }
  .dsh-pf-pre.out { background:#1a1814; border-color:#3d362a; }
  .dsh-pf-pre.err { background:#2a1a17; border-color:#5a2f28; color:#e88b7d; }
  .dsh-pf-tabs { background:#2b261d; }
  .dsh-pf-tab { color:#a89a80; }
  .dsh-pf-tab.on { background:#3a3325; color:#f0e9d8; }
  .dsh-pf-act { background:#26221a; border-color:#3d362a; color:#e8e3d6; }
  .dsh-pf-act:hover { background:#302a20; }
  .dsh-pf-x:hover { background:#332e24; }
  .dsh-pf-title svg { fill:#d8b46a; }
}
`
      document.head.appendChild(style)
    }

    /** 当前打开的面板状态。 */
    let panel = undefined

    /**
     * 关闭面板。
     */
    function closePanel() {
      if (panel === undefined) return
      panel.mask.remove()
      panel.card.remove()
      document.removeEventListener('keydown', panel.onKey, true)
      panel = undefined
    }

    /**
     * 请求一次锻造。
     * @param {{text: string, level: string, sessionId?: string}} body 请求体。
     * @param {AbortSignal} signal 取消信号。
     * @returns {Promise<object>} 结果。
     */
    async function callForge(body, signal) {
      const res = await fetch(API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      })
      let json
      try {
        json = await res.json()
      } catch {
        throw new Error(`服务返回了无法解析的响应（HTTP ${res.status}）。`)
      }
      if (!res.ok || json.ok !== true) {
        throw new Error(json?.error?.message || `请求失败（HTTP ${res.status}）。`)
      }
      return json.value
    }

    /**
     * 打开结果面板并跑第一次请求。
     * @param {{original: string, sessionId?: string, setDraft: (text: string) => void}} options 上下文。
     */
    function openPanel(options) {
      ensureStyles()
      closePanel()

      const mask = document.createElement('div')
      mask.className = 'dsh-pf-mask'
      const card = document.createElement('div')
      card.className = 'dsh-pf-card'
      card.innerHTML = [
        '<div class="dsh-pf-head">',
        '<div class="dsh-pf-title"><svg viewBox="0 0 512 512" aria-hidden="true"><path d="' + DRAGON_PATH + '"/></svg>提示词锻炉</div>',
        '<div class="dsh-pf-tabs">',
        LEVELS.map((lv) => '<button type="button" class="dsh-pf-tab" data-lv="' + lv.id + '" title="' + lv.tip + '">' + lv.label + '</button>').join(''),
        '</div>',
        '<button type="button" class="dsh-pf-x" aria-label="关闭">✕</button>',
        '</div>',
        '<div class="dsh-pf-body">',
        '<div class="dsh-pf-sec"><div class="dsh-pf-lbl">原稿</div><pre class="dsh-pf-pre orig"></pre></div>',
        '<div class="dsh-pf-sec"><div class="dsh-pf-lbl">锻造结果<span class="dsh-pf-meta"></span></div><pre class="dsh-pf-pre out"></pre></div>',
        '</div>',
        '<div class="dsh-pf-foot">',
        '<span class="dsh-pf-hint">术语锚点 · 结构化扩充 · 狂想量级</span>',
        '<button type="button" class="dsh-pf-act" data-act="copy" disabled>复制</button>',
        '<button type="button" class="dsh-pf-act primary" data-act="apply" disabled>写回输入框</button>',
        '</div>',
      ].join('')

      document.body.appendChild(mask)
      document.body.appendChild(card)

      const tabs = [...card.querySelectorAll('.dsh-pf-tab')]
      const origEl = card.querySelector('.dsh-pf-pre.orig')
      const outEl = card.querySelector('.dsh-pf-pre.out')
      const metaEl = card.querySelector('.dsh-pf-meta')
      const copyBtn = card.querySelector('[data-act="copy"]')
      const applyBtn = card.querySelector('[data-act="apply"]')
      const hintEl = card.querySelector('.dsh-pf-hint')

      origEl.textContent = options.original

      let controller
      let result = ''
      let level = defaultLevel

      const paintTabs = () => {
        for (const tab of tabs) tab.classList.toggle('on', tab.dataset.lv === level)
      }

      const setBusy = (busy, text) => {
        copyBtn.disabled = true
        applyBtn.disabled = true
        outEl.classList.remove('err')
        if (busy) {
          outEl.textContent = text || '锻造中…'
          metaEl.textContent = ''
          hintEl.textContent = '模型在写，稍等'
        }
      }

      const run = async (nextLevel) => {
        level = nextLevel
        paintTabs()
        if (controller !== undefined) controller.abort()
        controller = new AbortController()
        setBusy(true)
        try {
          const value = await callForge(
            { text: options.original, level, sessionId: options.sessionId },
            controller.signal,
          )
          result = value.text
          outEl.textContent = result
          outEl.classList.remove('err')
          metaEl.textContent = `· ${value.model || ''} · ${Math.round((value.elapsedMs || 0) / 100) / 10}s`
          copyBtn.disabled = false
          applyBtn.disabled = false
          const sections = (result.match(/^##\s+/gm) ?? []).length
          hintEl.textContent = level === 'wild' && sections < 4
            ? `${result.length} 字 · 结构不完整（只 ${sections} 个小标题），切档重试一次`
            : `${result.length} 字 · ${sections > 0 ? sections + ' 节 · ' : ''}改完记得看一眼`
        } catch (error) {
          if (error?.name === 'AbortError') return
          result = ''
          outEl.textContent = String(error?.message || error)
          outEl.classList.add('err')
          metaEl.textContent = ''
          copyBtn.disabled = true
          applyBtn.disabled = true
          hintEl.textContent = '原稿没被改动'
        }
      }

      const onKey = (event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          closePanel()
        }
      }

      card.querySelector('.dsh-pf-x').addEventListener('click', closePanel)
      mask.addEventListener('click', closePanel)
      card.addEventListener('click', (event) => {
        const tab = event.target.closest('.dsh-pf-tab')
        if (tab !== null && tab.dataset.lv !== level) {
          void run(tab.dataset.lv)
          return
        }
        const act = event.target.closest('[data-act]')
        if (act === null) return
        if (act.dataset.act === 'copy' && result !== '') {
          void navigator.clipboard?.writeText(result).then(
            () => { hintEl.textContent = '已复制到剪贴板' },
            () => { hintEl.textContent = '复制失败，请手动选中' },
          )
        }
        if (act.dataset.act === 'apply' && result !== '') {
          options.setDraft(result)
          closePanel()
        }
      })
      document.addEventListener('keydown', onKey, true)

      panel = { mask, card, onKey }
      void run(defaultLevel)
    }

    /** composer 右侧那枚龙头按钮。 */
    function ForgeButton(props) {
      ensureStyles()
      const { useInput, inputActions, sessionId } = props
      const draft = useInput((state) => (state !== null && typeof state === 'object' && typeof state.draft === 'string' ? state.draft : ''))
      const [busy, setBusy] = React.useState(false)

      const onClick = React.useCallback(() => {
        const text = String(draft || '').trim()
        if (text === '') {
          setBusy(true)
          window.setTimeout(() => setBusy(false), 700)
          return
        }
        setBusy(true)
        try {
          openPanel({
            original: text,
            sessionId: typeof sessionId === 'string' ? sessionId : undefined,
            setDraft: (next) => inputActions.setDraft(next),
          })
        } finally {
          window.setTimeout(() => setBusy(false), 400)
        }
      }, [draft, inputActions, sessionId])

      return h(
        'button',
        {
          type: 'button',
          className: 'dsh-pf-btn' + (busy ? ' is-busy' : ''),
          title: '提示词锻炉：术语 × 扩充 × 狂想（点一下把输入框里的话锻成强提示词）',
          'aria-label': '提示词锻炉',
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