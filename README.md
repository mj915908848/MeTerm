<div align="center">

<img src="docs/images/logo.png" alt="MeTerm Logo" width="128">

# MeTerm

**支持本地、SSH 与 JumpServer 会话的跨平台终端**

[![CI](https://github.com/mj915908848/MeTerm/actions/workflows/ci.yml/badge.svg)](https://github.com/mj915908848/MeTerm/actions/workflows/ci.yml)
[![Build macOS](https://github.com/mj915908848/MeTerm/actions/workflows/build-macos.yml/badge.svg)](https://github.com/mj915908848/MeTerm/actions/workflows/build-macos.yml)
[![Build Windows](https://github.com/mj915908848/MeTerm/actions/workflows/build-windows.yml/badge.svg)](https://github.com/mj915908848/MeTerm/actions/workflows/build-windows.yml)

[MIT 许可证](LICENSE) · [最新版本](https://github.com/mj915908848/MeTerm/releases/latest) · [历史版本](https://github.com/mj915908848/MeTerm/releases)

[English](./README_EN.md) · [常用操作](#常用操作) · [更新记录](UPDATE.md) · [下载安装](#下载安装) · [快速开始](#快速开始) · [文档](#文档) · [开源致谢](#开源致谢)

</div>

---

## 截图预览

| 终端主界面 | 分屏布局 |
|:---:|:---:|
| ![terminal](docs/images/terminal.png) | ![split-pane](docs/images/split-pane.png) |

| SFTP 文件管理 | 主页搜索 |
|:---:|:---:|
| ![file-manager](docs/images/file-manager.png) | ![home-search](docs/images/home-search.png) |

| JumpServer 资产浏览 | JumpServer 终端 | JumpServer 文件管理 |
|:---:|:---:|:---:|
| ![jumpserver-browser](docs/images/jumpserver-3.png) | ![jumpserver-terminal](docs/images/jumpserver-2.png) | ![jumpserver-files](docs/images/jumpserver-1.png) |

| AI 助手 | 设置面板 |
|:---:|:---:|
| ![ai-capsule](docs/images/ai-capsule.png) | ![settings](docs/images/settings.png) |

---

## 常用操作

| 操作 | macOS | Windows |
|---|---|---|
| 全局搜索 | `⌘⇧P` | `Ctrl+Shift+P` |
| 全局搜索（仅首页） | `⌘K` | `Ctrl+K` |
| 保存或打开工作区 | `⌘⇧O` | `Ctrl+Shift+O` |
| 搜索当前窗格 | `⌘F` | `Ctrl+Shift+F` |
| 插入或执行命令片段 | `⌘⇧S` | `Ctrl+Shift+S` |
| 开关分屏同步输入 | `⌘⇧I` | `Ctrl+Shift+I` |

### 首页仪表盘

首页显示已保存连接、当前窗口的在线窗格和可恢复的工作区数量。点击在线会话可跳转到对应分屏。收藏和最近连接中的 SSH 状态来自已有会话，不会主动探测主机。点击工作区卡片可恢复布局，默认不切换目录。各模块可独立折叠，重新打开首页时保留选择。

### 全局搜索

点击首页连接列表上方的「全局搜索」或终端工具栏的放大镜，输入主机名、地址、分组、工作区名或设置关键词。用 ↑↓ 选择，Enter 打开，Esc 清空或关闭。选中主机后可按 Shift+Enter 新建会话，按 ⌘E 或 Ctrl+E 编辑连接。在首页选择「在连接列表中筛选」可保留匹配主机并继续多选，点 × 清除筛选。

在终端中还能切换 AI 助手、打开可用的文件管理器，或按名称查找快捷命令。命令正文不参与搜索。发送前请核对完整命令和目标范围，尤其是在开启分屏同步输入时。

### 终端右侧工具栏

Windows 和 macOS 上，点击终端右侧图标可切换 AI、文件管理、服务器信息和主机备忘。再次点击收起，切换工具时 AI 对话和正在执行的任务保留。服务器信息仅用于直连 SSH。备忘跟随当前分屏，远程主机按地址和端口区分。拖动面板左边缘调整宽度。新安装默认使用树形文件侧栏，已有的底部抽屉偏好会保留。

### 自定义快捷键

在「设置 › 快捷键」按操作名或当前组合键搜索。点击键位，按 ⌘ 或 ⌘⇧（Windows 用 Ctrl+Shift）加字母即可保存，Esc 取消。冲突或保留键不会覆盖原配置。可单独恢复或全部重置。Windows 终端聚焦时普通 Ctrl 字母键留给 Shell。

### 查找和恢复设置

在 Windows 和 macOS 的设置窗口按 Ctrl+F 或 ⌘F 搜索，可混用中英文关键词，例如 `AI 上下文`、`终端 font size`。按 Esc 清空搜索。选「常用」直达高频选项，在终端和 AI 页面可按分组跳转。

「已修改」列出可恢复的偏好设置，显示当前值和默认值。点击名称定位原选项，也可以单项恢复，或核对清单后恢复该分类。凭据、权限规则、主机备忘和命令片段不参与恢复。

### 保存和恢复工作区

在 Windows 和 macOS 的首页连接列表中，按住 Ctrl（macOS 用 ⌘）逐个选择 SSH 主机，或按住 Shift 连选。选中至少两台后，点击列表底部的「SSH 工作区」。可预览独立标签、左右分屏或四宫格，点击「立即打开」创建会话，或输入名称保存到工作区列表。保存时无需连接主机。

1. 排好标签和分屏，点击工具栏的布局图标，输入名称并选择「保存当前窗口」。使用已有名称时会先询问是否覆盖。
2. 在工作区列表点击「打开」。MeTerm 会在当前窗口追加标签，恢复分屏方向、比例和焦点。某个标签连接失败时，其他标签仍可打开。网络恢复后，点击「仅重试失败标签」即可重试，已打开的标签不会重复连接。分屏标签会整体重试。

每个工作区最多保存 64 个窗格。布局、目录和连接标识保存在本机。重新打开会创建新会话，工作区不保存密码、终端输出或运行中的进程。

- **本地**使用默认 Shell 打开已记录的目录。
- **SSH** 使用已保存的连接。目录恢复默认关闭。开启 Shell Hook 后，可在工作区面板勾选目录恢复。MeTerm 会在 Bash 或 Zsh 的首个提示符尝试执行 `cd`。
- **JumpServer** 会重新验证资产和账号，必要时需要重新登录。

### 批量操作

在 Windows 或 macOS 的首页多选 2 到 64 个已保存的 SSH 连接，点击「批量操作」。每个连接使用当前窗口最近访问的匹配窗格。请先启用 Shell Hook 并连接主机，确保终端停在空闲提示符。未连接、忙碌或重复的目标会标为「未发送」。

输入一条非交互式命令，核对命令、账号、主机、窗格和目录后确认。最多同时执行 4 台，结果按主机显示。收到非零退出码时可单台重试。多台失败时，点击「仅重试失败主机」，核对命令和主机列表后确认。忙碌、已断线或工作目录已变化的窗格会跳过。超时或等待输入时，请先回终端检查。停止后续发送或关闭面板不会终止已经发出的命令。请勿在命令中填写密码或令牌。

### 查看命令结果

打开终端下方的历史记录，按主机和执行结果筛选，或搜索命令和目录。当前窗格可复制上次输出、重新运行单行命令，或为失败命令生成 AI 分析草稿。**发送前请检查草稿**，其中可能包含输出末尾的 4,000 个字符。

退出码和耗时需要 Shell Hook。耗时优先采用 Shell 上报值，缺失时根据提交到提示符返回的时间估算。在「设置 › 终端 › 命令辅助」中可关闭结果记录，或开启耗时达到 30 秒的命令通知。通知默认关闭，还需允许终端通知。

### 对比文件修改

编辑文件后，点击编辑器底部的「查看修改」，按行对比当前文本与上次保存的内容。首次保存前，以打开时的文本为准。对比使用本地快照，无法检测其他程序对远程文件的修改。

保存时可以继续编辑。再次按保存，编辑器会在前一次写入成功后保存最后一次提交的版本。之后的编辑仍会标记为未保存。

---

## 核心特性

**三种会话类型：**

- **本地终端** — 开箱即用的本地 Shell 会话
- **SSH 远程连接** — 密码/密钥认证，连接远程服务器
- **JumpServer 堡垒机** — 浏览并连接堡垒机资产（已测试 v2 与 v4，支持 MFA 认证）

在「设置 › 连接 › 导入导出 › 导入 OpenSSH 配置」选择 `~/.ssh/config`，即可预览并导入已设置 `User` 的命名主机。同名连接会被跳过。支持 `Host`、`HostName`、`User`、`Port` 和每台主机一个 `IdentityFile`。依赖跳板或配置多把密钥的主机会跳过，目前暂不支持含 `Include` 或 `Match` 的文件。

**标签页管理：**

- 多标签页，拖拽排序，拖出标签创建新窗口
- 分屏布局（水平/竖直分割，各分屏独立会话）
- 全局搜索（macOS 用 Cmd+Shift+P，Windows 用 Ctrl+Shift+P）
- Windows 和 macOS 上，单击首页左侧 SSH 连接查看详情、主机备忘与 AI 记忆。双击或按 Enter 优先切换到当前窗口最近使用的匹配窗格，按住 Shift 可新建会话。快速切换器也支持 Shift+Enter。
- 主机列表同时显示名称、账号和地址。编辑 SSH 连接时可直接选择密码或公钥认证，测试和保存前会检查主机、用户名及端口，启用代理时也会检查代理地址和端口。
- 用空格组合筛选条件，例如 `group:生产 user:admin status:connected`。还支持 `status:connecting` 和 `status:failed`。全局搜索仅在主动选择「网络搜索」时将当前查询发给 SearXNG。
- SSH 连接失败时可在失败标签中查看详情、编辑或重试。可选的 AI 诊断会先预览通用故障描述，确认后只发送预览文本。

**终端增强：**

- AI 助手 & Agent — 浮动对话面板或侧栏模式，支持 OpenAI 兼容 / Anthropic / Gemini 三种协议；Agent 模式新增多面板感知、文件传输、任务规划、结构化搜索和会话 PTY 锁
- **Agent 执行进度（Windows / macOS）** — 工具调用默认折叠。摘要显示本组步骤、工具名、目标窗格和异常状态，命令失败时显示可用的退出码。点击摘要展开步骤，再点击单步查看输出，也可用 Enter 或空格。确认请求、等待输入和传输控件单独显示。
- **Agent 技能（Windows / macOS）** — 在「设置 › AI › Agent Skills」管理本机模板，或点击 AI 对话顶部的叠层图标，选用主机巡检、服务日志排查、部署前检查等示例。用 `{{服务名}}`、`{{分钟数}}` 等参数定制任务。核对预览、主机和窗格后点击「发送给 Agent」。只有发送的内容会进入对话，沿用当前模型、权限和历史设置。请勿填写密钥。
- **智能故障诊断（Windows / macOS）** — 在 AI 面板顶部打开「Agent 技能 › 故障诊断」。若最近一条手动命令失败且有追踪记录，会预填退出码、命令及可匹配的输出片段，也可以手动粘贴报错。常见凭据会尝试遮盖，发送前请核对预览和目标窗格。本轮沿用当前对话、个人偏好和主机备忘，不自动附加终端缓冲区，不允许执行命令或读写文件。检索同主机历史片段需另行确认。
- **Agent 任务续跑（Windows / macOS）** — 任务取消、报错或达到步数上限时，在对话底部点击「继续任务」。开启「保存 AI 对话历史」后，意外退出也可在同一主机打开原对话，从最近保存的进度继续。请先核对账号、窗格和工作目录。续跑会要求模型先核实实际状态，命令和文件写入需重新确认。程序不会自动重放旧命令，无法保证中断前的最后一次操作已记录。
- **Agent 文件撤销（Windows / macOS）** — 任务结束后，可在「文件变更」中查看和撤销本地或 SFTP 的 `write_file`、`edit_file` 修改。当前聊天面板仅在内存保留最近 8 份快照，限修改前后均不超过 256 KiB 的已有 UTF-8 文本。撤销需原会话有效且文件内容仍匹配。新建文件、敏感路径、符号链接、sudo 和终端命令不支持撤销。
- **AI 历史检索（Windows / macOS）** — 开启「保存 AI 对话历史」后，可在 Agent 模式下问“上次这台机器的 Nginx 证书是怎么续签的？”每次最多预览 3 条同一主机的旧对话片段，确认后才会发给模型。请先检查敏感信息。主机备忘按发送时锁定的窗格载入。SSH 按地址和端口区分，同一主机的不同账号共享记录。
- **主机备忘（Windows / macOS）** — 在 AI 面板或「设置 › AI › 主机备忘」按条编辑、分类和置顶。相同内容会去重，保留路径大小写。每条显示来源和更新时间，旧版记录沿用原主机备忘的时间。可逐条「暂停 AI 使用」或恢复。暂停的备忘不再作为主机备忘发给模型，已发送的对话内容不变。AI 整理时保留置顶和暂停项。每台主机限 4000 字符，请勿保存密钥。
- **个人偏好（Windows / macOS）** — 在「设置 › AI › 个人偏好」填写回复方式、工作习惯和操作提醒，每栏最多 500 字符。先保存，再打开跨主机共享。默认关闭，开启后本机各主机的 AI 对话都会把偏好发送给当前模型。关闭后保留本地内容，清空可删除。请勿填写密钥。操作提醒不会修改 Agent 权限。
- **经验建议（Windows / macOS）** — Agent 在同一窗格执行多步操作并取得成功的检查结果后，可在最终回复下方建议一条排障或部署经验。核对目标主机和内容后，可编辑、忽略或保存到主机备忘的「经验」分类。自动模式也需手动保存。不会为总结单独请求模型。可在「设置 › AI › 主机备忘」关闭建议。
- SFTP 文件管理 — 面包屑导航、键盘导航、文件搜索、多选操作、远程复制/移动、chmod 权限修改、书签收藏、限速控制、传输通知、拖拽上传、断点续传、SFTP 自适应流水线高速并行传输
- **SFTP 批量下载（macOS 和 Windows）** — 在侧栏或抽屉用 ⌘（Windows 用 Ctrl）多选，或用 Shift 连选，右键选择「下载」。只选多个文件时，同名文件自动编号。选中目录时可混选文件，默认下载到新建的本地目录并保留目录结构，也可另存为 .tar.gz。普通下载在远端缺少 tar 或使用 JumpServer 时会自动改用逐项 SFTP 传输。每个会话的上传和下载并发数可分别设置为 1–3。
- 在 macOS 和 Windows 的文件侧栏搜索后，按 Enter 定位首项。底部抽屉筛选会在排序和刷新后保留，切换目录时清空。被筛选隐藏的文件会移出多选范围。
- 内置编辑器 — 远程文件直接编辑、Markdown 渲染预览、图片预览、自动换行、多格式化支持（JSON/XML/HTML/CSS）、[查看修改](#对比文件修改)
- Shell Hook 注入 — 基于 OSC 7766/7768 语义提示符：点击移动光标、拖拽选中编辑命令区；无 Hook 时自动回退
- 命令补全 & tldr 帮助卡片。macOS 和 Windows 可在「设置 → 终端 → 命令辅助」开启行内补全，输入至少两个字符后优先推荐当前主机同目录的历史命令。按 → 填入，Esc 取消，回车才执行。
- **终端查找** — 在当前窗格的输出中搜索，macOS 用 Cmd+F，Windows 用 Ctrl+Shift+F。支持正则表达式和区分大小写。
- **命令片段** — 在「设置 › 终端 › 命令片段」管理常用命令，按 Cmd/Ctrl+Shift+S 打开面板，可插入或执行所选片段。
- **分屏同步输入** — 按 Cmd/Ctrl+Shift+I 开关，把键入和粘贴同步到当前标签的所有窗格。开启时窗格边框会高亮。
- 全局搜索 — 本地命令 + Web 搜索（需自建 [SearXNG](https://github.com/searxng/searxng) 实例）
- 主题与背景 — 8 套终端配色，支持自定义背景图片
- 终端字体增强 — 字重控制、文字锐化、字体大小快捷键（Ctrl/Cmd +/-）

**网络：**

- 断线自动重连 — 环形缓冲区补发丢失数据。macOS 和 Windows 唤醒后会尝试重新连接仍在运行的终端会话，临时失败最多重试 5 次。已结束的 SSH 会话需重新登录。系统报告离线时，可在普通 SSH 断线窗格选择「联网后重连一次」。网络恢复且窗口可见两秒后，MeTerm 会尝试新建 SSH 会话。等待期间可取消，或立即手动重连。此操作不会恢复远端进程。

**其他：**

- Windows 右键菜单集成（在 MeTerm 中打开）
- 终端内文件路径可点击（直接打开文件/文件夹）
- SSH 代理支持 — SOCKS5 / HTTP CONNECT，JumpServer 可独立配置代理
- OSC 增强 — OSC 52 剪贴板穿透、OSC 8 超链接、图片显示协议
- Chrome 风格标签切换快捷键（Ctrl/Cmd 1-9）
- 窗口置顶按钮
- 启动时自动新建本地会话（可选）
- 国际化（中/英） · 桌面通知

---

## 平台支持

| 平台 | 架构 | 系统要求 |
|------|------|------|
| macOS | Apple Silicon (arm64) | macOS 14 或更新版本 |
| macOS | Intel (x86_64) | macOS 14 或更新版本 |
| Windows | x64 | [Windows 运行要求](WINDOWS.md#runtime-requirements--运行要求) |

---

## 下载安装

[下载最新安装包](https://github.com/mj915908848/MeTerm/releases/latest)

| 平台 | 安装包 |
|------|--------|
| macOS (Apple Silicon) | `MeTerm_x.x.x_aarch64.dmg` |
| macOS (Intel) | `MeTerm_x.x.x_x64.dmg` |
| Windows (x64) | `MeTerm_x.x.x_x64-setup.exe` |

使用 v0.4.2 或更高版本时，可在应用内检查更新。使用 v0.4.1 时，请从 [Releases](https://github.com/mj915908848/MeTerm/releases/latest) 手动下载安装包。

### macOS 首次打开被拦下怎么办

若 CI 未配置付费 Apple Developer ID 签名与公证 Secrets，本仓库 Release 里的 macOS 包
**没有 Apple Developer ID 签名，也没有走公证** —— 那需要每年 ¥688 的付费开发者账号。
因此 macOS 的 Gatekeeper 会在首次启动时拦下它，提示"无法验证开发者"。
**这不是包坏了**，按下面的步骤做一次，之后就是普通 App。

**安装**

打开 dmg，把 `MeTerm.app` 拖到同一个窗口里的 `Applications` 快捷方式上，安装就完成了 ——
全程没有安装脚本。

**然后放行首次打开**，两种方式任选：

**方式一：走系统设置（不需要终端）**

1. 在「应用程序」里双击 MeTerm，弹出提示后点「完成」
2. 打开 **系统设置 → 隐私与安全性**，向下滚动到「安全性」
3. 找到关于 MeTerm 的那条提示，点 **「仍要打开」**，用 Touch ID 或密码确认
4. 再双击一次即可

> macOS 15 (Sequoia) 起 **「右键 → 打开」这个老办法已被 Apple 移除**，网上多数教程还在教它，
> 实际点不动；只能走系统设置或下面的命令行。

**方式二：一行命令**

```bash
xattr -cr "/Applications/MeTerm.app"
```

> 映像里**刻意不放任何脚本**。放行脚本只有在「在映像窗口里双击」时才可能运行，而这条路径在出货前
> 无法验证 —— 真机上实测会被 Gatekeeper 拦下且放行不了。既然验证不了，就不该把它当成安装方式；
> 上面这套「拖进应用程序 + 系统设置放行」是 macOS 的标准路径。

**升级后反复要求输入钥匙串密码**

SSH 密码存在钥匙串里，每个连接一条。只有 ad-hoc 签名的包，钥匙串只按二进制哈希认它，每个版本都会变，
所以升级后每个连接都会再弹一次密码框。维护者可以把一张代码签名证书（免费的 Apple Development 证书即可）
导出为 `.p12`，在仓库 Secrets 里配置 `MACOS_STABLE_SIGN_CERTIFICATE`（p12 的 base64）和
`MACOS_STABLE_SIGN_CERTIFICATE_PASSWORD`，CI 在没有 Developer ID 时会用它固定签名（不公证，首次打开仍需上面的放行）。
换成固定签名后的第一次启动，每个连接会最后再问一次，点「始终允许」，之后升级就不再询问。

---

## 快速开始

### 环境要求

| 依赖 | 版本 | 安装方式 |
|------|------|----------|
| **Node.js** | 22（运行测试需 22.6 或更新版本） | [下载 Node.js](https://nodejs.org/) |
| **Rust** | latest stable | `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \| sh` |
| **Make** | — | macOS 自带 |

### 启动开发环境

`make desktop-dev` 和 `make desktop-run-dev` 都要求本机钥匙串里有可用的 Apple Development 签名身份。需要时可在 Xcode 中创建。Windows 的 WSL 开发流程见 [Windows 开发指南](WINDOWS.md#development-and-build-requirements--开发与构建要求)。

```bash
# 克隆项目
git clone https://github.com/mj915908848/MeTerm.git
cd MeTerm

# 安装桌面端前端依赖
cd desktop && npm ci && cd ..

# 启动桌面应用开发模式
make desktop-dev
```

日常开发可用 `make desktop-dev` 热更新。若要测试签名后的调试包或开发凭据恢复，请启动隔离的 MeTerm Dev。

```bash
make desktop-run-dev              # 构建、签名并打开 MeTerm Dev.app（com.meterm.dev）
```

该目标不会打开或覆盖已安装的正式版 `MeTerm.app`。后续重建需保持同一签名身份，
以确保开发 Keychain 的访问要求仍与应用匹配。

预期签名证书的 CN 与 Team ID 会在构建时从本机钥匙串解析
（`scripts/dev-relay-provenance.sh`），并以 `METERM_DEV_SIGNER_CN` /
`METERM_DEV_TEAM_ID` 注入，因此证书名中的个人 Apple ID 与账号 Team ID 都不会
写入仓库。两个目标都会在调用 Tauri 前解析签名身份。如果找不到有效身份，命令会提前退出。
可以用以下命令检查当前身份或指定其他证书。

```bash
bash scripts/dev-relay-provenance.sh --check
METERM_DEV_SIGNER_CN='Apple Development: you@example.com (XXXXXXXXXX)' make desktop-dev
```

只有 `desktop-build-dev` 会同时启用 `development-mobile-control` 与
`development-credential-recovery`。Release 构建会拒绝该恢复 feature；导入命令执行前还会
校验当前运行的确实是指定签名身份的 `MeTerm Dev.app`。

`MeTerm Dev` 启动时绝不会扫描正式版 Keychain。开发凭据缺失时，只能在对应 SSH 保存连接的
右键菜单中主动选择开发专用导入；原生本机身份确认只展示这一条连接的精确 authority。
若 macOS 显示钥匙串弹窗，只选择“允许”，绝不要选择“始终允许”。该入口只允许读取已经隔离待处置的
正式 `com.meterm.app.ssh.v2` 条目，绝不读取新的正式 v3 库；已绑定的 v2 凭据必须与 authority
完全匹配，旧版未绑定 v2 只会在本次明确身份确认后绑定到提示中展示的 authority。副本写入
隔离的开发 service；取消或失败后不会在下次启动自动重试，开发版正常运行也不会回退读取
正式凭据库。桌面私钥文件路径不会从 v2 复制，必须在本机重新选择，以便系统身份确认展示规范化后的
实际路径；ssh-agent/默认私钥授权不读取生产密钥字节，只在 owner confirmation 后写入新的 authority
marker。

旧 localStorage/name-keyed SSH、Remote、JumpServer 与设置凭据也不会在普通启动时自动打开钥匙串；
启动只检查 Web Storage，并记录脱敏的 pending/manual/complete 状态或非敏感 presence cache。
需要时请在对应连接/设置界面重新保存；正式、经本机身份确认的 recovery UI 落地前，不宣称分发包
能够恢复这些旧凭据。

Windows 开发（从 WSL 执行）：

```bash
make desktop-dev-win              # 启动开发
```

<details>
<summary><b>构建安装包</b></summary>

#### macOS

```bash
make release-macos                # 当前架构
make release-macos-arm64          # Apple Silicon
make release-macos-x86_64         # Intel
make release-macos-all            # 同时构建两个架构

# 使用本机 Keychain 里的 Developer ID 签名，不会导出私钥
APPLE_SIGNING_IDENTITY='Developer ID Application: …' \
  ./build-macos.sh --arch arm64 --sign

# 公证还需设置 APPLE_API_KEY_ID、APPLE_API_ISSUER_ID，以及指向本机
# App Store Connect .p8 文件的 APPLE_API_KEY_PATH
APPLE_SIGNING_IDENTITY='Developer ID Application: …' \
  ./build-macos.sh --arch arm64 --sign --notarize
```

#### Windows

```bash
make desktop-build-win            # 从 WSL 一键构建
```

#### 通用

```bash
make desktop-build                # Tauri 生产构建（当前平台）
```

</details>

---

## 架构概览

从 v0.2.0 起，MeTerm 已从 Go sidecar 架构迁移到**纯 Rust 进程内后端**，消除了外部进程管理和进程间通信的开销。

```text
MeTerm/
├── desktop/              # Tauri v2 桌面应用
│   ├── src/              #   前端 TypeScript（220+ 模块）
│   │   ├── ai-*          #     AI 助手（浮动对话、工具、代理、审计日志）
│   │   ├── file-*        #     SFTP 文件管理器与内置编辑器
│   │   ├── session*      #     会话管理（Tauri IPC）
│   │   ├── terminal-*    #     终端实例与 IPC 传输层
│   │   ├── split-pane*   #     分屏布局
│   │   └── ...
│   ├── tests/            #   前端单元与回归测试（.test.mts）
│   └── src-tauri/        #   Rust 后端
│       └── src/
│           ├── commands/  #     Tauri IPC 命令（终端 Channel、会话、窗口、菜单、AI 等）
│           └── server/    #     进程内后端（会话管理、PTY/SSH、JumpServer 本机 HTTP）
│               ├── session/    # 会话状态机与管理器
│               ├── terminal/   # 跨平台 PTY（Unix/Windows/WSL/SSH）
│               ├── executor/   # 本地与 SSH 执行器
│               ├── jumpserver/ # JumpServer 资产浏览
│               ├── dispatch/   # 二进制协议消息路由
│               ├── file_handler/ # 文件传输（SFTP 自适应流水线）
│               ├── auth        # Bearer token 与回环来源鉴权
│               └── ...
├── docs/                 # API、二进制协议与配置文档
└── scripts/              # 构建与开发签名辅助脚本
```

## 技术栈

| 层级 | 技术 |
|------|------|
| **后端** | Rust, Axum, Tokio, xpty（跨平台 PTY）, russh / russh-sftp（SSH 终端与文件传输） |
| **前端** | TypeScript, Vite, xterm.js 5.x, CodeMirror 6 |
| **桌面** | Tauri v2 (Rust + TypeScript), reqwest, keyring |
| **更新（`main`）** | `tauri-plugin-updater` 读取 GitHub Releases 的 `latest.json` 并校验更新包签名 |

### 架构亮点

- **单进程架构** — 后端服务通过 Tokio 在进程内运行，无需管理外部 sidecar 进程
- **跨平台 PTY** — 统一抽象 Unix PTY、Windows ConPTY、WSL 和 SSH 终端
- **会话状态机** — Created → Running → Draining（环形缓冲区保存输出）→ Closed，支持无缝重连
- **二进制协议** — Tauri IPC 上的自定义二进制消息传输，高效终端 I/O
- **SFTP 自适应流水线** — 基于 RTT 动态窗口调整（2→64），实现高吞吐文件传输
- **桌面端 SSH 传输后端** — 桌面 SSH 上传和下载可走独立原生 SSH 传输路径，避免终端链路上的传输瓶颈

---

## 文档

| 文档 | 说明 |
|------|------|
| [REST API 参考](docs/API.md) | 回环 HTTP 接口、鉴权及保存连接的 SSH 错误 |
| [二进制协议](docs/PROTOCOL.md) | 终端二进制协议规范 |
| [配置参考](docs/CONFIGURATION.md) | 服务端默认值、客户端设置、会话角色 |
| [Windows 指南](WINDOWS.md) | Windows 运行要求、开发与打包 |

---

## 贡献

欢迎提交 Issue 和 Pull Request！

1. Fork 本仓库
2. 创建功能分支 (`git checkout -b feature/amazing-feature`)
3. 提交修改 (`git commit -m 'Add amazing feature'`)
4. 推送分支 (`git push origin feature/amazing-feature`)
5. 创建 Pull Request

---

## 开源致谢

MeTerm 的诞生离不开以下优秀的开源项目，感谢所有贡献者！

完整的第三方许可证信息请参阅 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。

---

## 许可证

[MIT License](LICENSE)
