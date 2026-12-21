/**
 * 独立桌面版共享内核：直接复用 DSH 插件的提示词、动态篇幅参考、token 预算与输出清理。
 * 不依赖 Electron，不依赖 DSH 宿主运行时；外部 HTTP / MCP / CLI 与桌面窗走同一条链路。
 */
import { __test__, normalizeLevel, outputBudgetFor, lengthAnchor } from './vendor/lib/index.js'

export const APP_NAME = 'Prompt Forge'
export const APP_VERSION = '0.5.0'
export const MAX_INPUT_CHARS = 12_000
export const DEFAULT_BASE_URL = 'https://api.siliconflow.cn/v1'
export const DEFAULT_MODEL = 'deepseek-ai/DeepSeek-V4.1-Flash'
export const DEFAULT_HOTKEY = 'Alt+Shift+F'
export const DEFAULT_API_PORT = 17862
export const LEVELS = Object.freeze(['term', 'wild'])

export class ForgeError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.name = 'ForgeError'
    this.code = code
    this.status = status
  }
}

/** 严格解析档位：桌面与外部接口只接受术语/增强。 */
export function parseLevel(value = 'wild') {
  if (value === 'term' || value === '术语' || value === '术语档') return 'term'
  if (value === 'wild' || value === 'enhance' || value === '增强' || value === '增强档') return 'wild'
  throw new ForgeError('invalid_level', 'level 只能是 term（术语）或 wild（增强）。', 400)
}

export function codePointLength(text) {
  return [...String(text ?? '')].length
}

/** 原稿只校验，不改写、不 trim，不让后续步骤有机会覆盖它。 */
export function validateSource(raw) {
  if (typeof raw !== 'string') throw new ForgeError('invalid_text', 'text 必须是字符串。', 400)
  if (raw.trim() === '') throw new ForgeError('empty_input', '先输入或粘贴一段原话。', 400)
  if (codePointLength(raw) > MAX_INPUT_CHARS) {
    throw new ForgeError('input_too_long', `原话超过 ${MAX_INPUT_CHARS} 字符上限，请缩短后再试；原稿未改动。`, 413)
  }
  return raw
}

/** 构造与 DSH 插件 v0.4.2 完全相同的 system / user / 采样参数。 */
export function buildRequest(raw, level) {
  const text = validateSource(raw)
  const tier = parseLevel(level)
  return {
    tier,
    source: text,
    system: `${__test__.SYSTEMS[tier]}\n\n${lengthAnchor(tier, text)}`,
    user: __test__.frameUserPrompt(text),
    temperature: tier === 'term' ? 0.2 : 0.3,
    maxTokens: outputBudgetFor(tier, text),
    inputChars: codePointLength(text),
    anchor: lengthAnchor(tier, text),
  }
}

/** 把 OpenAI-compatible 响应转成稳定结构；思考字段不混进成品。 */
export function extractCompletion(json) {
  const choice = json?.choices?.[0]
  const message = choice?.message
  let content = message?.content ?? json?.output_text ?? ''
  if (Array.isArray(content)) content = content.map((p) => typeof p === 'string' ? p : (p?.text ?? p?.content ?? '')).join('')
  if (typeof content !== 'string') content = ''
  const text = __test__.normalizeOutput(content)
  if (text === '') throw new ForgeError('empty_result', '模型返回了空结果，原输入和剪贴板都没有改动。', 502)
  const u = json?.usage || {}
  const promptTokens = Number(u.prompt_tokens ?? u.input_tokens ?? 0) || 0
  const completionTokens = Number(u.completion_tokens ?? u.output_tokens ?? 0) || 0
  const totalTokens = Number(u.total_tokens ?? (promptTokens + completionTokens)) || 0
  return {
    text,
    finishReason: choice?.finish_reason ?? null,
    usage: { promptTokens, completionTokens, totalTokens },
  }
}

export function joinEndpoint(baseUrl) {
  let base = String(baseUrl || DEFAULT_BASE_URL).trim().replace(/\/+$/, '')
  if (base.endsWith('/chat/completions')) return base
  return `${base}/chat/completions`
}

/**
 * 一次独立的模型调用。任何失败都抛 ForgeError，不触碰剪贴板或桌面会话。
 * @param {string} raw 原话
 * @param {'term'|'wild'} level 档位
 * @param {{apiKey:string,baseUrl?:string,model?:string,reasoningEffort?:string|null,timeoutMs?:number}} config
 * @param {{signal?:AbortSignal,fetchImpl?:typeof fetch}} [deps]
 */
export async function completeWithOpenAICompatible(raw, level, config, deps = {}) {
  const request = buildRequest(raw, level)
  if (!config || typeof config.apiKey !== 'string' || config.apiKey.trim() === '') {
    throw new ForgeError('unconfigured', '还没有配置模型 API Key。点右上角设置填入，或设置环境变量 PROMPT_FORGE_API_KEY。', 503)
  }
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch
  const endpoint = joinEndpoint(config.baseUrl)
  const model = String(config.model || DEFAULT_MODEL).trim() || DEFAULT_MODEL
  const timeoutMs = Number(config.timeoutMs) > 0 ? Number(config.timeoutMs) : 90_000
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; controller.abort() }, timeoutMs)
  const onAbort = () => controller.abort()
  if (deps.signal) {
    if (deps.signal.aborted) controller.abort()
    else deps.signal.addEventListener('abort', onAbort, { once: true })
  }
  const effort = config.reasoningEffort === null || config.reasoningEffort === undefined
    ? 'none'
    : String(config.reasoningEffort).trim()
  const body = {
    model,
    messages: [
      { role: 'system', content: request.system },
      { role: 'user', content: request.user },
    ],
    temperature: request.temperature,
    max_tokens: request.maxTokens,
    stream: false,
    ...(effort !== '' ? { reasoning_effort: effort } : {}),
  }
  const started = Date.now()
  try {
    let response
    try {
      response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey.trim()}` },
        body: JSON.stringify(body),
        signal: controller.signal,
      })
    } catch (error) {
      if (timedOut) throw new ForgeError('timeout', `模型 ${Math.round(timeoutMs / 1000)} 秒内没有完成；原输入与剪贴板保持原样。`, 504)
      if (deps.signal?.aborted || controller.signal.aborted) throw new ForgeError('cancelled', '已取消，原输入和剪贴板均未改动。', 499)
      throw new ForgeError('network_error', `连不上模型服务：${safeMessage(error)}`, 502)
    }
    const rawText = await response.text()
    let json
    try { json = JSON.parse(rawText) } catch { json = null }
    if (!response.ok) {
      const upstream = safeMessage(json?.error?.message ?? json?.message ?? rawText).slice(0, 300)
      const error = new ForgeError('upstream_error', `模型服务返回 ${response.status}：${upstream || '无错误说明'}`, 502)
      error.upstreamStatus = response.status
      throw error
    }
    if (!json) throw new ForgeError('bad_response', '模型服务返回的不是有效 JSON；原输入未改动。', 502)
    const completion = extractCompletion(json)
    return {
      ok: true,
      text: completion.text,
      level: request.tier,
      levelLabel: request.tier === 'term' ? '术语' : '增强',
      model: json?.model ?? model,
      elapsedMs: Date.now() - started,
      inputChars: request.inputChars,
      outputChars: codePointLength(completion.text),
      finishReason: completion.finishReason,
      usage: completion.usage,
    }
  } finally {
    clearTimeout(timer)
    deps.signal?.removeEventListener('abort', onAbort)
  }
}

export function safeMessage(error) {
  return String(error?.message ?? error ?? '未知错误').replace(/Bearer\s+\S+/gi, 'Bearer [redacted]').slice(0, 500)
}

export { normalizeLevel, outputBudgetFor, lengthAnchor, __test__ }
