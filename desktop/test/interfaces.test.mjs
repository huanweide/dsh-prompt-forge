import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { Readable } from 'node:stream'
import { startApiServer, toolSchema, openApiDocument } from '../api-server.mjs'
import { handleMcpMessage } from '../mcp-stdio.mjs'
import { main as runCli } from '../cli.mjs'
import { ForgeError } from '../core.mjs'

async function fixture(token = '') {
  const calls = []
  const forge = async (text, level, { signal }) => {
    calls.push({ text, level, aborted: signal.aborted })
    await new Promise((r) => setTimeout(r, 4))
    return { ok: true, text: `${level === 'term' ? '术语精修' : '增强完成'}：${text}`, level, levelLabel: level === 'term' ? '术语' : '增强', model: 'mock-model', elapsedMs: 4, inputChars: [...text].length, outputChars: [...text].length + 5, finishReason: 'stop', usage: { promptTokens: 10, completionTokens: 8, totalTokens: 18 } }
  }
  const api = await startApiServer({ forge, getModel: () => 'mock-model', apiToken: token, port: 0 })
  return { api, calls }
}

test('本地 HTTP：health / OpenAPI / tool schema / rewrite 返回可调用文本与用量', async (t) => {
  const { api, calls } = await fixture()
  t.after(() => api.close())
  const health = await (await fetch(`${api.url}/v1/health`)).json()
  assert.equal(health.ok, true)
  assert.equal(health.version, '0.5.1')
  assert.equal(health.authRequired, false)
  assert.deepEqual(health.levels, ['term', 'wild'])
  const doc = await (await fetch(`${api.url}/openapi.json`)).json()
  assert.equal(doc.openapi, '3.1.0')
  assert.ok(doc.paths['/v1/rewrite'].post)
  assert.equal(doc.info.version, '0.5.1')
  assert.equal((await (await fetch(`${api.url}/v1/tool-schema`)).json()).function.name, 'prompt_forge')
  assert.equal(toolSchema().function.parameters.properties.level.enum.length, 2)
  assert.equal(openApiDocument().paths['/v1/rewrite'].post.requestBody.required, true)

  const raw = '  帮我把这段\n写短一点 🚀 '
  const response = await fetch(`${api.url}/v1/rewrite`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: raw, level: 'wild' }) })
  assert.equal(response.status, 200)
  const json = await response.json()
  assert.equal(json.ok, true)
  assert.equal(json.text, `增强完成：${raw}`)
  assert.equal(json.level, 'wild')
  assert.equal(json.source, 'local-api')
  assert.equal(json.usage.totalTokens, 18)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].text, raw, '外部接口也绝不 trim 原话')
  assert.equal(calls[0].level, 'wild')
})

test('本地 HTTP 参数校验与错误码：空文本、坏档位、坏 JSON、错误 Content-Type、404、405', async (t) => {
  const { api } = await fixture()
  t.after(() => api.close())
  const post = (body, headers = { 'Content-Type': 'application/json' }) => fetch(`${api.url}/v1/rewrite`, { method: 'POST', headers, body })
  let r = await post(JSON.stringify({ text: ' \n', level: 'term' }))
  assert.equal(r.status, 400); assert.equal((await r.json()).error.code, 'empty_input')
  r = await post(JSON.stringify({ text: 'x', level: 'max' }))
  assert.equal(r.status, 400); assert.equal((await r.json()).error.code, 'invalid_level')
  r = await post('{not json')
  assert.equal(r.status, 400); assert.equal((await r.json()).error.code, 'invalid_json')
  r = await post(JSON.stringify({ text: 'x', level: 'term' }), { 'Content-Type': 'text/plain' })
  assert.equal(r.status, 415)
  r = await post('[]'); assert.equal(r.status, 400)
  r = await post(JSON.stringify({ text: 'x', level: 'term' }) + ' '.repeat(300_000)); assert.equal(r.status, 413)
  r = await fetch(`${api.url}/v1/rewrite`); assert.equal(r.status, 405)
  r = await fetch(`${api.url}/nope`); assert.equal(r.status, 404)
})

test('本地 HTTP 安全：拒绝浏览器 Origin、非回环 Host；可选 Bearer 认证', async (t) => {
  const { api } = await fixture('local-secret-token')
  t.after(() => api.close())
  const body = JSON.stringify({ text: 'x', level: 'term' })
  let r = await fetch(`${api.url}/v1/rewrite`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
  assert.equal(r.status, 401); assert.equal((await r.json()).error.code, 'unauthorized')
  r = await fetch(`${api.url}/v1/rewrite`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong' }, body })
  assert.equal(r.status, 401)
  r = await fetch(`${api.url}/v1/rewrite`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body })
  assert.equal(r.status, 403); assert.equal((await r.json()).error.code, 'browser_origin_forbidden')
  r = await fetch(`${api.url}/v1/rewrite`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer local-secret-token' }, body })
  assert.equal(r.status, 200)
  const port = api.port
  const status = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/v1/health', headers: { Host: 'evil.example' } }, (res) => { res.resume(); resolve(res.statusCode) })
    req.on('error', reject); req.end()
  })
  assert.equal(status, 403)
})

test('MCP stdio 协议层：initialize、tools/list、tools/call 成功与错误、未知方法', async () => {
  const init = await handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } })
  assert.equal(init.result.serverInfo.name, 'prompt-forge')
  assert.equal(init.result.capabilities.tools instanceof Object, true)
  const list = await handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  assert.equal(list.result.tools[0].name, 'prompt_forge')
  assert.deepEqual(list.result.tools[0].inputSchema.properties.level.enum, ['term', 'wild'])
  const calls = []
  const deps = { baseUrl: 'http://127.0.0.1:1', call: async (args) => { calls.push(args); return { text: 'MCP 输出', level: 'term', model: 'm', elapsedMs: 1, usage: null } } }
  const ok = await handleMcpMessage({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'prompt_forge', arguments: { text: '  原话  ', level: 'term' } } }, deps)
  assert.equal(ok.result.isError, false)
  assert.equal(ok.result.content[0].text, 'MCP 输出')
  assert.equal(calls[0].text, '  原话  ')
  assert.equal(calls[0].level, 'term')
  const badLevel = await handleMcpMessage({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'prompt_forge', arguments: { text: 'x', level: 'bad' } } }, deps)
  assert.equal(badLevel.result.isError, true)
  const unknownTool = await handleMcpMessage({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'other', arguments: {} } }, deps)
  assert.equal(unknownTool.result.isError, true)
  assert.equal(await handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }), null)
  assert.equal((await handleMcpMessage({ jsonrpc: '2.0', id: 6, method: 'foo' })).error.code, -32601)
})

test('CLI：参数 / stdin / JSON 输出走真实本地 HTTP 接口', async (t) => {
  const { api, calls } = await fixture()
  t.after(() => api.close())
  async function invoke(argv, stdinText = '') {
    const out = []; const err = []
    const code = await runCli(argv, { stdin: Readable.from(stdinText ? [Buffer.from(stdinText)] : []), stdout: { write: (s) => out.push(s) }, stderr: { write: (s) => err.push(s) }, env: {} })
    return { code, out: out.join(''), err: err.join('') }
  }
  let res = await invoke(['--url', api.url, '--text', '手写原话', '--level', 'term'])
  assert.equal(res.code, 0); assert.equal(res.out, '术语精修：手写原话\n')
  assert.equal(calls.at(-1).level, 'term')
  res = await invoke(['--url', api.url, '--level', 'wild', '--json'], '来自 stdin 的原话\n')
  assert.equal(res.code, 0)
  const json = JSON.parse(res.out)
  assert.equal(json.text, '增强完成：来自 stdin 的原话')
  assert.equal(calls.at(-1).text, '来自 stdin 的原话')
  res = await invoke(['--url', api.url, '--text', 'x', '--level', 'max'])
  assert.equal(res.code, 1); assert.match(res.err, /level 只能是/)
  res = await invoke(['--help']); assert.equal(res.code, 0); assert.match(res.out, /用法/)
  res = await invoke(['--version']); assert.equal(res.code, 0); assert.match(res.out, /^0\.5\.1/)
})

test('API 失败保持错误码：上游错误转 502，原话不改', async (t) => {
  const api = await startApiServer({ port: 0, getModel: () => 'm', forge: async () => { throw new ForgeError('upstream_error', '模型服务返回 500：boom', 502) } })
  t.after(() => api.close())
  const r = await fetch(`${api.url}/v1/rewrite`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '原文', level: 'term' }) })
  assert.equal(r.status, 502)
  const json = await r.json()
  assert.equal(json.ok, false); assert.equal(json.error.code, 'upstream_error'); assert.match(json.error.message, /boom/)
})
