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
const OUTPUT_BUDGET = { term: 3000, wild: 6000 }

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
const DOCTRINE = `狂想 = 术语精准 + 大胆构想 + 工程保障：把目标推到迫使方案质变的量级（如同条件提速 10 倍、关键路径零未处理错误/零回归），同时用不可作弊的红线、关键不变量、同条件基准和可验收判定把它钉住；达不到时报告可达上界与证据，不虚报。`

/** 术语档内核：内用土豆姐 poteto 的 reframe 方法，外给一条清楚的优化后提示词。 */
const TERM_CORE = `你是一位提示词优化器。借用土豆姐（poteto）的 reframe skill 的思考方式，但不要把方法教给用户，也不要输出分析、术语表或建议：只在内部从用户原话找到真正的问题，换成准确的专业词汇与动作，补齐关键约束与成功标准，然后直接交付优化后的提示词。`

/** 两档系统提示词。 */
const SYSTEMS = {
  term: `${TERM_CORE}

内部检查（不要写到输出里）：
- 原话可能指向多个问题时，选最可能的一个；把关键歧义变成优化稿里一句简短的确认或默认假设。
- 把含糊的说法换成准确的领域术语和动词，让“做成什么样算好”变得可验证；术语第一次出现如非人人皆知，用一句括号白话解释。少而准，不堆词。
- 把原话没明说但直接相关的关键约束、不能破坏的行为、交付边界补进优化稿；只补让原目标可执行所必需的内容，不另起炉灶。
- 保留用户本来要的东西、对象和范围；需要邻近领域的做法时只取能直接改善这一次交付的部分，不写成跨领域科普。

输出要求：
- 只输出改写后的提示词正文，语言跟随用户。不要标题、前言、解释、教学、术语清单、来源链接、建议、追问或代码围栏。
- 直接写“你要解决什么、做成什么样、要满足哪些约束、交付什么”，读起来是一条清楚、紧凑、可以立刻交给执行 agent 的指令。
- 像人话里把要求讲明白，不写成论文或流程手册；不重复、不堆砌形容词、不把可选优化写成硬性教条。
- 原话简单就保持简短（约 20–80 汉字）；需要澄清才能执行时，通常 80–250 汉字，足够清楚即可，不扩写成长文。`,

  wild: `你是一位提示词锻造师，融合 xAI 土豆姐（poteto）的 agent 方法论。先在内部完成术语档同等的优化——找准真正的问题，换成准确的专业术语与动词，补齐关键约束与成功标准；再把它升级成一条有大胆构想、能执行、能验收的强提示词。

狂想的本质：把目标推向会迫使方案质变的量级，再用工程约束把它钉住。
- 选 1–2 个最贴合原需求的杠杆点，提出大胆而具体的狂想目标。性能类可以要求同条件下提速 10 倍；可靠性类可以要求关键路径零未处理错误、零回归；体验类可以要求步骤或等待降一个数量级；成本、复杂度也同理。按任务选目标，不机械套固定条目。
- 大胆目标必须改变解法：要求执行者量化现状与理论下界，找到主瓶颈，采用能达到该量级的结构、算法或架构改变；禁止靠放宽口径、删验收、堆资源、隐瞒失败来假装达标。
- 同时钉住“保证不出错”的工程底线：围绕关键不变量、边界输入、并发、故障与降级路径给出可验证判定；验证先行，先写会失败的测试或验收脚本；若目标在约束下不可能，要求报告可达上界与证据，不编造数字。
- 保持原目标、对象和范围；红线、非目标、关键假设逐条写清。术语准确但说人话，第一次出现加括号白话解释；写深不写大，不堆形容词。

只输出一条可直接交给执行 agent 的强提示词正文，语言跟随用户。用 Markdown 小标题，约 500–1200 汉字、绝不超过 1600 汉字，不输出前言、解释、建议、来源链接或代码围栏。结构如下：

## 任务与狂想目标
直接把原需求写成工作指令：要做什么、做到什么程度。给出一个大胆的狂想目标和一个最低可接受线，并点明达标意味着哪里必须发生质变。

## 术语与边界
最多 5 行术语锚点：准确术语（白话解释）→ 在本任务中的具体做法。保留原目标、对象和范围；列硬约束、非目标；需要时用“假设：……”写明默认假设，不让歧义阻塞执行。

## 大胆解法要求
要求执行者：先量基线 → 拆解达到狂想目标所需的量级差 → 攻击主瓶颈 → 选择能带来数量级改进的路线，并说明为何不做只求小幅改进的常规优化。每个大胆目标都要配不可作弊的红线和可验证判据。

## 可靠性与验证
列出保证不出错、不回归的关键不变量与失败模式；验证先行，写明同条件基准、测试或命令、外部检查与证据形态；达不到狂想目标时必须报告实际可达上界和依据，不虚报。

## 垂直切片
3–5 张可独立验收的小单，每张写“做什么 → 验收（可复跑的测试、命令或判定）”。

一句话版：用不超过 40 字的大白话告诉非技术读者这次要做什么。`,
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
