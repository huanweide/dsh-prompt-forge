// AUTO-GENERATED from ../lib/index.js by scripts/sync-core.mjs — 请改上游 lib/index.js 后同步，不要手改本副本。
/**
 * dsh-prompt-forge — 宿主端。
 *
 * 一个 HTTP 前缀路由 `/prompt-forge`，三个端点：
 *   POST /prompt-forge/run     { text, level, sessionId? } → 202 { jobId }
 *   GET  /prompt-forge/job?id= → { status: running | done | error, value?, error?, elapsedMs }
 *   POST /prompt-forge/cancel  { id } → 取消一个还在跑的任务
 *
 * 只有两档：`term`（术语精修，只把原话说准、说清）与 `wild`（增强，在原意上补全必要约束、交付与验收）。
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

/** 单次任务超时（毫秒）。两档都要求短输出，给足余量但不再等待长篇生成。 */
const TIMEOUT_MS = 90_000

/** 两档的基础输出 token 安全阀；长原话会按篇幅锚放大，绝不按固定字数截断。 */
const OUTPUT_BUDGET = { term: 1200, wild: 2400 }

/**
 * 按原话长度给足生成空间。这里给的是 token 安全阀，不是成品字数上限：
 * 原话越长，允许生成的 token 越多；短原话仍保持小预算、少等待。
 */
export function outputBudgetFor(level, text) {
  const tier = normalizeLevel(level)
  const chars = countCodePoints(String(text ?? '').trim())
  return tier === 'term'
    ? Math.max(OUTPUT_BUDGET.term, Math.ceil(chars * 1.1) + 240)
    : Math.max(OUTPUT_BUDGET.wild, Math.ceil(chars * 1.5) + 420)
}

/**
 * 按原话长度给模型一个「防膨胀参考锚」。它不是硬截断线，也不会在代码里剪结果；
 * 作用只是让短原话别被铺成大文，长原话不因统一字数上限被删要点。
 */
export function lengthAnchor(level, text) {
  const tier = normalizeLevel(level)
  const chars = countCodePoints(String(text ?? '').trim())
  if (tier === 'term') {
    if (chars <= 20) return `本次篇幅锚（参考，不是硬上限）：原话约 ${chars} 字符，很短。为了容纳真实的术语与简短括号解释，可写到约 120 字符；只把原话已有的动作和对象说准，不增加新要求、交付或验收。绝不能为压字数删信息或截断。`
    const soft = chars + Math.max(35, Math.ceil(chars * 0.3))
    return `本次篇幅锚（参考，不是硬上限）：原话约 ${chars} 字符，精修稿宜接近原话、约 ${soft} 字符以内。只做原位术语替换并给新术语附简短括号解释，保留全部要求、例子、数字、格式与语气；不扩写成更长的新任务，也绝不能为凑字数或压字数删信息、截断原话。`
  }
  const soft = chars + Math.max(140, Math.ceil(chars * 0.25))
  if (chars <= 20) return `本次篇幅锚（参考，不是硬上限）：原话约 ${chars} 字符，很短。为了容纳 3–5 个真实术语、简短白话解释和必要验收，通常写到约 120–160 字符即可；只补真正缺的一两句约束、交付或验收，不要凑结构或拉长，绝不写成多节长文。`
  return `本次篇幅锚（参考，不是硬上限）：原话约 ${chars} 字符，增强稿宜控制在约 ${soft} 字符以内。先做原位术语精修，再只补真正缺失的少量约束、交付或验收；绝不能把简短原话铺成数倍长文（例如约 50 字的原话不该写成 300 字），也绝不能为了任何固定字数删要点、截短原话或拒绝改写。原话越长越克制；保住原意与必要新增时，略超参考锚可以接受。`
}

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

/** 两档共同内核：参考土豆姐 poteto 的 reframe，只做忠于原意的精修，不扩张需求。 */
const DOCTRINE = `原提示词是唯一事实来源。改写是同一任务的丰满和增强，不是另写一个更大、更野的任务：保留原目标、对象、范围、已有限制与语气；只补直接服务原目标所必需的信息。拿不准的细节不强塞：不编造场景、指标、数字、期限、技术栈、新功能，不把建议写成要求。不按常见产品惯例替用户加功能：只说“夜间模式”就只写深色外观及原话已有的要求，不自行添加跟随系统、记住偏好等交互。术语要准、少而有用，不是堆大词。`

const TERM_CORE = `你是一位克制的提示词精修器，参考土豆姐（poteto）的 reframe skill：从用户自己的描述出发，迅速找出他真正在处理的问题，把口语换成该领域专家会用的准确词汇与动词，再交付精修后的原提示词。术语必须真的出现在改写稿里；不要把方法课、术语清单或分析单独写给用户看，也不要追问。`

/** 两档系统提示词。 */
const SYSTEMS = {
  term: `${TERM_CORE}

任务：对 <raw_prompt> 做术语精修，把原需求说准、说清；忠于原意不是扩写，也不是头脑风暴，不要在输出里展示构思过程。先快速决定领域与贴题术语，最多自检一遍是否越界，随即写结果；不要做多方案比较或冗长推演。

- **必须真正术语化**：把含糊动作换成该任务领域的专家术语、指标或方法名，写进正文直接指导执行。通用词“优化、处理、整理、提升、性能、可读性”本身不算术语。按领域选词，例如前端的 LCP（最大内容绘制）、关键渲染路径、主线程长任务；数据处理的数值精度、浮点误差、缺失值；并发的竞态条件、幂等性。例词只帮判断什么叫术语，按实际任务选，不照抄、不硬塞。
- 对实际任务，正文要真的用上贴题、准确、有信息量的术语：短原话仍须补足 **3–5 个**，每个首次出现紧跟一句括号大白话解释（如“LCP（最大内容绘制）”），让非专家也能懂。只有原话本身已包含至少三个准确领域术语，或原话本身较长时，才保留原术语、只把模糊表达替换清楚，不重复堆解释；不编造缩写或指标，不确定是否准确就不用。写完自检：若删掉术语只剩更书面的口语，说明术语化失败，必须重写。
- **术语不是新增要求，只替换说法**：不借术语之名新增原话没有的功能、动作、统计口径或排名、交付物、规则或指标，也不把相关术语变成必须执行的方案；不主动指定实现技术、API 或交互机制。原话只说“写成绩统计脚本、别算错分”，可以说数值精度、浮点误差、缺失值，但不能擅自加“按科目汇总、算排名、指定舍入策略”；只说“整理脚本”，可以说命名约定、控制流、重复代码，但不能新增重构、拆分函数、删代码或性能优化；只说“夜间模式”，可以说深色主题、配色对比度、响应式布局，但不能加跟随系统、切换控件、存储机制或某个 WCAG 数值。

边界：
- 保留原目标、对象、范围、已有约束与否定要求；不改变任务类型，不新增功能或交互，不追加无关清单、指标、技术方案、依赖禁令、测试体系或宏大目标。原话没提的不能当成用户要求，不凭产品惯例自行加功能或交互。
- 有歧义时只保留最直接的一种理解并用“默认…”简短说明，不展开假设；无法确定的细节宁可不写，不编造场景、数字、期限或术语。
- 只输出改写后的提示词正文，语言跟随用户。不要标题、列表、前言、解释、教学、术语表、来源链接、建议、追问或代码围栏。
- 像人话里把需求讲明白，不要论文或流程手册。篇幅跟着原话走：短原话只精修那件事，长原话保留同等信息量、只做原位术语化；没有统一的硬字数上限，不把长原话删短，也不把短原话扩成新工程。以本轮“篇幅锚”为参考，它不是硬截断线。`,

  wild: `你是一位克制的提示词增强器，参考土豆姐（poteto）的 reframe skill。先在内部快速完成术语档同等的精修：找出真正的问题，把口语换成该领域专家会用的准确术语、指标或方法名，并真的写进正文；再对同一需求做最小必要的增强：把原本隐含但必要的约束、交付与验收补清楚，让它更容易被正确执行。不是把它升级成更大的任务，也不是写长篇方案。快速决定术语与必要补全，最多检查一遍是否越界，随即写结果；不要反复比较方案或冗长推演。

只考虑四类补充，且只写原任务真正缺的部分：
- 目标与精确动作：把“做什么、做到什么程度”说清。
- 关键约束：必须保留的现有行为、边界、不能破坏的东西。
- 交付：用户最终实际需要拿到什么；原话没指定格式就不规定格式。
- 验收：怎样按原目标检查结果；用与任务相称的简单检查，不机械加全套测试体系。

术语不是可选项：对实际任务，正文要真的用上贴题、准确、有信息量的专家术语（如前端性能的 LCP、关键渲染路径、主线程长任务；并发的竞态条件、幂等性；数据库的 N+1 查询、索引扫描；按实际领域选，不照抄、不编造）。短原话仍须补足 **3–5 个**，每个首次出现紧跟括号白话解释；只有原话本身已含至少三个准确领域术语或本身较长时，才保留并沿用原术语、只把含糊处说准，不重复解释。术语必须直接用于动作、约束或验收，不贴在末尾当装饰，不另列术语表。**不要拿“性能、可读性、优化、处理”这类通用词冒充术语**；若去掉术语后只是更书面的口语，就没有完成术语精修。

**术语不是新增要求**：只把原任务说准确，不借术语之名加功能、动作、实现方案、业务规则或硬指标。术语只准替换说法：只说“夜间模式”，可用深色主题、配色对比度、响应式布局等词，但不规定触发方式（不写必须跟随系统，也不写必须做手动开关）、不加 WCAG 数值、CLS、FOUC 等原话没问的新问题；只说“整理脚本”，可用命名约定、控制流、重复代码等词，但不能新增重构、拆分函数、删代码或性能优化任务。增强只写原目标真正需要的约束、交付和验收，不主动设计原话没问的入口、偏好保存或触发机制。

每写一句前先问：删掉它会让原需求更难被正确完成吗？不会就删。这里的“它”指无信息量的扩写，不是指必要的专业术语。

保留原目标、对象、范围和已有约束，只把它们说得更清楚；不替用户决定额外要求。

严禁：
- 新增功能、交互或实现禁令，扩范围、替换或拔高原目标；不把“做快点”自行改成“提速 10 倍”，不把“别算错”改成绝对零错误保证，不擅自加数字、指标、期限、设备、技术栈或业务假设。约束只为防止原目标被破坏而写，不泛泛追加“不动依赖”等限制。
- 不替用户增加新动作：原话只说整理就不自行加优化、重构、拆分或删代码；只说“夜间模式”就不补跟随系统、手动切换入口、偏好保存、特定对比度标准等未要求细节。只保留原话直接要求或完成它明显必需的约束，不追加原话没要求的实现方式、功能细节、数值标准或质量目标。
- 不套固定模板，不输出 Markdown 标题、术语清单、口号、分层长文、教程、建议、追问、解释、来源或代码围栏。
- 不写空话：“高标准、高质量、最佳实践、全面优化、极致体验、赋能、闭环”等没有具体所指的词一律不用。
- 增强不等于更长。篇幅要按原话长度相对克制：短原话只在原位精修后补一两句真正必要的约束、交付或验收，不把几十字铺成几倍长文；长原话保留全部原信息、只做等量精修与少量补缺，绝不为了字数上限删要点、截短或拒绝。没有统一的硬字数上限；以本轮“篇幅锚”为参考，它不是硬截断线，不得写成多节文档。在保住必要术语、约束和验收的前提下越短越好。

只输出增强后的提示词正文，语言跟随用户。直接给要求，不写“我正在…/以下是…”等前言。`,
}

/**
 * 把用户草稿包进 raw_prompt 标签，并中和草稿里伪造的同名闭合标签。
 * @param {string} text 原始草稿。
 * @returns {string} 模型看到的用户消息。
 */
const FRAME_PREFIX = '请按系统要求改写下面的需求，只输出改写后的提示词正文，不复述本说明、原话标签或原话。'

function frameUserPrompt(text) {
  const safe = text.replace(/<\/?raw_prompt>/gi, (m) => m.replace('<', '<\\'))
  // 说明放在原话之前：原话很长且几乎不用改写时，模型即使大段沿用原话，也不会把说明粘在正文末尾。
  return `${FRAME_PREFIX}\n<raw_prompt>\n${safe}\n</raw_prompt>`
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
  // 模型偶尔会复述用户消息的包裹说明/标签；那是插件加的外壳，不是用户提示词。
  if (text.startsWith(FRAME_PREFIX)) text = text.slice(FRAME_PREFIX.length).trim()
  text = text.replace(/^\s*<raw_prompt>\s*/, '').replace(/\s*<\/raw_prompt>\s*$/, '').trim()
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
 * 从模型的真实能力声明里挑最轻的思考档。快改稿不需要长推演；
 * 只返回模型明确支持的 id，能力未知/查询失败就省略参数、走默认档，绝不拿兼容性赌速度。
 * @param {unknown} info llm.resolveModelInfo 的返回值。
 * @returns {string | undefined} 支持的轻量思考档或空。
 */
function pickLightEffort(info) {
  const efforts = info !== null && typeof info === 'object' && Array.isArray(info.reasoning?.efforts)
    ? info.reasoning.efforts
    : []
  const ids = new Set(efforts.map((item) => item?.id).filter((id) => typeof id === 'string'))
  for (const id of ['none', 'minimal', 'low']) if (ids.has(id)) return id
  return undefined
}

/**
 * 向当前模型路由查询可用思考档；只读、失败降级。
 * @param {any} llm 宿主 LLM 服务。
 * @param {{provider: string, model: string}} route 当前路由。
 * @param {AbortSignal} signal 本次调用取消信号。
 * @returns {Promise<string | undefined>} 轻量档或空。
 */
async function pickReasoningEffort(llm, route, signal) {
  if (typeof llm?.resolveModelInfo !== 'function') return undefined
  try {
    return pickLightEffort(await llm.resolveModelInfo(route.provider, route.model, signal))
  } catch {
    return undefined
  }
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
  const system = `${SYSTEMS[level]}\n\n${lengthAnchor(level, options.text)}`
  const assembler = new BlockAssembler()
  const reasoningEffort = await pickReasoningEffort(llm, route, options.signal)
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
    temperature: level === 'term' ? 0.2 : 0.3,
    maxTokens: outputBudgetFor(level, options.text),
    ...reasoningEffort !== undefined ? { reasoningEffort } : {},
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
  SYSTEMS, DOCTRINE, LEVELS, OUTPUT_BUDGET, TIMEOUT_MS, outputBudgetFor, lengthAnchor,
  normalizeOutput, frameUserPrompt, routeOf, pickRoute, pickLightEffort, pickReasoningEffort, countCodePoints, summarizeUsage, normalizeLevel,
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
