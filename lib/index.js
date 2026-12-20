/**
 * dsh-prompt-forge — 宿主端。
 *
 * 一个 HTTP 前缀路由 `/prompt-forge`，一个端点 POST `/prompt-forge/run`。
 * 请求体 `{ text, level, sessionId? }`，`level` ∈ `term | forge | wild`。
 * 用 harness 的 LLM 服务把草稿重写成一条更强、更精确、更有野心的提示词，
 * 三档强度分别对应：术语化 / 锻造（术语+结构化+狂想一层）/ 狂想（再叠一层）。
 *
 * 失败策略：任何异常都变成结构化错误回给浏览器，**永不改动用户草稿**
 * （草稿只存在于浏览器里，这里只读不写）。
 *
 * @module dsh-prompt-forge
 */

/** Cordis 插件名（profile roster 里的 id）。 */
export const name = 'prompt-forge'

/** 必需服务：llm 用来生成，webServer 用来挂路由。 */
export const inject = ['llm', 'webServer']

/** 路由前缀与端点。 */
const PREFIX = '/prompt-forge'
const ENDPOINT = `${PREFIX}/run`

/** 单次输入上限（Unicode 码点）。 */
const MAX_INPUT_CHARS = 12_000

/** 端到端超时。 */
const TIMEOUT_MS = 90_000

/** 输出上限。 */
const MAX_OUTPUT_TOKENS = 2_600

/** 三档强度。 */
const LEVELS = ['term', 'forge', 'wild']

/**
 * 狂想内核：用户要求把「四条极端改造」写进提示词里。它们是判断力的锚点，
 * 不是口号——每一条都要求给出可验证的判定方式。
 */
const DOCTRINE = `你要把需求推向「不切实际的狂想」，再把它落回可验证的工程语言。四条狂想线：
• 让这个快 100 倍。
• 删掉一半代码库，却不破坏任何功能。
• 把我们修过的每一个 bug 都变成属性测试。
• 找出所有隐式不变量，形式化证明它们，或找出反例。
每条狂想都必须附带可执行的判定方式（基准、属性测试、不变量清单、反例脚本、删除清单），
不许只喊口号，也不许写出无法验证的目标。
当字面量在该维度上物理不可能时，改写成该维度的**理论下界**并说明为什么它是下界——
例如「快 100 倍」→「把串行关键请求压到 1 个、首屏阻塞脚本压到 0 KB、主线程长任务压到 0」；
「删一半代码」→「删掉所有无测试覆盖的分支与死代码，并给出删除清单与回归结果」。`

/**
 * 术语翻译核：这是 reframe 的内核——用户说不清的话，先补成专业词，再用这些词重写。
 */
const TERM_CORE = `第一步永远是术语翻译：把口语化的说法逐条映射成所在领域的准确术语，
并选出准确的动词（发明 / 推导 / 重构 / 形式化 / 消融 / 收敛 / 削薄 …）。
术语要贴着原意，不能借机扩大范围。`

/** 三档系统提示词。 */
const SYSTEMS = {
  term: `你是一位术语翻译器。

${TERM_CORE}

规则：
- 保持原意的范围不变：不新增用户没提的要求，不删用户提的约束。
- 输出一条重写后的提示词，术语密集但可读。
- 只输出提示词正文，不要前言、不要解释、不要标题、不要代码围栏。`,

  forge: `你是一位提示词锻造师。把一句口语需求锻造成一条可执行、可验收、有野心的提示词。

三步走：
1. 术语化 —— ${TERM_CORE}
2. 结构化 —— 补齐这几块，缺的信息用最合理的默认值假设，并显式标注「假设：…」：
   · 目标（一句话，可判定成败）
   · 约束（技术栈、兼容性、性能下限、不许碰的东西）
   · 验收标准（怎么证明做完了：命令、测试、指标）
   · 明确的非目标（这一轮不做什么，防止范围漂移）
   · 交付物形态（代码 / 文档 / 图表 / 补丁）
3. 狂想 +1 层 —— 把衡量标准推到激进但仍可测的量级（例如「快 10 倍」「覆盖全部边界输入」），
   并写清怎么验证这个量级。

硬性规则（v0.1.3 实测补强）：
- 你替用户补出来、而用户没说的信息，必须集中放在单独的「假设」一节，每条以「假设：」开头；
  不许把未声明的假设混进目标或约束里。（实测：不写这条时模型会把默认值直接写死成约束。）
- 专业术语第一次出现时，紧跟一句括号白话解释，例如：LCP（首屏最大内容出现的时间）。
- 正文最后另起一行：「一句话版：……」，用不超过 40 字的大白话告诉非技术读者这次要做什么。

风格：第二人称「你」，祈使句，去掉客套。只输出提示词正文，不要前言、不要解释、不要代码围栏。`,

  wild: `你是一位提示词锻造师，而且你被授权把需求推向狂想。

四步走：
1. 术语化 —— ${TERM_CORE}
2. 结构化 —— 补齐 目标 / 约束 / 验收标准 / 非目标 / 交付物形态；
   缺的信息用最合理默认值假设，显式标注「假设：…」。
3. 狂想 +1 层 —— 把衡量标准推到激进但可测的量级（快 10 倍、覆盖全部边界），写清验证方式。
4. 狂想 +2 层 —— 在上一层之上，再做一轮极端改造：

${DOCTRINE}

输出结构（严格照此，用 Markdown 小标题，不要代码围栏包整篇）：
## 任务
## 术语锚点
## 假设
## 执行要求
## 狂想目标（+1）
## 狂想目标（+2）
## 验收标准
## 非目标

补充规则（v0.1.3 实测补强）：专业术语第一次出现时紧跟一句括号白话解释；正文最后另起一行「一句话版：……」，用不超过 40 字的大白话告诉非技术读者这次要做什么。

只输出这条提示词正文，不要前言、不要解释。`,
}

/**
 * 把用户草稿包进 raw_prompt 标签，并中和草稿里伪造的同名闭合标签。
 * @param {string} text 原始草稿。
 * @returns {string} 模型看到的用户消息。
 */
function frameUserPrompt(text) {
  const safe = text.replace(/<\/?raw_prompt>/gi, (m) => m.replace('<', '<\\'))
  return `<raw_prompt>\n${safe}\n</raw_prompt>\n\n按系统要求改写上面 raw_prompt 里的需求。只输出改写后的提示词正文。`
}

/**
 * 去掉模型偶尔带上的代码围栏与前言。
 * @param {string} raw 模型输出。
 * @returns {string} 归一化后的提示词。
 */
function normalizeOutput(raw) {
  let text = String(raw ?? '').trim()
  const fence = /^```[a-zA-Z0-9_-]*\n([\s\S]*?)\n?```\s*$/.exec(text)
  if (fence !== null) text = fence[1].trim()
  text = text.replace(/^(以下是|这是|下面是|重写后(的)?(提示词)?[:：]?)[^\n]*\n+/, '').trim()
  return text
}

/**
 * 按 Unicode 码点计数（CJK / emoji 按 1 计）。
 * @param {string} text 文本。
 * @returns {number} 码点数。
 */
function countCodePoints(text) {
  let n = 0
  for (const _ of text) n += 1
  return n
}

/**
 * 从任意候选里读出一条 provider/model 路由。
 * @param {unknown} config 候选配置。
 * @returns {{provider: string, model: string} | undefined} 路由或空。
 */
function routeOf(config) {
  if (config === null || config === undefined || typeof config !== 'object') return undefined
  const provider = typeof config.provider === 'string' ? config.provider.trim() : ''
  const model = typeof config.model === 'string' ? config.model.trim() : ''
  if (provider === '' || model === '') return undefined
  return { provider, model }
}

/**
 * 解析本次调用用哪个模型：会话的请求头路由 → harness 默认模型选择。
 * 任何一层抛错都降级为「试下一层」，绝不让路由解析失败变成 502。
 * @param {import('@deepseek-ai/cordis').Context} ctx 插件上下文。
 * @param {string | undefined} sessionId 当前会话 id。
 * @returns {{provider: string, model: string} | undefined} 路由或空。
 */
function pickRoute(ctx, sessionId) {
  if (typeof sessionId === 'string' && sessionId !== '') {
    try {
      const holder = ctx.get('sessions')
      const session = holder !== null && holder !== undefined && typeof holder.get === 'function'
        ? holder.get(sessionId)
        : undefined
      const header = session?.requestHeader
      const epoch = typeof header === 'function' ? header.call(session) : header
      const route = routeOf(epoch?.config)
      if (route !== undefined) return route
    } catch {
      // 会话层异常 → 试下一层。
    }
  }
  try {
    const svc = ctx.get('agentDefaultModel')
    if (svc !== null && svc !== undefined && typeof svc.currentSelection === 'function') {
      const route = routeOf(svc.currentSelection())
      if (route !== undefined) return route
    }
  } catch {
    // 默认模型服务不可用 → 没有路由。
  }
  return undefined
}

/**
 * 读请求体，带 1 MiB 上限。
 * @param {import('node:http').IncomingMessage} req 请求。
 * @returns {Promise<string>} UTF-8 正文。
 */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > 1 << 20) {
        reject(new Error('body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/**
 * 写一条 JSON 响应。
 * @param {import('node:http').ServerResponse} res 响应。
 * @param {number} status HTTP 状态码。
 * @param {unknown} payload 响应体。
 */
function writeJson(res, status, payload) {
  if (res.writableEnded) return
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

/**
 * 跑一次锻造。
 * @param {import('@deepseek-ai/cordis').Context} ctx 插件上下文。
 * @param {{text: string, level: string, sessionId?: string, signal: AbortSignal}} options 调用参数。
 * @returns {Promise<{text: string, level: string, provider: string, model: string, elapsedMs: number}>} 结果。
 */
async function forgeOnce(ctx, options) {
  const started = Date.now()
  const { BlockAssembler, createUserMessage } = await import('@deepseek-ai/dsh-llm')
  const route = pickRoute(ctx, options.sessionId)
  if (route === undefined) {
    const error = new Error('还没有可用的模型路由：先在这个会话里发一条消息，让插件跟随会话模型。')
    error.code = 'unconfigured'
    throw error
  }
  const llm = ctx.get('llm')
  if (llm === undefined || llm === null || typeof llm.stream !== 'function') {
    const error = new Error('LLM 服务不可用。')
    error.code = 'unconfigured'
    throw error
  }
  const system = SYSTEMS[options.level] ?? SYSTEMS.forge
  const assembler = new BlockAssembler()
  const stream = llm.stream({
    provider: route.provider,
    model: route.model,
    system,
    messages: [
      createUserMessage({
        content: [{ type: 'text', text: frameUserPrompt(options.text) }],
        source: { kind: 'plugin', plugin: 'dsh-prompt-forge' },
      }),
    ],
    temperature: options.level === 'term' ? 0.3 : 0.75,
    maxTokens: MAX_OUTPUT_TOKENS,
    signal: options.signal,
    ...options.sessionId !== undefined && options.sessionId !== ''
      ? { sessionId: options.sessionId }
      : {},
  })
  for await (const chunk of stream) {
    assembler.push(chunk)
  }
  const blocks = assembler.blocks()
  const joined = blocks.filter((block) => block.type === 'text').map((block) => block.text).join('')
  const text = normalizeOutput(joined)
  if (text === '') {
    const error = new Error('模型返回了空结果，请重试。')
    error.code = 'empty'
    throw error
  }
  return {
    text,
    level: options.level,
    provider: route.provider,
    model: route.model,
    elapsedMs: Date.now() - started,
  }
}

/** 测试入口：纯函数与提示词表，不经过网络与 LLM。 */
export const __test__ = { SYSTEMS, DOCTRINE, LEVELS, normalizeOutput, frameUserPrompt, routeOf, pickRoute, countCodePoints }

/**
 * 挂载宿主端。
 * @param {import('@deepseek-ai/cordis').Context} ctx 插件上下文。
 */
export function apply(ctx) {
  const webserver = ctx.get('webServer')
  if (webserver === undefined || webserver === null || typeof webserver.register !== 'function') return

  // 热更新/重装时，同一进程里旧实例可能还占着这个前缀；重复注册会抛
  // 「duplicate prefix route」，而 web boot 会因此把整个 GUI 判为失败。
  // 这里吞掉重复注册：让旧实例继续服务，新实例静默退让，重启后自然只剩一个。
  try {
    webserver.register({
      kind: 'prefix',
      path: PREFIX,
      handler: async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://localhost')
      if (url.pathname !== ENDPOINT) {
        writeJson(res, 404, { ok: false, error: { code: 'internal', message: 'not found' } })
        return
      }
      if (req.method !== 'POST') {
        writeJson(res, 405, { ok: false, error: { code: 'internal', message: 'method not allowed' } })
        return
      }
      let payload
      try {
        payload = JSON.parse(await readBody(req) || '{}')
      } catch {
        writeJson(res, 400, { ok: false, error: { code: 'rejected', message: '请求体不是合法 JSON。' } })
        return
      }
      const text = typeof payload.text === 'string' ? payload.text : ''
      const level = LEVELS.includes(payload.level) ? payload.level : 'forge'
      const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : undefined

      const trimmed = text.trim()
      if (trimmed === '') {
        writeJson(res, 400, { ok: false, error: { code: 'rejected', message: '输入是空的：先在输入框写点什么。' } })
        return
      }
      if (countCodePoints(trimmed) > MAX_INPUT_CHARS) {
        writeJson(res, 400, {
          ok: false,
          error: { code: 'rejected', message: `输入太长（上限 ${MAX_INPUT_CHARS} 字）。` },
        })
        return
      }

      // 浏览器断开就取消模型调用。
      const controller = new AbortController()
      const onClose = () => {
        if (!res.writableEnded) controller.abort()
      }
      res.on('close', onClose)
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        controller.abort()
      }, TIMEOUT_MS)

      try {
        const value = await forgeOnce(ctx, { text: trimmed, level, sessionId, signal: controller.signal })
        writeJson(res, 200, { ok: true, value })
      } catch (error) {
        if (timedOut) {
          writeJson(res, 504, { ok: false, error: { code: 'timeout', message: `锻造超时（${Math.round(TIMEOUT_MS / 1000)} 秒），原稿未改动。` } })
        } else if (controller.signal.aborted) {
          // 浏览器自己断开的，没有人在等响应。
          if (!res.writableEnded) writeJson(res, 499, { ok: false, error: { code: 'internal', message: 'aborted' } })
        } else {
          const code = error?.code === 'unconfigured' ? 'unconfigured' : 'upstream'
          const message = error instanceof Error ? error.message : String(error)
          writeJson(res, code === 'unconfigured' ? 409 : 502, { ok: false, error: { code, message } })
        }
      } finally {
        clearTimeout(timer)
        res.off('close', onClose)
      }
    },
    })
  } catch (error) {
    // 重复注册：旧实例继续服务，新实例让位；不把 web boot 拖挂。
    console.warn('[prompt-forge] route already registered, keeping the existing one:', error?.message ?? error)
  }
}