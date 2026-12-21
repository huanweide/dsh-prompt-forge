/** 打出可直接双击运行的 Windows x64 独立应用：dist/PromptForge-win32-x64/PromptForge.exe。 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { packager } from '@electron/packager'
import { syncCore } from './sync-core.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(ROOT, 'dist')
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const synced = syncCore()
process.stdout.write(`[package] 提示词内核已同步（${synced.changed ? '更新' : '最新'}，${synced.bytes} bytes）\n`)
const electronPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', 'electron', 'package.json'), 'utf8'))
const electronVersion = electronPkg.version
// @electron/packager 官方下载在受限网络里可能 ECONNRESET；已安装的 Electron 运行时是同一版本，可直接本地压缩复用。
const zipDir = path.join(ROOT, '.cache', 'electron-zip')
const zipName = `electron-v${electronVersion}-win32-x64.zip`
const zipPath = path.join(zipDir, zipName)
if (!fs.existsSync(zipPath)) {
  const electronDist = path.join(ROOT, 'node_modules', 'electron', 'dist')
  if (!fs.existsSync(path.join(electronDist, 'electron.exe'))) throw new Error('找不到已安装的 Electron 运行时，请先完成 npm install。')
  fs.mkdirSync(zipDir, { recursive: true })
  process.stdout.write(`[package] 首次离线打包：压缩本机 Electron ${electronVersion} 运行时（只需一次）…\n`)
  const q = (value) => `'${String(value).replaceAll("'", "''")}'`
  const script = `Compress-Archive -Path ${q(path.join(electronDist, '*'))} -DestinationPath ${q(zipPath)} -CompressionLevel Optimal -Force`
  const zipped = spawnSync('powershell.exe', ['-NoProfile', '-Command', script], { stdio: 'inherit', windowsHide: true })
  if (zipped.status !== 0 || !fs.existsSync(zipPath)) throw new Error('本地压缩 Electron 运行时失败。')
}

// 仅清理本工程自己的构建输出目录。
fs.rmSync(DIST, { recursive: true, force: true })
const started = Date.now()
const out = await packager({
  dir: ROOT,
  out: DIST,
  name: 'PromptForge',
  executableName: 'PromptForge',
  platform: 'win32',
  arch: 'x64',
  electronVersion,
  electronZipDir: zipDir,
  appVersion: pkg.version,
  buildVersion: pkg.version,
  overwrite: true,
  asar: true,
  prune: true,
  icon: path.join(ROOT, 'assets', 'icon.ico'),
  win32metadata: {
    CompanyName: 'huanweide',
    FileDescription: '提示词锻炉 Prompt Forge 独立桌面版',
    ProductName: 'Prompt Forge',
    InternalName: 'PromptForge',
    OriginalFilename: 'PromptForge.exe',
  },
  ignore: [
    /^\/dist($|\/)/, /^\/\.cache($|\/)/, /^\/\.e2e-runs($|\/)/, /^\/docs($|\/)/, /^\/scripts($|\/)/, /^\/test($|\/)/,
    /^\/node_modules($|\/)/, /^\/package-lock\.json$/, /^\/README\.md$/, /^\/\.gitignore$/,
  ],
})
const appDir = out[0]
const exe = path.join(appDir, 'PromptForge.exe')
if (!fs.existsSync(exe)) throw new Error(`打包完成但找不到可执行文件：${exe}`)
const asar = path.join(appDir, 'resources', 'app.asar')
if (!fs.existsSync(asar)) throw new Error(`打包完成但找不到 app.asar：${asar}`)
const info = {
  name: 'Prompt Forge', version: pkg.version, platform: 'win32', arch: 'x64', exe,
  asarBytes: fs.statSync(asar).size, builtAt: new Date().toISOString(), seconds: Math.round((Date.now() - started) / 100) / 10,
}
fs.writeFileSync(path.join(DIST, 'build-info.json'), JSON.stringify(info, null, 2) + '\n', 'utf8')
process.stdout.write(`[package] 完成：${exe}\n[package] app.asar ${info.asarBytes} bytes；耗时 ${info.seconds}s\n`)
