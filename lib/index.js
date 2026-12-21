/**
 * dsh-prompt-forge — 宿主端。
 *
 * 一个 HTTP 前缀路由 `/prompt-forge`，三个端点：
 *   POST /prompt-forge/run     { text, level, sessionId? } → 202 { jobId }
 *   GET  /prompt-forge/job?id= → { status: running | done | error, value?, error?, elapsedMs }
 *   POST /prompt-forge/cancel  { id } → 取消一个还在跑的任务
 *
 * 只有两档：`term`（术语化，只换词不扩范围）与 `wild`（狂想 = 术语 + xAI 土豆姐方法论 + 狂想四线）。
 * 任务在宿主端后台跑，与浏览器连接解耦：用户可以离开页面，回来取结果。
 * 草稿只存在于浏览器里，这里只读不写；任何失败都不动原稿。
 *
 * @module dsh-prompt-forge
 */

import { randomUUID } from 'node:crypto'

/** Cordis 插件名（profile roster 里的 id）。 */
export const name = 'prompt-forge'

/** 必需服务：llm 用来生成，webServer 用来挂路由。 */
export const inject = ['llm', 'webServer']

/** 路由前缀与端点。 */
const PREFIX = '/prompt-forge'
const ENDPOINT_RUN = `${PREFIX}/run`
const ENDPOINT_JOB = `${PREFIX}/job`
const ENDPOINT_CANCEL = `${PREFIX}/cancel`

/** 单次输入上限（Unicode 码点）。 */
const MAX_INPUT_CHARS = 12_000

/** 单次任务超时（毫秒）。狂想档在推理模型上可能要一两分钟，给足余量。 */
const TIMEOUT_MS = 180_000

/** 每档输出上限（含推理 token 的安全阀）。真正控制篇幅的是提示词里的字数预算。 */
const OUTPUT_BUDGET = { term: 8000, wild: 6000 }

/** 结果在宿主内存里保留的时长。 */
const JOB_TTL_MS = 30 * 60 * 1000

/** 同时保留的任务数上限。 */
const MAX_JOBS = 60

/** 两档强度。旧的 `forge` 已下线；API 收到未知档位一律按 `wild` 处理。 */
const LEVELS = ['term', 'wild']

/** 把请求里的档位归一化：只认 `term`，其余都当 `wild`（含旧客户端发来的 `forge`）。 */
export function normalizeLevel(level) {
  return level === 'term' ? 'term' : 'wild'
}

/**
 * 狂想内核（xAI 土豆姐方法论 + 用户点名的四条极端改造线）。
 * 每一条都要求给出可验证的判定方式，不许只喊口号。
 */
const DOCTRINE = `四条狂想线：
• 让这个快 100 倍。→ 改写成该场景的理论下界，给出下界的组成与数值判定。
• 删掉一半代码库，却不破坏任何功能。→ 本次场景下等价的「删一半」：删什么、凭什么能删、删后怎么证明没坏。
• 把我们修过的每一个 bug 都变成属性测试。→ 历史缺陷怎么变 property，用什么生成器，怎么复现旧缺陷。
• 找出所有隐式不变量 → 列 3–5 条，每条给形式化判定或反例构造。
某条字面上不适用时，改写成同精神的等价目标，不许省略。`

/** 术语档内核：土豆姐 poteto 的 reframe skill —— 从原话出发教专家词汇，再用新词重写需求。 */
const TERM_CORE = `按土豆姐（poteto）的 reframe skill 做术语重述：从用户自己的描述与给定材料出发，不凭一句摘要想当然。先判断原话是否同时指向多个问题；再教这项工作真正会用到的专家词汇与准确动词（如度量 / 削薄 / 内联 / 分片 / 形式化 / 消融 / 收敛），每个术语第一次出现时紧跟一句括号白话解释。不是把口语机械换成大词，而是让用户拿走词以后能向 agent 提出更准确的要求；最后用新词重写原需求。教学部分可以指出盲点，但重写必须保留原目标与约束，不偷偷扩大任务。`

/** 两档系统提示词。 */
const SYSTEMS = {
  term: `你是一位术语教练，按土豆姐（poteto）的 reframe skill 工作：教用户说出他所做事情的专家词汇，并附上一份可执行的重写。

${TERM_CORE}

输出用 Markdown，语言跟随用户；只输出正文，不要前言、不要解释、不要代码围栏。按下面顺序交付：

## 可能的问题
只有原话明确指向一个问题时，写“原话只指向一个问题：……”，随后围绕它展开。若可能指向多个问题：先列 2–3 个候选，每个给一个最准确的术语和“怎么区分它”的信号；再说明你选最可能那个的理由。

## 术语表（8–12 个，按改变实现的程度从高到低）
每条必须齐五项：
1. **术语** —— 一句大白话解释。
2. 对应原话中的哪一段/哪个词。
3. 一个真实使用该术语的公开项目、论文或系统，附链接；只写你能确认确实这样用该词的来源，无法确认就写“未核实”，不要编造 URL、论文名或引用。
4. 学会这个词后，能让用户向 agent 提出什么更准确的要求。

## 邻近领域（2–3 个）
别的领域怎么用另一套名字解决同形问题；每个说清：什么能迁移、类比在哪里失效、会带回哪些术语。

## 你没提但该在意的事
点名用户原话没提、但做这件事该提前考虑的事项；每条说明为什么、该向 agent 补问什么。只提真正相关的，不凑数。

## 用新术语重写
把用户原话改写成一段可以直接交给执行 agent 的工作说明：术语准确，同时保留原目标与约束，不把教学清单里所有建议都变成强制需求。`,

  wild: `你是一位提示词锻造师，融合 xAI 土豆姐（poteto）的 agent 方法论。把一句口语需求锻成一条可直接执行、可验收、有狂想量级的强提示词。

先想清楚四件事，再把结果写出来：
1. 复述（先复述目标与问题）：用一句话说清用户真正要的结果和边界——把「做快点」变成可度量的结果，而不是罗列动作。
2. 拷问（把说不清的变成选择题）：挑出最影响成败的 2–3 个不确定点，每题给两个选项并标出默认选项（一句话说为什么）。用户不在场就按默认开工，所有假设集中写进「假设」一节，每条以「假设：」开头。
3. 术语化（先补专业词，再用词重写需求）：把口语逐条映射成准确术语加准确动词（度量 / 削薄 / 内联 / 分片 / 形式化 / 消融 / 收敛 …），贴住原意，不扩大范围；每个术语第一次出现时紧跟一句括号白话解释。
4. 写深不写大（sharpen）：给专家会做的步骤、需要的一手材料、验证工具与外部检查；不写无法执行的口号。

输出格式（严格照此，用 Markdown 小标题，不要代码围栏包整篇；全文不超过 1800 汉字，超了先删形容词和重复句，不删判定与验收）：

## 复述与拷问
你要的其实是：……
Q1 ……？ A. ……（默认，理由）／B. ……

## 术语锚点
| 原话 | 术语（白话） | 动作 |
（最多 5 行）

## 目标与约束
- 目标（一句话，可判成败）
- 硬约束 / 非目标
- 假设：……（逐条）

## 垂直切片
按顺序拆成 3–5 张单，每张都能独立验收。每张：做什么 → 验收（一条可复跑的测试、命令或判定）。

## 狂想 +2（逐条可判定）
四条都必须落到本次需求上，每条至少写清「改写成什么目标 + 怎么判定（阈值/下界/命令或测试名）」；禁止写放到任何任务都成立的空话：
- 快 100 倍 → 改写成该场景的理论下界，给出下界的组成与数值判定。
- 删掉一半代码库而不破坏任何功能 → 本次场景下等价的「删一半」：删什么（死代码 / 无测试覆盖分支 / 未用依赖）、凭什么能删、删后怎么证明没坏。
- 把我们修过的每一个 bug 都变成属性测试 → 本次涉及的历史缺陷怎么变 property，用什么生成器，怎么复现旧缺陷。
- 找出所有隐式不变量 → 列 3–5 条，每条给形式化判定或反例构造。
某条字面上不适用时，改写成同精神的等价目标，不许省略。

## 验证先行
先写会失败的测试或验收脚本，再开工；列外部检查与证据形态。文档只留最小必要，能用测试卡住的就别写成说明。

一句话版：（不超过 40 字大白话，告诉非技术读者这次要做什么）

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

/** 用量字段白名单：只取归一化后的数值，不把上游原始对象透给浏览器。 */
const USAGE_KEYS = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens', 'totalTokens']

/**
 * 把宿主 LLM 的 usage 归一化成可展示的 token 用量。
 * @param {unknown} raw assembler.usage。
 * @returns {{inputTokens?: number, outputTokens?: number, cacheReadTokens?: number, cacheWriteTokens?: number, reasoningTokens?: number, totalTokens?: number} | undefined} 用量或空。
 */
function summarizeUsage(raw) {
  if (raw === null || raw === undefined || typeof raw !== 'object') return undefined
  const out = {}
  for (const key of USAGE_KEYS) {
    const n = raw[key]
    if (typeof n === 'number' && Number.isFinite(n) && n >= 0) out[key] = Math.round(n)
  }
  if (out.totalTokens === undefined && out.inputTokens !== undefined && out.outputTokens !== undefined) {
    out.totalTokens = out.inputTokens + out.outputTokens
  }
  return Object.keys(out).length > 0 ? out : undefined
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
 * 跑一次提示词锻造（单次 LLM 调用）。
 * @param {import('@deepseek-ai/cordis').Context} ctx 插件上下文。
 * @param {{text: string, level: string, sessionId?: string, signal: AbortSignal}} options 调用参数。
 * @returns {Promise<{text: string, level: string, provider: string, model: string, elapsedMs: number, usage?: object}>} 结果。
 */
async function forgeOnce(ctx, options) {
  const started = Date.now()
  const level = normalizeLevel(options.level)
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
  const system = SYSTEMS[level]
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
    temperature: level === 'term' ? 0.3 : 0.75,
    maxTokens: OUTPUT_BUDGET[level],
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
  const usage = summarizeUsage(assembler.usage)
  return {
    text,
    level,
    provider: route.provider,
    model: route.model,
    elapsedMs: Date.now() - started,
    ...usage !== undefined ? { usage } : {},
  }
}

/**
 * 后台任务仓库：与 HTTP 连接解耦，浏览器离开后任务继续跑，结果保留一段时间可回取。
 * @param {(options: {text: string, level: string, sessionId?: string, signal: AbortSignal}) => Promise<object>} runForge 执行函数。
 * @param {{now?: () => number, ttlMs?: number, maxJobs?: number, timeoutMs?: number, id?: () => string}} [opts] 可注入时钟与 id（测试用）。
 * @returns 任务仓库。
 */
export function createJobStore(runForge, opts = {}) {
  const now = opts.now ?? (() => Date.now())
  const ttlMs = opts.ttlMs ?? JOB_TTL_MS
  const maxJobs = opts.maxJobs ?? MAX_JOBS
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS
  const nextId = opts.id ?? (() => randomUUID())
  const jobs = new Map()

  function prune() {
    const t = now()
    for (const [id, job] of jobs) {
      if (job.status !== 'running' && job.finishedAt !== undefined && t - job.finishedAt > ttlMs) jobs.delete(id)
    }
    while (jobs.size >= maxJobs) {
      const oldest = jobs.keys().next().value
      const job = jobs.get(oldest)
      if (job === undefined) break
      if (job.status === 'running') break
      jobs.delete(oldest)
    }
  }

  function start(options) {
    prune()
    const id = nextId()
    const startedAt = now()
    const level = normalizeLevel(options.level)
    const controller = new AbortController()
    const job = {
      id, status: 'running', level, sessionId: options.sessionId,
      createdAt: startedAt, finishedAt: undefined, controller, timer: undefined,
      value: undefined, error: undefined, timedOut: false, cancelledByUser: false,
    }
    jobs.set(id, job)
    job.timer = setTimeout(() => {
      if (job.status !== 'running') return
      job.timedOut = true
      job.status = 'error'
      job.error = { code: 'timeout', message: `生成超时（${Math.round(timeoutMs / 1000)} 秒），原稿未改动。` }
      job.finishedAt = now()
      job.timer = undefined
      job.controller = undefined
      controller.abort()
    }, timeoutMs)
    Promise.resolve()
      .then(() => runForge({ text: options.text, level, sessionId: options.sessionId, signal: controller.signal }))
      .then((value) => {
        if (job.status !== 'running') return
        job.status = 'done'
        job.value = { ...value, level }
      }, (error) => {
        if (job.status !== 'running') return
        job.status = 'error'
        if (job.timedOut) {
          job.error = { code: 'timeout', message: `生成超时（${Math.round(timeoutMs / 1000)} 秒），原稿未改动。` }
        } else if (job.cancelledByUser || controller.signal.aborted) {
          job.error = { code: 'cancelled', message: '已取消，原稿未改动。' }
        } else {
          const known = error?.code === 'unconfigured' || error?.code === 'empty'
          job.error = { code: known ? error.code : 'upstream', message: error instanceof Error ? error.message : String(error) }
        }
      })
      .finally(() => {
        if (job.finishedAt === undefined) job.finishedAt = now()
        clearTimeout(job.timer)
        job.timer = undefined
        job.controller = undefined
      })
    return id
  }

  function view(job) {
    const base = {
      id: job.id, status: job.status, level: job.level,
      elapsedMs: Math.max(0, (job.finishedAt ?? now()) - job.createdAt),
    }
    if (job.status === 'done') return { ...base, value: job.value }
    if (job.status === 'error') return { ...base, error: job.error }
    return base
  }

  function get(id) {
    prune()
    const job = jobs.get(id)
    return job === undefined ? undefined : view(job)
  }

  function cancel(id) {
    const job = jobs.get(id)
    if (job === undefined || job.status !== 'running') return false
    job.cancelledByUser = true
    job.status = 'error'
    job.error = { code: 'cancelled', message: '已取消，原稿未改动。' }
    job.finishedAt = now()
    clearTimeout(job.timer)
    job.timer = undefined
    const controller = job.controller
    job.controller = undefined
    controller?.abort()
    return true
  }

  return { start, get, cancel, size: () => jobs.size }
}

/** 测试入口：纯函数与提示词表，不经过网络与 LLM。 */
export const __test__ = {
  SYSTEMS, DOCTRINE, LEVELS, OUTPUT_BUDGET, TIMEOUT_MS,
  normalizeOutput, frameUserPrompt, routeOf, pickRoute, countCodePoints, summarizeUsage, normalizeLevel,
}

/**
 * 挂载宿主端。
 * @param {import('@deepseek-ai/cordis').Context} ctx 插件上下文。
 */
export function apply(ctx) {
  const webserver = ctx.get('webServer')
  if (webserver === undefined || webserver === null || typeof webserver.register !== 'function') return
  const store = createJobStore((options) => forgeOnce(ctx, options))

  // 热更新/重装时，同一进程里旧实例可能还占着这个前缀；重复注册会抛
  // 「duplicate prefix route」，而 web boot 会因此把整个 GUI 判为失败。
  // 这里吞掉重复注册：让旧实例继续服务，新实例静默退让，重启后自然只剩一个。
  try {
    webserver.register({
      kind: 'prefix',
      path: PREFIX,
      handler: async (req, res) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        const method = req.method ?? 'GET'
        const pathname = url.pathname

        // ---------------------------------------------------------- 启动任务
        if (pathname === ENDPOINT_RUN && method === 'POST') {
          let payload
          try {
            payload = JSON.parse(await readBody(req) || '{}')
          } catch {
            writeJson(res, 400, { ok: false, error: { code: 'rejected', message: '请求体不是合法 JSON。' } })
            return
          }
          const text = typeof payload?.text === 'string' ? payload.text.trim() : ''
          if (text === '') {
            writeJson(res, 400, { ok: false, error: { code: 'rejected', message: '输入是空的：先在输入框写点什么。' } })
            return
          }
          if (countCodePoints(text) > MAX_INPUT_CHARS) {
            writeJson(res, 400, { ok: false, error: { code: 'rejected', message: `输入太长（上限 ${MAX_INPUT_CHARS} 字）。` } })
            return
          }
          const level = normalizeLevel(payload.level)
          const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : undefined
          const jobId = store.start({ text, level, sessionId })
          writeJson(res, 202, { ok: true, value: { jobId, status: 'running', level } })
          return
        }

        // ---------------------------------------------------------- 查询任务
        if ((pathname === ENDPOINT_JOB || pathname.startsWith(`${ENDPOINT_JOB}/`)) && method === 'GET') {
          const id = url.searchParams.get('id') || (pathname.startsWith(`${ENDPOINT_JOB}/`) ? decodeURIComponent(pathname.slice(ENDPOINT_JOB.length + 1)) : '')
          if (id === '') {
            writeJson(res, 400, { ok: false, error: { code: 'rejected', message: '缺少任务 id。' } })
            return
          }
          const value = store.get(id)
          if (value === undefined) {
            writeJson(res, 404, { ok: false, error: { code: 'not_found', message: '任务不存在或已过期。' } })
            return
          }
          writeJson(res, 200, { ok: true, value })
          return
        }

        // ---------------------------------------------------------- 取消任务
        if (pathname === ENDPOINT_CANCEL && method === 'POST') {
          let payload
          try {
            payload = JSON.parse(await readBody(req) || '{}')
          } catch {
            writeJson(res, 400, { ok: false, error: { code: 'rejected', message: '请求体不是合法 JSON。' } })
            return
          }
          const id = typeof payload?.id === 'string' ? payload.id : ''
          if (id === '') {
            writeJson(res, 400, { ok: false, error: { code: 'rejected', message: '缺少任务 id。' } })
            return
          }
          const cancelled = store.cancel(id)
          writeJson(res, 200, { ok: true, value: { cancelled } })
          return
        }

        if ([ENDPOINT_RUN, ENDPOINT_CANCEL, ENDPOINT_JOB].includes(pathname) || pathname.startsWith(`${ENDPOINT_JOB}/`)) {
          writeJson(res, 405, { ok: false, error: { code: 'internal', message: 'method not allowed' } })
          return
        }
        writeJson(res, 404, { ok: false, error: { code: 'internal', message: 'not found' } })
      },
    })
  } catch (error) {
    // 重复注册：旧实例继续服务，新实例让位；不把 web boot 拖挂。
    console.warn('[prompt-forge] route already registered, keeping the existing one:', error?.message ?? error)
  }
}
