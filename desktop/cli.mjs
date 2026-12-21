#!/usr/bin/env node
/** 命令行调用入口：让没有 HTTP 工具的 LLM / 脚本也能用一条命令锻造原话。 */
import fs from 'node:fs'
import { parseArgs } from 'node:util'
import { safeMessage } from './core.mjs'
import { resolveBaseUrl, callForgeApi } from './client.mjs'

export async function main(argv = process.argv.slice(2), io = { stdin: process.stdin, stdout: process.stdout, stderr: process.stderr, env: process.env }) {
  let values
  try {
    ({ values } = parseArgs({ args: argv, options: {
      text: { type: 'string', short: 't' }, level: { type: 'string', short: 'l', default: 'wild' },
      json: { type: 'boolean', default: false }, url: { type: 'string' }, token: { type: 'string', default: '' },
      help: { type: 'boolean', short: 'h', default: false }, version: { type: 'boolean', short: 'v', default: false },
    }, allowPositionals: false }))
  } catch (error) { io.stderr.write(`${error.message}\n`); return 2 }
  if (values.help) { io.stdout.write('用法: prompt-forge [--level term|wild] [--text "原话"] [--json]\n不给 --text 时从标准输入读取。也支持环境变量 PROMPT_FORGE_URL / PROMPT_FORGE_API_PORT / PROMPT_FORGE_API_TOKEN。\n'); return 0 }
  if (values.version) { const { APP_VERSION } = await import('./core.mjs'); io.stdout.write(`${APP_VERSION}\n`); return 0 }
  let text = values.text
  if (text === undefined) {
    const chunks = []
    for await (const chunk of io.stdin) chunks.push(chunk)
    text = Buffer.concat(chunks.map((c) => Buffer.isBuffer(c) ? c : Buffer.from(c))).toString('utf8').replace(/\r?\n$/, '')
  }
  try {
    const result = await callForgeApi({ text, level: values.level, baseUrl: values.url || resolveBaseUrl(io.env), token: values.token || io.env.PROMPT_FORGE_API_TOKEN || '' })
    io.stdout.write(values.json ? JSON.stringify(result, null, 2) + '\n' : result.text + '\n')
    return 0
  } catch (error) { io.stderr.write(`${safeMessage(error?.message || error)}\n`); return 1 }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url))) {
  process.exitCode = await main()
}
