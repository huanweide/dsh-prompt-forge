# Prompt Forge Desktop · 提示词锻炉悬浮版

独立的 Windows 桌面应用（Electron），不需要 DSH 运行。它把提示词锻炉的两档改写和回退留在系统剪贴板旁边，同时把同一个改写能力开放给其他 LLM 和程序调用。

紧凑半尺寸界面：面板原生窗口约 320×395 DIP、悬浮球约 38×38 DIP，内部排版按 0.5 等比缩放，保留原来的圆角、留白与字体比例。

## 直接使用成品

运行 `dist/PromptForge-win32-x64/PromptForge.exe`。分发时请保留整个 `PromptForge-win32-x64` 文件夹；免安装，首次启动的应用数据保存在 `%APPDATA%/PromptForge`。

1. 启动后出现常驻置顶的橙色小圆球；单击圆球或按全局热键 **Alt+Shift+F**，锻炉就从球心当前位置 **420ms 徐徐展开**（球靠近屏幕哪一侧，就朝屏幕内侧长，不来回跳动）。圆球可拖动，右键可展开或退出。
2. 在「原话输入」直接打字或粘贴；剪贴板里有文字时，从球/热键唤起的空输入框会自动带入并保留原稿。点「读剪贴板」可手动替换输入框内容。
3. 在下方选「术语」或「增强」。模型在后台改写，完成后自动把结果写回系统剪贴板；未开始时剪贴板保持原样。
4. 点「回退上一版」或按 **Alt+Backspace**：剪贴板切回上一版（术语 → 原输入 → …），再点「重做」或按 **Ctrl+Shift+Z** 可恢复下一版。原话框始终保留原输入，不会被结果或回退覆盖。
5. 右上角设置可修改 Base URL、模型、思考档、API Key、全局热键和本地接口端口；「录制热键」后按新组合键即可。按 **Esc** 可隐藏悬浮窗；应用不在前台时全局热键仍会唤回。
6. 按 **Esc** 或点右上角收起按钮时，面板沿同一锚点 **280ms 折回悬浮球**，动画结束才重新显示圆球；圆球保持唤起前的位置不动，不会因展开或收起被挪到别处。

模型接口兼容 OpenAI `chat/completions`。默认 Base URL 为 SiliconFlow，模型为 `deepseek-ai/DeepSeek-V4.1-Flash`；在设置里填入自己的 API Key 才能真实改写（桌面应用使用操作系统安全存储加密保存）。也可用 `PROMPT_FORGE_API_KEY`、`PROMPT_FORGE_BASE_URL`、`PROMPT_FORGE_MODEL`、`PROMPT_FORGE_HOTKEY`、`PROMPT_FORGE_API_PORT` 等环境变量覆盖。

## 给其他 LLM / 程序调用

桌面应用运行期间会在本机启动调用接口；它和界面共用改写内核，但**只返回文本，不读不写桌面剪贴板，也不改桌面会话历史或当前原话**。

- **HTTP**：`GET http://127.0.0.1:17862/v1/health` 查状态；`POST /v1/rewrite`，请求体 `{"text":"原话","level":"term"}`，`level` 还可以是 `wild`。成功返回 `{"ok":true,"text":"…",...}`，失败返回带 `error.code` 的 JSON。`GET /openapi.json` 和 `GET /v1/tool-schema` 提供机器可读契约。端口可在设置里修改；若设置了 `PROMPT_FORGE_API_TOKEN`，调用方需带对应令牌。
- **MCP stdio**：让 MCP 客户端启动 `node desktop/mcp-stdio.mjs`，工具名为 `prompt_forge`，参数 `text` 与 `level`（`term` / `wild`）。服务走本地 HTTP，需先启动桌面应用。
- **CLI**：`node desktop/cli.mjs --level term --text "帮我把这个登录页做快点"`，加 `--json` 输出完整结构；不给 `--text` 时从标准输入读。`--url` 可指定接口地址。

示例：

```powershell
$body = @{ text = '帮我把这个登录页做快点'; level = 'term' } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:17862/v1/rewrite' -ContentType 'application/json' -Body $body
```

## 从源码开发 / 重新打包

需要 Node.js 与 Windows PowerShell（离线打包用系统 `Compress-Archive`）。在 `desktop/` 目录：

```powershell
npm install
npm test                 # 会话状态机 / 接口 / 外部入口单元与契约测试
npm run test:e2e         # 开发态真实 Electron 验收（真实系统热键与剪贴板）
npm run package          # 生成 dist/PromptForge-win32-x64/PromptForge.exe
$env:PF_E2E_EXE = (Resolve-Path 'dist/PromptForge-win32-x64/PromptForge.exe')
npm run test:e2e         # 用成品 EXE 再走一遍验收
```

`npm start` 启动源码版；它会先清理父进程可能继承的 `ELECTRON_RUN_AS_NODE`，确保 Electron 以桌面主进程运行。`scripts/sync-core.mjs` 把仓库根目录 `lib/index.js` 的两档提示词与内核同步到 `desktop/vendor/core-source.mjs` 并拼出 `desktop/core.mjs`，打包前自动执行。`scripts/package.mjs` 使用本机已安装的 Electron 版本与本地 zip 缓存，不依赖打包时联网下载。

模块分工：

| 模块 | 职责 |
|---|---|
| `main.mjs` / `preload.cjs` | Electron 主进程：单实例、托盘、悬浮球、按需创建的置顶面板、全局热键、剪贴板读写、设置与运行时 IPC |
| `renderer/` | 悬浮球与主界面（纯 HTML/CSS/JS） |
| `session.mjs` | 纯状态机：原稿锁定、版本时间线、回退/重做、错误与并发保护 |
| `core.mjs` | 同步得到的内核：两档提示词、输入校验、OpenAI 兼容调用与错误映射 |
| `api-server.mjs` / `openapi.mjs` / `mcp-stdio.mjs` / `cli.mjs` / `client.mjs` | 外部调用面：本地 HTTP（OpenAPI）、MCP stdio、命令行与共享客户端 |
| `test/` / `scripts/e2e.mjs` | 单元测试与真实桌面端到端验收（含回退、热键修改、剪贴板逐字校验、三种外部入口） |

验收标准：**热键唤起 → 选档 → 结果入剪贴板 → 可回退到原输入**；唤起和回退都不丢原稿。端到端测试还会直接检查原生窗口的 `WS_EX_TOPMOST` 样式、展开/折回的动画与锚点、收起后悬浮球坐标逐值不变、面板最终边界包含悬浮球锚点、剪贴板保存的原始空白/emoji，以及 HTTP/MCP/CLI 不污染剪贴板与会话。
