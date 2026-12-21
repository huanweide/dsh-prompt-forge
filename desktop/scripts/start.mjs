/** 以真正的 Electron 主进程启动（清理可能继承的 ELECTRON_RUN_AS_NODE）。 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { syncCore } from './sync-core.mjs'

syncCore()
const require = createRequire(import.meta.url)
const electronPath = require('electron')
const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(electronPath, [desktopDir, ...process.argv.slice(2)], { stdio: 'inherit', env, windowsHide: false })
child.on('error', (error) => { process.stderr.write(`${error.message}\n`); process.exitCode = 1 })
child.on('exit', (code, signal) => { if (signal) process.kill(process.pid, signal); else process.exitCode = code ?? 1 })
