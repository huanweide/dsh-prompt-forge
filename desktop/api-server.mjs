/** 仅回环地址的本地调用接口。HTTP 调用不改桌面输入、历史或剪贴板。 */
import http from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { APP_VERSION, ForgeError, LEVELS, MAX_INPUT_CHARS, parseLevel, safeMessage, validateSource } from './core.mjs'

const MAX_BODY_BYTES = 256 * 1024
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])
const API_VERSION = '1'

function send(res, status, payload, extra = {}) {
  if (res.writableEnded) return
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extra,
  })
  res.end(body)
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let done = false
    const fail = (error) => { if (!done) { done = true; reject(error) } }
    req.on('data', (chunk) => {
      if (done) return
      size += chunk.length
      if (size > MAX_BODY_BYTES) { fail(new ForgeError('body_too_large', '请求体超过 256 KiB。', 413)); req.resume(); return }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (done) return
      done = true
      let value
      try { value = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') }
      catch { reject(new ForgeError('invalid_json', '请求体必须是 JSON 对象。', 400)); return }
      if (!value || typeof value !== 'object' || Array.isArray(value)) { reject(new ForgeError('invalid_json', '请求体必须是 JSON 对象。', 400)); return }
      resolve(value)
    })
    req.on('error', fail)
  })
}

function tokenMatches(header, expected) {
  if (!expected) return true
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false
  const a = Buffer.from(header.slice(7)); const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function toolSchema() {
  return {
    type: 'function',
    function: {
      name: 'prompt_forge',
      description: '把用户的原始提示词锻造成更好的版本。term 只做忠于原意的专业术语精修；wild 在术语精修上补少量必要约束、交付与验收。返回可直接用于后续模型的文本。不要用它回答普通知识问题。',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: `用户的原始提示词，原样传入，最多 ${MAX_INPUT_CHARS} 字符。` },
          level: { type: 'string', enum: ['term', 'wild'], description: 'term=术语档；wild=增强档。' },
        },
        required: ['text', 'level'],
        additionalProperties: false,
      },
    },
  }
}

export function openApiDocument() {
  return {
    openapi: '3.1.0',
    info: { title: 'Prompt Forge Local API', version: APP_VERSION, description: '提示词锻炉桌面应用的本地回环调用接口；HTTP 调用不触碰桌面剪贴板与会话。' },
    servers: [{ url: '/', description: '仅 127.0.0.1' }],
    paths: {
      '/v1/health': { get: { summary: '运行状态', responses: { 200: { description: 'JSON' } } } },
      '/v1/rewrite': {
        post: {
          summary: '把原话锻造成术语档或增强档提示词',
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', additionalProperties: false, required: ['text', 'level'], properties: { text: { type: 'string', maxLength: MAX_INPUT_CHARS }, level: { type: 'string', enum: LEVELS } } } } } },
          responses: { 200: { description: '包含 text 的 JSON；失败为 {ok:false,error:{code,message}}' }, 400: { description: '输入错误' }, 502: { description: '上游模型错误' } },
        },
      },
    },
  }
}

/**
 * @param {{forge:(text:string,level:'term'|'wild',deps:{signal:AbortSignal})=>Promise<object>, getModel:()=>string, apiToken?:string}} options
 */
export async function startApiServer({ forge, getModel = () => '', apiToken = '', port = 17862, host = '127.0.0.1', onError = () => {} }) {
  if (host !== '127.0.0.1') throw new Error('Prompt Forge API 只允许绑定 127.0.0.1')
  const expectedToken = String(apiToken || '')

  const server = http.createServer(async (req, res) => {
    try {
      const hostname = String(req.headers.host || '').replace(/:\d+$/, '').toLowerCase()
      if (!LOOPBACK_HOSTS.has(hostname)) { send(res, 403, { ok: false, error: { code: 'forbidden_host', message: '只接受回环地址访问。' } }); return }
      if (req.headers.origin) { send(res, 403, { ok: false, error: { code: 'browser_origin_forbidden', message: '此接口供本地程序调用，不接受浏览器跨源请求。' } }); return }
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const route = url.pathname
      if (req.method === 'GET' && route === '/v1/health') {
        send(res, 200, { ok: true, name: 'dsh-prompt-forge', version: APP_VERSION, apiVersion: API_VERSION, model: getModel(), levels: LEVELS, maxInputChars: MAX_INPUT_CHARS, authRequired: !!expectedToken })
        return
      }
      if (req.method === 'GET' && route === '/openapi.json') { send(res, 200, openApiDocument()); return }
      if (req.method === 'GET' && route === '/v1/tool-schema') { send(res, 200, toolSchema()); return }
      if (route !== '/v1/rewrite') { send(res, 404, { ok: false, error: { code: 'not_found', message: '没有这个接口。' } }); return }
      if (req.method !== 'POST') { send(res, 405, { ok: false, error: { code: 'method_not_allowed', message: '请用 POST /v1/rewrite。' } }); return }
      if (!tokenMatches(req.headers.authorization, expectedToken)) { send(res, 401, { ok: false, error: { code: 'unauthorized', message: '缺少或错误的本机 API Token。' } }); return }
      const contentType = String(req.headers['content-type'] || '').toLowerCase()
      if (!contentType.includes('application/json')) { send(res, 415, { ok: false, error: { code: 'unsupported_media_type', message: 'Content-Type 必须是 application/json。' } }); return }
      const body = await readJson(req)
      if (typeof body.text !== 'string') throw new ForgeError('invalid_text', 'text 必须是字符串。', 400)
      validateSource(body.text)
      const level = parseLevel(body.level)
      const controller = new AbortController()
      const onClose = () => { if (!res.writableEnded) controller.abort() }
      res.on('close', onClose)
      let result
      try { result = await forge(body.text, level, { signal: controller.signal }) }
      finally { res.off('close', onClose) }
      send(res, 200, {
        ok: true,
        text: result.text,
        level: result.level,
        levelLabel: result.levelLabel,
        model: result.model,
        elapsedMs: result.elapsedMs,
        inputChars: result.inputChars,
        outputChars: result.outputChars,
        finishReason: result.finishReason ?? null,
        usage: result.usage ?? null,
        source: 'local-api',
      })
    } catch (error) {
      const status = Number(error?.status) >= 400 && Number(error?.status) <= 599 ? Number(error.status) : 500
      const payload = { ok: false, error: { code: error?.code || 'internal_error', message: safeMessage(error?.message || error) } }
      try { send(res, status, payload) } catch (inner) { onError(inner) }
    }
  })
  server.requestTimeout = 120_000
  server.headersTimeout = 15_000
  server.keepAliveTimeout = 5_000

  let lastError
  for (let offset = 0; offset <= 10; offset += 1) {
    const wanted = Number(port) === 0 ? 0 : Number(port) + offset
    try {
      await new Promise((resolve, reject) => {
        const onListening = () => { server.off('error', onFail); resolve() }
        const onFail = (error) => { server.off('listening', onListening); reject(error) }
        server.once('error', onFail)
        server.once('listening', onListening)
        try { server.listen(wanted, '127.0.0.1') } catch (error) { server.off('listening', onListening); reject(error) }
      })
      const address = server.address()
      const actualPort = typeof address === 'object' && address ? address.port : wanted
      return {
        server,
        port: actualPort,
        url: `http://127.0.0.1:${actualPort}`,
        close: () => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections?.() }),
      }
    } catch (error) {
      lastError = error
      if (error?.code !== 'EADDRINUSE' || Number(port) === 0) break
    }
  }
  throw lastError
}
