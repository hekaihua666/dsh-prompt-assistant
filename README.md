# 提示词助手（dsh-Prompt-Assistant）

DeepSeek Harness 桌面端和 Web 端的输入框补全插件。提供回答后的整句建议、当前会话历史匹配和停顿后的草稿续写三种补全；所有建议都只写入草稿，发送由你决定。

English overview: Prompt Assistant is a composer autocomplete plugin for DeepSeek Harness. After each completed reply it predicts your next prompt as gray ghost text, completes from recent session history, and optionally continues an unsent draft after a pause. Suggestions stay in the composer until you accept them. The UI is currently Chinese only.

## 先试一句

在同一会话发出「用一句话说明什么是递归」，等回答结束。再输入「用一句话」，后面会浮出灰色的「说明什么是递归」。按 → 补入「说明」，按 Tab 补完余下文字。

![会话历史补全实测](history.png)

输入框留空时，模型可以根据最近的问答建议下一步。

![回答后的整句建议，使用本地模拟模型联调](inline.png)

把「显示位置」改为「输入框上方」后，建议会显示在输入框上方：

![输入框上方的整句建议，使用本地模拟模型联调](dock.png)

| 操作 | 效果 |
|---|---|
| Tab | 采纳当前灰字，保留已经输入的内容（可在设置中改为 Ctrl + →） |
| → | 按中文或英文单词逐段补入（可关闭） |
| Esc | 忽略当前建议；首次预测失败时收起重试提示 |
| ↓ / ↑ | 空框有建议时换一条或回看；换一条每轮默认最多额外生成 3 次，可设为关闭或 1/2/3 次；↑ 回看复用已有结果，不调用模型 |
| 清空草稿 | 恢复本轮尚未被忽略的建议；空框按 Esc 忽略后不再恢复 |

候选请求失败后不会立即自动重试，已有建议会保留；重新清空输入框时会再次尝试同一序号。灰字旁提示「↓ 重试」时，按 ↓ 立即重试，不额外消耗换条次数。首次预测失败时，输入框内会显示「预测未完成，按 ↓ 重试」，按 ↓ 重试、按 Esc 收起提示（不记作忽略该轮）；重试不受「换一条次数」限制，关闭换一条后仍可按 ↓ 重试。设置页底部同时显示失败状态。

## 安装

1. 下载 [最新 Release](https://github.com/hekaihua666/dsh-prompt-assistant/releases/latest) 中的 `dsh-prompt-assistant.tgz` 并解压，或直接 `git clone` 本仓库。
2. 在 DeepSeek Harness 的「插件 → 添加插件 → 安装第三方插件」中选择包含 `package.json` 的目录，安装后启用。插件收录到 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 后，也可以直接从 DSH 插件市场安装。
3. 插件列表中的显示名保留为 `dsh-Prompt- Assistant`，请保留源码目录。升级时停用旧版「提示词助手」后重新安装或重启，原有的显示和模型偏好会沿用。

如果安装或升级后界面没有变化，请完全退出并重启 DeepSeek Harness。

## 设置、费用与数据

从左下角「更多」菜单进入「设置」（快捷键 Ctrl + Alt + ,），再选「提示词助手」。顶部开关控制整个插件。回答后预测、历史补全和「停顿后是否让模型续写」可分别开关。仅需要离线匹配时，保留历史补全，关闭另两项。设置页底部显示最近一次预测的状态（尚未发起预测、最近一次预测已完成、未取得建议等），状态变化会即时刷新；提供方读取失败或已保存的选项失效时也会在这里提示。

![提示词助手设置页，使用本地模拟提供方展示](settings.png)

| 分组 | 可以调整的选项 |
|---|---|
| 预测与风格 | 上下文 1/2/3/4 轮（默认 4）、整句目标长度 25/50/80/120 字（默认 50）、预测超时 8/15/25/45 秒（默认 25），以及最多 300 字的表达偏好 |
| 输入补全 | 历史匹配起始字数 1/2/3/5/8 字（默认 1）、续写起始字数 3/5/8/12/20 字（默认 3）、停顿 350/650/1000/1500/2500 毫秒（默认 650） |
| 快捷键与候选 | 整句采纳 Tab 或 Ctrl + →、逐词采纳开关、灰字旁快捷键提示开关、每轮换一条次数 关闭/1/2/3 次（默认 3） |

「模型提供方」和「预测模型」按当前 Harness 的实际配置读取，只列出有可用模型的提供方，有显示名称时优先显示名称。默认「跟随当前会话」，选定后整句预测与草稿续写都使用该提供方和模型。Harness 的提供方配置变化后设置页会自动刷新；已保存的提供方被移除时回退为「跟随当前会话」，已保存的模型不存在时只清空模型选择。

表达偏好会随整句预测和草稿续写发送给所选模型，保存在当前客户端。整句目标长度是给模型的写作指引。设置自动保存，已生成的候选沿用原结果。

- 回答后预测默认开启。可选框内灰字或输入框上方。主会话正常完成后，空输入框会自动请求一次预测；回合结束两分钟内（例如刷新页面后）仍可发起或复用这次预测。清空和回看复用结果，主动换一条才额外请求。上下文默认 4 轮。只包含插件加载后完成的用户和助手文字片段，宿主重启后清空。
- 历史补全默认开启。在本机匹配当前会话最近 60 条符合条件的单行用户消息，优先最近的前缀匹配。匹配忽略大小写、全半角和连续空白。不会为匹配调用模型或建立跨会话词库。
- 停顿续写默认关闭。开启后，本地无匹配且光标在末尾，编辑至少 3 个字符（默认，可调）且不超过 240 个字符的单行草稿并停顿后会发起模型请求。以 / 或 @ 起始的草稿跳过。输入法组合、选区、附件、队列及运行中的回合不展示补全。
- 停顿续写会将**未发送的草稿**和近期问答片段发送给模型提供方。每次停顿均可能计费，取消显示不保证供应商停止计费。涉及敏感资料请关闭续写。模型默认沿用会话最近使用的模型，也可在设置中指定提供方和模型。尚无会话路由时尝试宿主默认模型。
- 整句默认等待 25 秒，草稿续写最长等待 8 秒。模型输出异常时显示失败状态并保留已有建议；输出与已有候选重复时直接跳过，不重复展示。整句预测请求一旦发出，即使中途继续输入或关闭显示，已发起的调用仍可能完成并计费，结果会保留到本轮结束供清空后复用。

## Harness 版本兼容性

自插件 0.2.1 起声明的范围为 `>=0.2.0-rc.2 <0.4.0-0`。Harness 的版本检查包含预发布版，同一范围内的新版本可以沿用这个包。按 0.3.0-rc.4 的官方检查函数，当时已发布的 27 个版本都在范围内。升级到 0.4 系列前需重新验证。

| 实测 Harness | 测试环境 | 结果 |
|---|---|---|
| 0.2.0-rc.2 | npm Web | 通过 |
| 0.2.1-rc.5 | npm Web | 通过 |
| 0.2.2-rc.5 | Windows 桌面版自带 Web 运行时 | 通过 |
| 0.2.3-alpha.4 | npm Web | 通过 |
| 0.3.0-rc.4 | npm Web | 通过 |

上表为插件 0.2.1 的联调记录。插件 0.3.0 的设置页、快捷键和输入框流程另在 Windows 桌面版自带的 0.2.2-rc.5 运行时中验证；其余 4 个版本未对 0.3.0 复测。每个版本通过 Chrome 操作实际输入框，验证整句预测、上下键切换、历史匹配、逐词采纳、Tab 插入、停顿续写与 Esc；模型使用本地模拟适配器。tests/compatibility.mjs 覆盖这些输入框流程，不覆盖设置页和候选失败重试。其余范围内版本没有逐个运行，供应商适配和网络延迟不在本次测试内。

### 新版本复测

使用源码中的 tests/compatibility.mjs。需本机安装 Chrome 及符合目标 Harness 要求的 Node.js。下列 PowerShell 命令在临时目录安装测试依赖，不改桌面端的个人配置。可将版本号替换为待测版本。

```powershell
$check = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("dsh-check-" + [guid]::NewGuid()))
npm install --prefix $check.FullName --no-audit --no-fund --ignore-scripts @deepseek-ai/dsh@0.3.0-rc.4 playwright-core
node tests/compatibility.mjs $check.FullName
```

脚本第一个参数是装有 playwright-core 的目录；可选第二个参数为 Windows 桌面版安装目录，使用桌面自带的运行时和 CLI 复测。

## 已知限制

- 界面仅中文。locale 文件只提供插件列表中的名称和简介，英文界面下控件仍是中文。
- 依赖宿主输入框的 DOM 属性与槽位契约（如 data-composer-input、data-composer-placeholder、data-composer-card）；已用 engines 限制 Harness 版本，宿主大版本升级后需重新验证。
- 提供方和模型目录读取自 Harness：单个提供方 5 秒内未返回或读取失败会被跳过，没有可用模型的提供方不会显示；模型是否真正可调用仍由 Harness 在发起请求时校验。
- npm test 的 12 项单测覆盖宿主逻辑（含提供方过滤、显示名和失效回退），tests/compatibility.mjs 覆盖输入框流程；客户端纯逻辑（后缀切分、光标判断、按键接管）和设置页交互没有独立单测。
- 历史匹配只扫描当前会话最近 60 条符合条件的单行用户消息；预测上下文和设置页状态只在内存中保留，重启 Harness 后清空。

## 开发与参考

在源码目录运行 `npm test` 运行 12 项宿主单测（Node 22）。运行 `npm pack` 打包（包含运行文件、四张截图与 README）。实际延迟及建议质量取决于模型。

- `index.js` 宿主端：跟踪会话、调用模型、提供 `/api/dsh-prompt-assistant` 路由。
- `client.js` Web 端：输入框灰字/上方提示、按键处理与设置页。
- `tests/`：宿主单测、跨版本 Chrome 交互脚本与本地模拟模型。
- `screenshots.json`：插件市场展示截图清单。

交互参考 [dsh-suggest-ghost](https://github.com/dsh-plugin-collection/dsh-suggest-ghost) 的历史补全、停顿续写与逐词采纳，以及 [dsh-prompt-predict](https://github.com/ferrisching/dsh-prompt-predict) 的候选切换与口吻控制。宿主和客户端使用本项目自身的事件、路由及输入框槽位实现。

## 反馈与许可

问题或建议请提 [GitHub Issues](https://github.com/hekaihua666/dsh-prompt-assistant/issues)。项目以 [MIT 许可证](LICENSE) 开源，© 2026 hkh。
