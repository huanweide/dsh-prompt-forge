import test from 'node:test'
import assert from 'node:assert/strict'
import { buildRequest, completeWithOpenAICompatible, extractCompletion, joinEndpoint, parseLevel, safeMessage, validateSource, __test__ } from '../core.mjs'

test('档位解析严格且兼容中文；非法档位直接报错', () => {
  assert.equal(parseLevel('term'), 'term')
  assert.equal(parseLevel('术语'), 'term')
  assert.equal(parseLevel('wild'), 'wild')
  assert.equal(parseLevel('增强'), 'wild')
  assert.equal(parseLevel('enhance'), 'wild')
  assert.throws(() => parseLevel('max'), (e) => e.code === 'invalid_level')
  assert.throws(() => parseLevel(''), (e) => e.code === 'invalid_level')
})

test('原话只校验不改写：空白、换行、emoji 原样进入请求', () => {
  const raw = '  第一行\n第二行 🚀 '
  assert.equal(validateSource(raw), raw)
  assert.throws(() => validateSource('   \n'), (e) => e.code === 'empty_input')
  assert.throws(() => validateSource(123), (e) => e.code === 'invalid_text')
  assert.throws(() => validateSource('字'.repeat(12001)), (e) => e.code === 'input_too_long')
  assert.equal(validateSource('字'.repeat(12000)).length, 12000)
})

test('请求复用 DSH 插件的系统提示、动态锚、原始用户消息与预算', () => {
  for (const level of ['term', 'wild']) {
    const raw = '帮我整理一下这个项目的发布说明，写短一点。'
    const req = buildRequest(raw, level)
    assert.equal(req.source, raw)
    assert.ok(req.system.startsWith(__test__.SYSTEMS[level]))
    assert.ok(req.system.includes(__test__.lengthAnchor(level, raw)))
    assert.equal(req.user, __test__.frameUserPrompt(raw))
    assert.equal(req.maxTokens, __test__.outputBudgetFor(level, raw))
    assert.equal(req.temperature, level === 'term' ? 0.2 : 0.3)
  }
})

test('OpenAI-compatible 调用：端点、头、思考档、预算与返回结构正确', async () => {
  let captured
  const fakeFetch = async (url, init) => {
    captured = { url, init, body: JSON.parse(init.body) }
    return { ok: true, status: 200, text: async () => JSON.stringify({ model: 'mock-model-v1', choices: [{ message: { content: '## 可能的问题\n这是精修后的正文。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 300, completion_tokens: 120, total_tokens: 420 } }) }
  }
  const raw = '原话：帮我把登录页做快点'
  const result = await completeWithOpenAICompatible(raw, 'term', { apiKey: 'sk-local-test', baseUrl: 'https://mock.example/v1/', model: 'my-model', reasoningEffort: 'none' }, { fetchImpl: fakeFetch })
  assert.equal(captured.url, 'https://mock.example/v1/chat/completions')
  assert.equal(captured.init.method, 'POST')
  assert.equal(captured.init.headers.Authorization, 'Bearer sk-local-test')
  assert.equal(captured.body.model, 'my-model')
  assert.equal(captured.body.stream, false)
  assert.equal(captured.body.reasoning_effort, 'none')
  assert.equal(captured.body.messages.length, 2)
  assert.equal(captured.body.messages[1].role, 'user')
  assert.ok(captured.body.messages[1].content.includes(raw))
  assert.equal(captured.body.max_tokens, __test__.outputBudgetFor('term', raw))
  assert.equal(result.text, '## 可能的问题\n这是精修后的正文。')
  assert.equal(result.level, 'term')
  assert.equal(result.levelLabel, '术语')
  assert.equal(result.model, 'mock-model-v1')
  assert.equal(result.usage.totalTokens, 420)
  assert.equal(result.source, undefined)
})

test('reasoningEffort 为空串时不发送参数；joinEndpoint 支持已带完整路径', async () => {
  let body
  await completeWithOpenAICompatible('x', 'wild', { apiKey: 'sk-test', baseUrl: 'https://mock.example/v1/chat/completions', reasoningEffort: '' }, { fetchImpl: async (url, init) => { body = JSON.parse(init.body); assert.equal(url, 'https://mock.example/v1/chat/completions'); return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: '输出' } }] }) } } })
  assert.equal('reasoning_effort' in body, false)
  assert.equal(joinEndpoint('https://mock.example/v1///'), 'https://mock.example/v1/chat/completions')
})

test('缺少 Key 不触网；上游错误、空结果、坏 JSON 都抛稳定错误码且不回显 Key', async () => {
  let touched = false
  await assert.rejects(() => completeWithOpenAICompatible('x', 'term', { apiKey: '' }, { fetchImpl: async () => { touched = true } }), (e) => e.code === 'unconfigured' && e.status === 503)
  assert.equal(touched, false)
  const cfg = { apiKey: 'sk-secret-value', baseUrl: 'http://127.0.0.1:1/v1', model: 'm' }
  await assert.rejects(() => completeWithOpenAICompatible('x', 'term', cfg, { fetchImpl: async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ error: { message: 'invalid api key' } }) }) }), (e) => e.code === 'upstream_error' && e.upstreamStatus === 401 && !e.message.includes('sk-secret-value'))
  await assert.rejects(() => completeWithOpenAICompatible('x', 'term', cfg, { fetchImpl: async () => ({ ok: true, status: 200, text: async () => '<html>gateway</html>' }) }), (e) => e.code === 'bad_response')
  await assert.rejects(() => completeWithOpenAICompatible('x', 'term', cfg, { fetchImpl: async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: '   ' } }] }) }) }), (e) => e.code === 'empty_result')
  assert.equal(safeMessage('Bearer abcdef 泄露'), 'Bearer [redacted] 泄露')
})

test('取消与超时映射为独立错误；数组 content 与推理字段分离', async () => {
  const waitingFetch = async (_url, init) => new Promise((_resolve, reject) => { init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))) })
  const controller = new AbortController()
  const cancelled = completeWithOpenAICompatible('原话', 'wild', { apiKey: 'sk-x', baseUrl: 'http://mock/v1' }, { fetchImpl: waitingFetch, signal: controller.signal })
  controller.abort()
  await assert.rejects(() => cancelled, (e) => e.code === 'cancelled' && e.status === 499)
  await assert.rejects(() => completeWithOpenAICompatible('原话', 'wild', { apiKey: 'sk-x', baseUrl: 'http://mock/v1', timeoutMs: 15 }, { fetchImpl: waitingFetch }), (e) => e.code === 'timeout' && e.status === 504)
  const completion = extractCompletion({ choices: [{ message: { content: [{ type: 'text', text: '第一段' }, { type: 'text', text: '，第二段' }], reasoning_content: '内部思考不要输出' }, finish_reason: 'length' }] })
  assert.equal(completion.text, '第一段，第二段')
  assert.equal(completion.finishReason, 'length')
  assert.ok(!completion.text.includes('内部思考'))
})
