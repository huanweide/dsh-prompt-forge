#!/usr/bin/env node
/** MCP stdio 桥：让支持 Model Context Protocol 的 LLM 把“提示词锻造”当工具调用。 */
import readline from 'node:readline'
import { pathToFileURL } from 'node:url'
import { APP_VERSION, MAX_INPUT_CHARS, parseLevel, safeMessage } from './core.mjs'
import { resolveBaseUrl, callForgeApi } from './client.mjs'

const PROTOCOL_VERSION = '2024-11-05'
const TOOL = {
  name: 'prompt_forge',
  description: '把用户的原始提示词锻造成更好的版本。term 只做忠于原意的专业术语精修；wild 在术语精修上补少量必要约束、交付与验收。返回可直接用于后续模型的文本。不要用它回答普通知识问题。',
  inputSchema: {
    type: 'object',
    properties: {
      text: { type: 'string', description: `用户的原始提示词，原样传入，最多 ${MAX_INPUT_CHARS} 字符。` },
      level: { type: 'string', enum: ['term', 'wild'], description: 'term=术语档；wild=增强档。' },
    },
    required: ['text', 'level'],
    additionalProperties: false,
  },
}

export async function handleMcpMessage(message, { call = callForgeApi, baseUrl = resolveBaseUrl(), token = process.env.PROMPT_FORGE_API_TOKEN || '' } = {}) {
  if (!message || typeof message !== 'object' || message.jsonrpc !== '2.0') {
    return { jsonrpc: '2.0', id: message?.id ?? null, error: { code: -32600, message: 'Invalid Request' } }
  }
  const { id, method, params } = message
  const isNotification = id === undefined || id === null
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return null
  if (method === 'initialize') {
    return { jsonrpc: '2.0', id, result: { protocolVersion: params?.protocolVersion || PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: { name: 'prompt-forge', version: APP_VERSION } } }
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} }
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: [TOOL] } }
  if (method === 'tools/call') {
    const name = params?.name
    if (name !== TOOL.name) return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: `未知工具：${name}` }] } }
    try {
      const args = params?.arguments || {}
      if (typeof args.text !== 'string' || args.text.trim() === '') throw new Error('text 不能为空。')
      const level = parseLevel(args.level ?? 'wild')
      const result = await call({ text: args.text, level, baseUrl, token })
      return { jsonrpc: '2.0', id, result: { isError: false, content: [{ type: 'text', text: result.text }], structuredContent: { text: result.text, level: result.level, model: result.model, elapsedMs: result.elapsedMs, usage: result.usage ?? null } } }
    } catch (error) {
      return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: safeMessage(error?.message || error) }] } }
    }
  }
  if (isNotification) return null
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } }
}

export function runMcpStdio({ input = process.stdin, output = process.stdout, deps } = {}) {
  const rl = readline.createInterface({ input, crlfDelay: Infinity, terminal: false })
  let queue = Promise.resolve()
  const write = (value) => { if (value) output.write(JSON.stringify(value) + '\n') }
  rl.on('line', (line) => {
    const trimmed = line.trim()
    if (!trimmed) return
    queue = queue.then(async () => {
      let message
      try { message = JSON.parse(trimmed) } catch { write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); return }
      const responses = Array.isArray(message) ? await Promise.all(message.map((m) => handleMcpMessage(m, deps))) : [await handleMcpMessage(message, deps)]
      for (const response of responses) write(response)
    }).catch((error) => { process.stderr.write(`[prompt-forge-mcp] ${safeMessage(error)}\n`) })
  })
  return new Promise((resolve) => rl.on('close', () => { queue.finally(resolve) }))
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await runMcpStdio()
}
