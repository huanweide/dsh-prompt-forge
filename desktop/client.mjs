/** 外部程序的小型客户端：先读桌面应用写下的回环端口，再调用本地 HTTP API。 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DEFAULT_API_PORT } from './core.mjs'

export function resolveDataDir(env = process.env) {
  if (env.PROMPT_FORGE_DATA_DIR) return path.resolve(env.PROMPT_FORGE_DATA_DIR)
  const appData = env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
  return path.join(appData, 'PromptForge')
}

export function resolveBaseUrl(env = process.env, fsImpl = fs) {
  if (env.PROMPT_FORGE_URL) return String(env.PROMPT_FORGE_URL).replace(/\/+$/, '')
  if (env.PROMPT_FORGE_API_PORT) return `http://127.0.0.1:${env.PROMPT_FORGE_API_PORT}`
  try {
    const runtime = JSON.parse(fsImpl.readFileSync(path.join(resolveDataDir(env), 'runtime.json'), 'utf8'))
    if (Number.isInteger(runtime.port) && runtime.port > 0 && runtime.port < 65536) return `http://127.0.0.1:${runtime.port}`
  } catch { /* 应用尚未启动或运行文件暂不存在 */ }
  return `http://127.0.0.1:${DEFAULT_API_PORT}`
}

export async function callForgeApi({ text, level = 'wild', baseUrl, token = '', fetchImpl = globalThis.fetch, timeoutMs = 120_000, signal }) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const relay = () => controller.abort()
  if (signal) { if (signal.aborted) controller.abort(); else signal.addEventListener('abort', relay, { once: true }) }
  try {
    let response
    try {
      response = await fetchImpl(`${String(baseUrl).replace(/\/+$/, '')}/v1/rewrite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ text, level }),
        signal: controller.signal,
      })
    } catch (error) {
      const reason = controller.signal.aborted ? '等待超时或被取消' : (error?.cause?.code || error?.message || '连接失败')
      throw new Error(`连不上提示词锻炉本地接口（${String(baseUrl)}）：${reason}。请确认桌面应用正在运行。`)
    }
    let payload
    try { payload = await response.json() } catch { throw new Error(`本地接口返回了非 JSON（HTTP ${response.status}）。`) }
    if (!response.ok || !payload?.ok) {
      const error = new Error(payload?.error?.message || `本地接口返回 HTTP ${response.status}`)
      error.code = payload?.error?.code || `http_${response.status}`
      throw error
    }
    return payload
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', relay)
  }
}
