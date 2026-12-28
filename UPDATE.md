# MeTerm 更新记录

## v0.10.0-rc.4

### 相比 RC.3 的修复

- AI 面板打开后，Shell Hook 注入、失效或恢复时，对应会话的图标会实时更新。
- 编辑待授权命令时，原来的允许按钮会停用。执行卡片和历史会显示编辑后的命令，拒绝执行的命令不会写入可重跑历史。
- AI 查询可识别常见的 grep 无匹配结果，保留退出码 1，避免连续无匹配导致任务中止。复合命令会提示前序状态未确认，仍显示可识别的上游错误。
- 分屏任务保留发送时的目标窗格编号，方便查看和恢复历史。

### 升级前请注意

本候选版尚未完成 macOS 和 Windows 真机验收。请先备份配置。依赖工作区或 JumpServer 入口的用户请继续使用 v0.9.0。

---

## Changelog (English)

### Fixes since RC.3

- The AI panel now updates the Shell Hook indicator when the hook becomes active, is lost or recovers in the corresponding session.
- Editing a command disables the original approval button. The card and history reflect the edited command. Rejected commands stay out of runnable history.
- Recognized grep misses retain exit code 1 without triggering the consecutive error limit. Compound commands flag unverified earlier steps and keep recognizable upstream errors visible.
- Split-pane history retains the pane targeted when the request was sent.

### Before upgrading

Native testing on macOS and Windows is still pending. Back up your settings first. Stay on v0.9.0 if you rely on workspaces or the JumpServer entry point.

## v0.10.0-rc.3

### 相比 RC.2 的修复

- 在 AI 输入栏或侧栏粘贴图片时，修复一次按键添加两张相同图片的问题。
- 在 macOS 和 Linux 上打开或收起 AI 面板、切换工具时，立即同步终端尺寸，减少当前命令行换行错位。拖动窗口时仍会等尺寸稳定后再通知 Shell。

### 升级前请注意

本候选版尚未完成 macOS 和 Windows 真机验收。请先备份配置。依赖工作区或 JumpServer 入口的用户请继续使用 v0.9.0。

---

## Changelog (English)

### Fixes since RC.2

- Fixed a single paste shortcut adding the same image twice in the AI input bar or chat sidebar.
- On macOS and Linux, toggling AI panels or switching tools now sends the new terminal size to the shell immediately to reduce incorrect line wrapping. During window drags, the shell still receives the final size after resizing settles.

### Before upgrading

Native testing on macOS and Windows is still pending. Back up your settings first. Stay on v0.9.0 if you rely on workspaces or the JumpServer entry point.

## v0.10.0-rc.2

### 升级前请注意

本候选版未进行 macOS 和 Windows 真机验收。建议升级前备份配置。依赖工作区或 JumpServer 的用户请继续使用 v0.9.0。

### 相比 rc.1 的变化

- 左侧文件树或底部文件抽屉可以与右侧 AI、监控或备忘同时使用。减少切换面板时的终端闪烁，修复提示框等背景透明问题。
- 截图编码与 AI 文件操作移至后台。剪贴板图片上限为 4000 万像素。
- 限制终端输入积压，改用二进制 IPC 传输，按终端解析进度控制高速输出。共享会话有其他正常客户端时，持续满载 5 秒的慢客户端会断开。
- 拖放大文件时优先使用流式上传。无法取得本地路径且文件超过 50 MiB 时，请使用上传按钮。

---

## Changelog (English)

### Before upgrading

This candidate has not been tested on physical macOS or Windows devices. Back up your settings first. Stay on v0.9.0 if you require workspaces or JumpServer.

### Changes since rc.1

- Keep the file tree or bottom drawer open alongside AI, monitoring or notes. Reduced terminal flicker and fixed transparent tooltips.
- Moved screenshot encoding and AI file operations off the UI thread. Clipboard images are limited to 40 megapixels.
- Bounded terminal input, switched to binary IPC and paced output by parser progress. In shared sessions with healthy peers, a client at capacity for five seconds is disconnected.
- Stream large dropped files when a local path is available. Otherwise use Upload for files over 50 MiB.

## v0.10.0-rc.1

### 升级前请注意

这是候选版，尚未进行 macOS 和 Windows 真机验收。工作区和 JumpServer 堡垒机入口已移除。依赖这些功能的用户请继续使用 v0.9.0。建议升级前备份配置，回退到旧版时部分新偏好可能不会显示。

### 桌面与连接

- 统一工具栏图标、菜单、表单和弹窗。点击终端标签栏的「+」可选择新建连接的方式。
- 重新整理设置分类，支持按组恢复默认值。返回连接列表时保留滚动位置和选择。
- 优化 SSH 失败后的重连、编辑和诊断操作，减少切换文件侧栏时的终端重绘。
- MeAgent 历史记录移至标题栏，精简权限提示，按需加载模型菜单，关闭会话时释放监听器。

---

## Changelog (English)

### Before upgrading

This release candidate has not been tested on physical macOS or Windows devices. Workspaces and JumpServer integration have been removed. Stay on v0.9.0 if you rely on either feature. Back up your configuration before upgrading. Older versions may not display preferences saved in this release.

### Desktop and connections

- Standardized toolbar icons, menus, forms and dialogs. Use **+** in the tab bar to choose how to start a session.
- Reorganized settings and added per-group resets. Returning to the connection list preserves selection and scroll position.
- Clarified reconnect, edit and diagnostic actions after SSH failures. Reduced terminal redraws when switching the file sidebar.
- Moved MeAgent history to the header, simplified permission notices, loaded model menus on demand and released listeners when sessions close.

## v0.9.0

### 桌面界面与终端

- macOS 和 Windows 首页集中展示连接和工作区，可按分组、收藏或最近访问筛选。终端左侧连接栏可收起，右侧可切换 AI、文件、监控和备忘，状态栏移到底部。
- 在 SSH 标签中点击「+」或按 ⌘D（Windows 用 Ctrl+Shift+D），即可新开一条到当前主机的连接。Windows 的 Ctrl+D 仍交给终端。
- 移除终端分屏和同步输入。旧工作区打开时会按原顺序将分屏展开为独立标签页，保留焦点，不改写原存档。需要向多台主机发送命令时，可在首页多选后使用「批量操作」。
- 选中终端文本可复制或加入 AI 草稿，确认后再发送。设置中新增主题预览、强调色和字体示例。

### 传输与连接

- 减少打开和关闭文件侧栏时的重复重绘。

- 批量操作支持「仅重试失败主机」。确认后只向返回非零退出码且仍符合条件的主机重发命令。

- 修复 JumpServer 重连与休眠恢复同时发生时，迟到的新会话可能替换已恢复终端的问题。重连提示消失后，重新认证也不会再触发下一次连接。

---

## Changelog (English)

### Desktop and terminal

- Filter connections by group, favorites or recent use on the new macOS and Windows home page. The terminal has a collapsible connection list, a right toolbar for AI, files, monitoring and notes, and a bottom status bar.
- Click **+** in an SSH tab or press ⌘D on macOS or Ctrl+Shift+D on Windows to open another connection to the same host. Ctrl+D still reaches the Windows terminal.
- Split panes and synchronized input have been removed. Older workspaces open each pane in a separate tab, preserving order and focus without rewriting the saved layout. Use **Batch commands** on the home page to run a command on multiple hosts.
- Copy selected terminal text or add it to an AI draft for review before sending. Settings now include theme previews, accent colors and a font sample.

### Transfers and connections

- Reduced redundant repaints when opening and closing the file sidebar.

- Batch commands can retry multiple failed hosts together. Review and confirm the eligible hosts with nonzero exit codes before resending.

- A late JumpServer login no longer replaces a terminal restored after sleep. Reauthentication also stops short of another connection attempt if the reconnect prompt has closed.

## v0.8.0

### SFTP 下载与传输

- 文件和文件夹可以混选。选择「下载」会在本地新建目录并保留目录结构和空文件夹，也可以选择「下载为压缩包 (.tar.gz)」。普通 SSH 优先流式打包，无需在服务器上保存临时压缩包。远端缺少 tar 或使用 JumpServer 时，普通下载会回退到逐项 SFTP 传输。
- 只选多个文件时，选一次保存位置即可，同名文件自动编号。每个会话可分别设置上传和下载并发数（1–3），暂停启动新任务，或为失败的普通文件选择新目录重试。
- 刷新目录时保留筛选条件，隐藏的条目会从选区移除。

### 连接与终端

- 离线时，普通 SSH 断线窗格可选择「联网后重连一次」，等待期间可以取消。JumpServer 保留原有登录流程。
- 恢复工作区时可按原标签编号查看错误，仅重试失败的标签。重试分屏标签会重新连接该标签内的所有窗格。
- SSH 主机密钥变更时，可在应用内确认并替换已保存的指纹。请先通过可信渠道核对新指纹。此操作不会修改系统的 known_hosts。
- 终端智能补全会结合当前主机和工作目录提供建议。

### 服务器信息与 AI

- 查看最近五分钟的 CPU、内存和网络趋势，可调整刷新间隔、暂停或手动刷新。支持搜索、排序进程和复制进程详情。
- 可预览并编辑服务器指标，再发送到当前 AI 会话进行分析。支持按主机暂停备忘，改进了 Agent 连续调用只读工具时的重试控制。

---

## Changelog (English)

### SFTP downloads and transfers

- Select files and folders together. Download preserves the directory tree and empty folders in a new local folder. You can also save a .tar.gz archive. Direct SSH streams the archive without leaving a temporary copy on the server. Regular downloads fall back to recursive SFTP on JumpServer or when tar is unavailable.
- For multiple files, pick a destination once. Duplicate names are numbered. Set independent upload and download limits of 1–3 per session, hold new tasks, or retry failed individual files in a new folder.
- Refreshing a directory keeps the filter and removes hidden items from the selection.

### Connections and terminal

- While offline, opt in to one SSH reconnect when the network returns. You can cancel while waiting. JumpServer keeps its existing login flow.
- Identify failed workspace tabs by their original numbers and retry only those tabs. Retrying a split tab reconnects all its panes.
- Replace a saved SSH host key in MeTerm after verifying the new fingerprint through a trusted channel. This leaves the system known_hosts file unchanged.
- Terminal suggestions take the current host and working directory into account.

### Server information and AI

- See five-minute CPU, memory and network trends. Change the refresh interval, pause or refresh manually. Search and sort processes and copy process details.
- Preview and edit server metrics before sending them to the current AI chat for analysis. Pause notes per host. Agent retries now account for consecutive batches of read-only tool calls.

## v0.7.0

### 快捷键变化

- 全局搜索使用 `⌘⇧P`（macOS）或 `Ctrl+Shift+P`（Windows）。原来使用这组快捷键的工作区改为 `⌘⇧O` 或 `Ctrl+Shift+O`。首页仍可按 `⌘K` 或 `Ctrl+K` 搜索。
- 在「设置 › 快捷键」搜索并修改 10 项常用操作。冲突或保留键会提示并保留原配置，可单项或全部恢复默认。

### 首页与终端

- 在同一个面板搜索连接、工作区、设置和快捷命令。首页可把搜索结果应用到连接列表，继续多选和批量操作。
- 首页仪表盘显示已保存连接、当前窗口的在线窗格和工作区。点击可跳转到对应分屏或恢复布局。模块记住折叠状态，连接状态来自已有会话。
- 终端右侧集中显示 AI、文件管理、服务器信息和主机备忘。再次点击收起，切换工具时保留 AI 对话。新安装默认使用树形文件侧栏，原有底部抽屉设置继续生效。

### Agent

- 工具调用默认折叠，摘要展示当前步骤、目标窗格和异常状态。点击展开可查看输出。确认请求、等待输入和传输控件保持可见。

---

## Changelog (English)

### Shortcut changes

- Global search uses `⌘⇧P` on macOS or `Ctrl+Shift+P` on Windows. Workspaces moved to `⌘⇧O` or `Ctrl+Shift+O`. Home still accepts `⌘K` or `Ctrl+K` for search.
- Search and rebind ten actions in Settings › Shortcuts. Conflicts and reserved keys leave the current binding intact. Reset one binding or all of them.

### Home and terminal

- Search connections, workspaces, settings and snippets in one panel. Apply a search to the connection list on Home to select multiple hosts and run batch actions.
- Home shows saved connections, live panes in this window and workspaces. Jump to a pane or restore a layout. Each section remembers its collapsed state. Connection status comes from existing sessions.
- Switch between AI, files, server info and host notes on the right rail. Click again to collapse. Switching tools preserves AI conversations. New installs use the file tree by default and existing drawer preferences are preserved.

### Agent

- Tool calls start collapsed. Summaries show the current step, target pane and issues. Expand to inspect output. Approvals, input prompts and transfer controls stay visible.

## v0.6.0

### 连接与工作区

- 在 Windows 和 macOS 首页多选 SSH 主机，预览标签、左右分屏或四宫格布局。可直接打开，也可以先保存工作区，稍后再连接。
- 选中 2 到 64 台主机后，可在「批量操作」中核对目标和命令。只向启用 Shell Hook 且处于空闲提示符的已连接窗格发送命令，跳过的目标会标为「未发送」。
- 打开已有连接时可复用当前窗口中的 SSH 窗格。连接编辑器改进了认证方式提示和输入校验。

### AI 与 Agent

- 按主机检索和预览历史对话。主机备忘支持编辑、置顶和查看来源。确认后可保存任务经验，也可单独开启跨主机的个人偏好。
- 在「设置 › AI」管理 Agent Skills，填入参数并预览任务和目标。中断后可确认目标再继续任务。新增失败诊断和本机运行统计。
- Agent 输入达到配置上下文窗口的 75% 时触发自动压缩，优先保留任务约束和终端证据。工具执行结果不确定时停止后续批量调用。
- 在「文件变更」查看并撤销符合条件的本地或 SFTP 文本修改。当前聊天面板仅在内存保留最近 8 份快照，单个已有文件修改前后均须不超过 256 KiB。终端命令和新建文件无法撤销。

### 设置

- 新增「常用」和「已修改」。在设置窗口按 `⌘F` 或 `Ctrl+F` 搜索中英文关键词。可对比当前值和默认值，逐项恢复或确认后按分类恢复。凭据、权限规则和记忆会保留。

---

## Changelog (English)

### Connections and workspaces

- Select multiple SSH hosts on Windows or macOS to preview tabs, side-by-side splits or a four-pane grid. Open the layout immediately or save it without connecting.
- Review a command and its targets across 2–64 hosts. Only connected, idle panes with Shell Hook receive the command. Skipped targets are marked as unsent.
- Reuse an existing SSH pane in the current window. The connection editor now gives clearer authentication guidance and validates input.

### AI and Agent

- Search and preview history by host. Edit and pin host notes, check their sources and review lessons before saving. Personal preferences across hosts are opt-in.
- Manage Agent Skills in AI settings, preview parameterized tasks and confirm the target before resuming interrupted work. Review failed commands and local run statistics.
- Agent input compacts at 75% of the configured context window, prioritizing task constraints and terminal evidence. Uncertain tool outcomes stop the remaining batch.
- Review and undo eligible local and SFTP text edits. The chat panel keeps up to eight snapshots in memory for existing files up to 256 KiB before and after editing. Terminal commands and new files cannot be undone.

### Settings

- Browse frequently used and modified settings. Press `⌘F` or `Ctrl+F` in Settings to search in English or Chinese. Compare values with defaults and reset individual preferences or confirm a category reset. Credentials, permission rules and memory are preserved.

## v0.5.0

### 新功能

- **工作区** — 在 macOS 按 `⌘⇧P`，在 Windows 按 `Ctrl+Shift+P`，按名称保存当前窗口。重新打开时追加标签，恢复分屏布局、焦点和本地目录。支持已保存的 SSH 连接和 JumpServer 资产。每个工作区最多 64 个窗格。
- **命令执行结果** — 打开终端下方的历史记录，按主机、成功或失败筛选，查看退出码和耗时。可复制上次输出、重新运行单行命令，或为失败命令生成 AI 草稿。发送前请检查草稿中的终端输出。
- **编辑器修改对比** — 点击「查看修改」，逐行对比当前文本与上次保存的快照。保存期间可以继续编辑，再次保存会排队写入最后一次提交的版本。

### 修复与改进

- 保存完成后，后续编辑仍会标记为未保存。写入失败或断线会停止排队保存。
- 关闭正在连接的窗格后，MeTerm 会回收迟到的会话。后台窗格断线时，标签仍显示焦点窗格的状态。JumpServer 重连保留资产信息。
- 修正「关于」页面的项目链接。

### 使用提示

- 工作区会新建会话，不恢复运行中的进程或终端输出。SSH 目录恢复默认关闭，开启后会在支持 Shell Hook 的 Bash 或 Zsh 中尝试执行 `cd`。
- 命令结果需要 Shell Hook。可在「设置 › 终端 › 命令辅助」开启长命令完成通知，阈值为 30 秒，还需允许终端通知。

---

## Changelog (English)

### What's new

- **Workspaces** — Press `⌘⇧P` on macOS or `Ctrl+Shift+P` on Windows to save the current window by name. Reopening adds tabs and restores splits, focus and local directories. A workspace can include saved SSH connections and JumpServer assets, with up to 64 panes.
- **Command results** — Filter history by host or outcome and check exit codes and elapsed time. Copy the last output, rerun a single-line command or draft an AI question about a failure. Review any terminal output in the draft before sending.
- **Editor changes** — Select **Changes** to compare the current text with the last saved snapshot line by line. Keep editing during a save and save again to queue the latest submitted version.

### Fixes and improvements

- Completing a save leaves subsequent edits marked as unsaved. Failed writes and disconnects stop queued saves.
- Closing a pane during connection now releases late sessions. Background disconnects preserve the focused pane's tab status. JumpServer reconnects retain asset details.
- Fixed the project links in the About window.

### Usage notes

- Workspaces start new sessions without restoring running processes or terminal output. Optional SSH directory restore runs `cd` in Bash or Zsh with a shell hook.
- Command results require a shell hook. Enable notifications for commands lasting at least 30 seconds in **Settings › Terminal › Command Assist** and allow terminal notifications.

---

## v0.4.2

### 新功能与优化

- **OpenSSH 配置导入** — 在「设置 › 连接 › 导入导出」选择 `~/.ssh/config`，预览并导入已设置 `User` 的命名主机。同名连接会跳过。支持常用主机参数和单个 `IdentityFile`，复杂配置暂不支持。
- **快速切换连接** — 按 macOS 的 ⌘⇧O 或 Windows 的 Ctrl+Shift+O，按名称或地址查找连接，按 Enter 连接。收藏和最近使用的连接优先显示，连接管理集中在首页。
- **后台终端释放 WebGL** — 切换标签时释放隐藏终端的 WebGL 上下文，切回时恢复。当前分屏的可见窗格可以继续使用 WebGL，终端输出和滚动历史会保留。
- **界面尺寸统一** — 统一按钮、输入框、对话框和菜单的尺寸与圆角，覆盖设置、文件管理、编辑器和 JumpServer 等界面。
- **恢复应用内更新** — 应用可以检查下载并安装带签名的更新，安装前会询问。检查失败时可以打开 Releases 页面手动下载。

### 升级说明

- 从 v0.4.1 升级时，请从 GitHub Releases 手动下载适用的安装包。v0.4.2 可以在应用内检查后续版本。

---

## Changelog (English)

### What's New

- **OpenSSH config import** — Open Settings › Connections › Import / Export, select `~/.ssh/config`, and preview named hosts with a `User`. Existing names are skipped. Common host options and one `IdentityFile` are supported.
- **Connection quick switcher** — Press Cmd+Shift+O on macOS or Ctrl+Shift+O on Windows to find a connection by name or address. Press Enter to connect. Favorites and recents appear first, and connection management lives on the home page.
- **WebGL resources for visible terminals** — Hidden tabs release their WebGL contexts and rebuild them when shown. Visible split panes can keep using WebGL. Terminal output and scrollback are preserved.
- **Consistent controls** — Buttons, inputs, dialogs, and menus share sizes and corner radii across settings, file management, the editor, and JumpServer.
- **In-app updates are back** — Check for signed updates and install them after confirmation. If the check fails, you can open GitHub Releases to download an installer.

### Upgrading

- To upgrade from v0.4.1, download the installer for your platform from GitHub Releases. Starting with v0.4.2, you can check for subsequent releases inside the app.

---

## v0.4.1

### 重要变化

- **macOS 正式版改为固定签名** — 之前只有临时（ad-hoc）签名，钥匙串按每个版本的程序指纹识别，每次升级后每个保存的连接都要再输一次登录密码。现在用固定证书签名（开启 hardened runtime，未公证），从这一版往后升级不再反复询问；从 v0.4.0 升到这一版时可能还会再问一次。

### 新功能 / 优化

- **AI 对话体验** — 回复流式输出时实时渲染 Markdown，并跟随滚动（往上翻时停止跟随，显示「回到最新」按钮）；底部 AI 输入框支持多行（Shift+Enter 换行）；Markdown 补齐有序 / 嵌套列表、引用、斜体、删除线和链接；回复改为文档式排版，正文用系统字体，行内代码点击即复制。
- **AI 消息操作与步骤折叠** — 用户消息可复制、编辑、重发，最终回复可重试；连续的工具步骤合并为「执行了 N 步」，完成后自动折叠；思考过程、用量行和系统提示有了不同的视觉层级。
- **巡检类请求更简洁** — 「查一下负载、内存、磁盘和日志」这类只查看的请求，不再先列计划，而是用 1–3 条命令汇总，发现异常只作为线索报告。
- **AI 对话历史** — 按日期分组（今天 / 昨天 / 7 天内 / 更早）；只打开对话不再把它顶到最前；搜索支持多个关键词、高亮命中并显示匹配片段，也能搜到 AI 执行过的命令；AI 运行中切换对话会先确认；历史面板样式与聊天区统一。
- **连接排序** — 排序菜单改为「按名称 / 按添加时间」加「升序 / 降序」两项组合；去掉了按 IP 排序和默认顺序。
- **状态栏** — 改为终端上方固定 24px 的一行，不再遮住终端左上角，也不会因为 AI 或传输开始结束而改变终端尺寸；首页不显示状态栏，打开终端后一直显示连接状态和延迟。
- **发布构建提速** — macOS 打包快约 3 分钟，Windows 打包快约 4.5 分钟。

### 验证

- 合并前均通过 CI：前端构建与测试、Rust fmt / clippy / 测试（macOS 与 Windows）。
- 固定签名此前只在 Apple Silicon 上验证过，Intel（x64）版的签名以这次构建为首次验证；正式安装包与 Windows 真机尚未完整手动验证。

---

## Changelog (English)

### Breaking Changes

- **Stable signing for macOS releases** — Releases were only ad-hoc signed, so the Keychain identified each version by its own fingerprint and every upgrade asked for your login password again for each saved connection. Releases are now signed with a stable certificate (hardened runtime, not notarized), so later upgrades stop re-prompting; moving from v0.4.0 to this release may still ask once.

### What's New / Improvements

- **AI chat** — Replies render as Markdown while they stream, and the list follows new output (scrolling up stops it and shows a jump-to-latest button); the bottom AI bar takes multiple lines (Shift+Enter); Markdown gains ordered and nested lists, quotes, italics, strikethrough and links; replies read as a document in the system font, and inline code copies on click.
- **Message actions and folded steps** — Copy, edit or resend your messages, retry a final reply; consecutive tool steps collapse into one "Ran N steps" line when the run finishes; thinking, usage lines and system notices are visually distinct.
- **Quicker health checks** — Look-only requests like "check load, memory, disk and logs" skip the plan, batch reads into 1–3 commands and report anything odd as a lead.
- **AI chat history** — Grouped by date (today / yesterday / 7 days / earlier); opening a conversation no longer moves it to the top; search matches every word, highlights hits with a snippet and covers the commands the agent ran; switching conversations while the agent runs asks first; the history panel matches the chat styling.
- **Connection sorting** — The sort menu is now "name / date added" plus "ascending / descending"; IP and default order are gone.
- **Status bar** — A fixed 24 px row above the terminal instead of a floating layer, so it no longer covers the terminal's corner or resizes terminals when AI turns or transfers start and end; hidden on the home page, always shown once a terminal is open.
- **Faster release builds** — macOS packaging is about 3 minutes faster, Windows about 4.5 minutes.

### Validation

- Every merge passed CI: frontend build and tests, Rust fmt / clippy / tests on macOS and Windows.
- Stable signing had only been tried on Apple Silicon; this build is the first to sign the Intel (x64) app. The packaged release and Windows hardware have not been fully verified by hand.

---

## v0.4.0

### 重要变化

- **移除 Neo-Brutalism 主题和画中画** — Neo-Brutalism 外观（两个变体）、自定义调色板和画中画（⌘⇧P、工具栏按钮、菜单项、相关设置）都已删除。之前用 Neo-Brutalism 的会自动切换到浅色外观。
- **移除应用内更新** — 更新窗口、更新提示和角标已删除；「检查更新」改为直接打开 GitHub Releases 页面。
- **移除 Claude Code 会话镜像** — 本地 zsh / bash 不再包装你的 `claude` 命令。
- **fish 不再安装 Shell Hook** — fish 会话按无 hook 模式运行；fish、tcsh 远端登录时也不再打印语法错误。
- **安装包更小** — 内置字体从 16 个 Nerd Font 变体（约 22MB）精简为常规字体加一个 Symbols Nerd Font 图标回退，开启 Nerd Font 图标后对任何字体（包括系统字体）都生效；SSH 文件传输不再依赖 libssh2 / 内置 OpenSSL。还删除了没有入口的远程接口、设备权限框架、会话录制等残留代码。

### 新功能 / 优化

- **终端查找** — macOS 用 ⌘F，Windows 用 Ctrl+Shift+F（Ctrl+F 留给 shell）；查找栏在窗格右上角，支持区分大小写、正则、上一个 / 下一个和匹配计数，右键菜单也有入口。
- **终端行为设置** — 设置 › 终端 › 行为：回滚行数（1k–100k，原来固定 5000）、光标样式和闪烁、选中即复制、右键改为复制 / 粘贴（按住 Shift 仍出菜单），以及 macOS 上把 Option 当作 Meta 键。
- **命令片段** — 在 设置 › 终端 › 命令片段 中管理常用命令；⌘/Ctrl+Shift+S 或右键菜单打开面板，可筛选，Enter 发送、⌥/Alt+Enter 只插入不执行；多行命令不会被拆开执行。
- **分屏同步输入** — ⌘/Ctrl+Shift+I 或右键菜单按标签开关；开启后同一标签的所有窗格同时收到输入和粘贴，窗格有琥珀色边框提示；AI 发出的命令不会广播。
- **AI 提示词精简** — 规则去重并重新分组；被拒绝的操作不会绕开去做；「看看」「查一下」这类请求只查看、给建议，不改动；完成前只验证一次就汇报；不再长时间 sleep 等待；crontab 只追加不覆盖；回复更短；中断服务前先说明会影响什么。
- **AI 写 /etc 改为每次询问** — write_file / edit_file 写 /etc 下的文件从「直接拒绝」改为「每次确认」，可以在确认卡片里逐行审阅，不必绕到 `sudo tee`；.ssh 和 .env 仍然拒绝。
- **SSH 文件传输更快更稳** — 上传下载直接复用会话已有的 SFTP 连接，不再每次单独建连和认证；上传按 4 MiB 分块流水线写入；会话刚连上 SFTP 还在初始化时，传输最多等待 15 秒。
- **状态栏改为浮动** — 显示或隐藏状态栏不再改变终端尺寸；SSH 延迟改为真实的 keepalive 往返时间，只统计当前标签，本地会话不显示延迟；标签不再被误标为断开。

### 问题修复

- **AI 功能检查修复** — 读文件和读输出单次最多 16K 字符；输出 ID 重启后不会指向别的输出；写文件改为临时文件加原子替换，保留权限；已完成的计划不再发给模型；恢复的对话不丢回复；sudo 文件工具在全屏程序或等待输入时拒绝执行；自动压缩消耗的 token 也计入用量。
- **Shell Hook 修复** — bash 上报的命令不再是上一条；退出码正确（含 Windows PowerShell）；zsh 加载 ZDOTDIR（如 ~/.config/zsh）里的配置；超过 4KB 的粘贴脚本不再让 AI 一直等待；提示符位置在提示符打印完后才确定（双行提示符取最后一行）；exec zsh、tmux 等导致 hook 丢失时 10 秒后自动退回无 hook 模式；macOS 本地 bash 按登录 shell 顺序读取 ~/.bash_profile。
- **状态栏修复** — 暂停的传输不再让状态栏一直显示；批量完成显示「完成」而不是「0 个文件 100%」；文案补齐中英文；过长的连接错误以省略号结尾。

### 验证

- 合并前均通过 CI：前端构建与测试、Rust fmt / clippy / 测试（macOS 与 Windows）。
- 正式安装包、真实 SSH 连接以及 Windows 真机尚未完整手动验证；部分 Shell Hook 改动只在 Linux 上的 bash / zsh / pwsh 验证过；终端查找、命令片段、同步输入等新功能尚未在真机上验证。

---

## Changelog (English)

### Breaking Changes

- **Neo-Brutalism theme and picture-in-picture removed** — The Neo-Brutalism appearance (both variants), its palette editor and picture-in-picture (Cmd+Shift+P, toolbar button, menu items, settings) are gone. Neo-Brutalism users are moved to the light appearance.
- **In-app updater removed** — The updater window, update toast and badge are gone; "Check for updates" opens GitHub Releases.
- **Claude Code session mirror removed** — Local zsh / bash no longer wrap your `claude` command.
- **No shell hook for fish** — fish sessions run in no-hook mode; fish and tcsh remote logins no longer print syntax errors.
- **Smaller app** — The 16 bundled Nerd Font variants (~22 MB) become plain fonts plus one Symbols Nerd Font fallback, so Nerd icons work with any font, including system fonts; SSH file transfers no longer pull in libssh2 / vendored OpenSSL. Unused remote APIs, the device-auth framework, session recording and other leftovers are removed.

### What's New / Improvements

- **Find in terminal** — Cmd+F on macOS, Ctrl+Shift+F on Windows (Ctrl+F stays with the shell); a find bar at the pane's top right with case, regex, next / previous and a match count, also in the right-click menu.
- **Terminal behavior settings** — Settings › Terminal › Behavior: scrollback (1k–100k, was fixed at 5000), cursor style and blink, copy on select, right click to copy / paste (Shift+right click still opens the menu), and on macOS Option as Meta.
- **Command snippets** — Manage saved commands in Settings › Terminal › Snippets; Cmd/Ctrl+Shift+S or the right-click menu opens a filterable palette, Enter sends, Alt/Option+Enter inserts without running; multi-line commands are not split.
- **Synced input across panes** — Cmd/Ctrl+Shift+I or the right-click menu toggles it per tab; typing and pastes go to every pane in the tab, marked with an amber border; commands from the AI agent are not broadcast.
- **Leaner AI prompt** — Rules deduplicated and regrouped; refused actions are not routed around; look-only requests ("take a look", "check") report and suggest without changing anything; the agent verifies once before reporting done; no long sleeps; crontab is appended, never replaced; shorter replies; a one-line notice before interrupting a service.
- **AI writes under /etc now ask** — write_file / edit_file under /etc change from deny to always-ask, so you review the change line by line instead of the agent falling back to `sudo tee`; .ssh and .env stay denied.
- **Faster, steadier SSH transfers** — Uploads and downloads reuse the session's SFTP connection instead of opening and authenticating a new one each time; uploads are pipelined in 4 MiB chunks; a transfer started while SFTP is still being set up waits up to 15 s.
- **Floating status bar** — Showing or hiding it no longer resizes terminals; SSH latency is a real keepalive round trip for the current tab only, local sessions show none, and tabs are no longer marked disconnected.

### Bug Fixes

- **AI feature review fixes** — File and output reads are capped at 16K characters; output ids stay valid across restarts; file writes use a temp file and atomic rename, keeping permissions; finished plans are no longer sent to the model; restored conversations keep their replies; sudo file tools refuse while a full-screen program or a question owns the pane; automatic compaction counts toward token usage.
- **Shell hook fixes** — bash reports the right command and exit code (Windows PowerShell too); zsh loads configs from ZDOTDIR (e.g. ~/.config/zsh); pasted scripts over 4 KB no longer leave the agent waiting; the prompt position is taken after the prompt is printed (last line of two-line prompts); a lost hook (exec zsh, tmux) falls back to no-hook mode after 10 s; local macOS bash reads ~/.bash_profile like a login shell.
- **Status bar fixes** — Paused transfers no longer hold the bar open; a finished batch shows "Done" instead of "0 files 100%"; strings are translated; long connection errors end in an ellipsis.

### Validation

- Every merge passed CI: frontend build and tests, Rust fmt / clippy / tests on macOS and Windows.
- The packaged release build, live SSH connections and Windows hardware have not been fully verified by hand; some shell hook changes were verified only with bash / zsh / pwsh on Linux; find, snippets and synced input have not been tried on real hardware.

---

## v0.3.3

### 新功能

- **AI 可以直接改文件** — 新增 edit_file（精确替换指定文本）；SSH 上读写和编辑文件改走 SFTP，不再往你的终端里打 head / printf；加 sudo 后也能编辑 root 拥有的配置文件，改动同样经过确认卡片。需要 sudo 密码时会提示先运行 `sudo -v`，不会卡住。
- **主机备忘** — AI 可以为每台主机记下稳定的事实（经确认后保存，不存密钥），之后在这台主机上的对话会自动带上。AI 侧栏工具栏新增备忘按钮，可直接查看和编辑；设置 › AI › 主机备忘列出全部备忘。
- **完整输出可取回** — 长命令输出给模型时按整行截断并多保留结尾（错误通常在最后），完整内容保留下来，AI 可以用 read_output 按行号或关键字读回。
- **显示真实 token 用量** — 每次回答结束后显示服务商报告的输入、缓存命中和输出 token 数。
- **AI 更懂当前环境** — 上下文里带上远端 / 本地系统、所用 shell 和今天的日期；装了 Shell Hook 时还带上你上一条命令、退出码和输出。
- **更稳的执行流程** — 默认步数上限 15 → 30，达到上限时让模型总结做了什么、到哪一步、下一步是什么；结束前若计划没走完或最后的改动没验证，会先自检一次；失败时先查原因再重试，约 3 次不同尝试后停止。
- **服务器信息改为分组卡片** — 主机、系统、资源（CPU、内存、交换、各磁盘）、网络和进程分别成卡片；交换分区总会显示，未启用时注明。

### 问题修复 / 优化

- **AI 不再一直转圈** — 回答结束后任务计划不再停在「进行中」；网关在结束标记后不断开连接时，回答也会及时结束，不用等 180 秒超时；回答过程中发送的新消息也能正常显示回复。
- **token 消耗更低** — OpenAI 兼容服务（DeepSeek、Qwen、GLM 等）和 Gemini 也把每轮变化的终端上下文放到最后，提示词缓存能持续命中；旧工具输出分批压缩，不再每轮打断缓存。
- **AI 对话历史修复** — AI 栏发送的对话也绑定主机；同一对话不会在两个标签同时打开而互相覆盖；清空非空对话前先确认；每个工具步骤后即保存，写入排队并先写临时文件。
- **AI 对话历史管理** — 历史列表只读取摘要，打开更快；默认保留 200 条（可选 50 / 100 / 500 / 全部），从最旧的开始清理，打开中的对话不删；保存的副本不记录输入内容、不存工具图片、过长输出只留头尾。设置 › AI 新增「对话历史」组。
- **命令历史不再记录密码** — 没有 Shell Hook 时，密码 / 口令 / 验证码提示、vim / less 等全屏程序中、以及以空格开头的行都不记录，也不进入补全；修复重启后命令补全没有历史。
- **传输历史不再互相覆盖** — 多个会话或窗口共享一份记录并合并保存；其他窗口正在进行的传输不再被误标为「中断」。
- **AI 面板汉化** — 附件、图片、传输进度、确认卡片等文案补齐中英文；侧栏附件按钮也能选普通文件了。

### 验证

- 合并前均通过 CI：前端构建与测试、Rust fmt / clippy / 测试（macOS 与 Windows）。
- 正式安装包、真实 SSH 连接以及 Windows 真机尚未完整手动验证。

---

## Changelog (English)

### What's New

- **AI can edit files directly** — New edit_file (exact text replacement). On SSH, reading, writing and editing files go over SFTP instead of typing head / printf into your terminal, and with sudo the agent can edit root-owned configs through the same approval card. A sudo password prompt is reported with a hint to run `sudo -v` first instead of hanging.
- **Host notes** — The agent can save stable facts per host (after approval, never secrets), and later conversations on that host include them. The AI side panel toolbar gets a notes button to view and edit them; Settings › AI › Host Notes lists all notes.
- **Full output on demand** — Long command output is cut on whole lines with more of the tail kept (errors come last); the full text is kept and the agent can read it back by line range or regex with read_output.
- **Real token usage** — Input, cache-hit and output tokens reported by the provider are shown under each run's final reply.
- **More environment awareness** — Context now includes the remote / local OS, the shell and today's date; with the shell hook it also includes your last command, its exit code and output.
- **Steadier runs** — Default step limit 15 → 30, and at the limit the model summarizes what it did, where things stand and the next step. Before finishing with plan steps open or the last change unverified, it self-checks once. Failures are diagnosed before retrying, giving up after about 3 different attempts.
- **Server Info in grouped cards** — Host, system, resources (CPU, memory, swap, each disk), network and processes each get a card; swap is always listed, marked when disabled.

### Bug Fixes

- **No more endless spinning** — The task plan no longer stays "in progress" after the final reply; a gateway that keeps the connection open after the end marker no longer leaves the reply waiting for the 180 s timeout; a message sent while a reply is streaming now gets its answer shown.
- **Lower token use** — OpenAI-compatible services (DeepSeek, Qwen, GLM, …) and Gemini now put the per-turn terminal context last so prompt caches keep hitting; old tool outputs are compacted in batches instead of breaking the cache every turn.
- **Conversation history fixes** — Conversations sent from the AI bar are bound to their host; one conversation can't be open in two tabs and overwrite itself; clearing a non-empty conversation asks first; saves happen after every tool step through a write queue with write-then-rename.
- **Conversation history management** — The list reads small summaries, so it opens faster; 200 conversations are kept by default (50 / 100 / 500 / all), oldest pruned first, never one that is open; saved copies drop typed input, tool images and clip long output. Settings › AI gains a Conversation History group.
- **No passwords in command history** — Without the shell hook, password / passphrase / code prompts, full-screen programs like vim or less, and lines starting with a space are not recorded or offered for completion; completion history now survives restarts.
- **Transfer history no longer overwrites itself** — Sessions and windows share one merged record, and another window's running transfers are no longer marked interrupted.
- **AI panel localization** — Attachments, images, transfer progress, approval cards and more are translated; the side panel attach button accepts any file.

### Validation

- Every merge passed CI: frontend build and tests, Rust fmt / clippy / tests on macOS and Windows.
- The packaged release build, live SSH connections and Windows hardware have not been fully verified by hand.

---

## v0.3.2

### 设置整理

- **AI 设置页重新整理** — 按「模型服务 / 回复 / Agent / 网页搜索」分组，并支持搜索；服务商默认折叠显示，标出密钥和模型是否已配置，点「编辑」才展开表单；温度、历史条数、终端行数收进「回复」里折叠的「高级」行。每一项都附一行说明，写明作用和哪些模型支持。
- **只保留一个权限模式** — 原来的信任等级图标和权限模式下拉框控制的是同一件事，而且一旦选了权限模式，信任等级（以及 AI 栏的盾牌按钮）就会悄悄失效。现在设置页、AI 栏盾牌和 Agent 统一使用权限模式；之前没选过的用户沿用原信任等级对应的行为。
- **命令辅助移到终端页** — tldr 帮助、命令补全和 Shell Hook 注入移到「终端 › 命令辅助」，并去掉过时的 Windows 提示。
- **终端配色按深色 / 浅色分别选择** — 深色和浅色外观各记一套终端配色，列表只显示匹配的主题，切换外观不再覆盖你的选择；Neo-Brutalism 主题显示说明。已有设置会从当前主题自动带入。
- **窗口透明度与背景图强度分开调** — 两个独立滑块，背景图强度从原来的透明度值带入。
- **其他调整** — 全新安装默认跟随系统语言（原为英文）；会话概览默认开启；语言单独成组，界面字体并入主题，抽屉高度移到文件管理器（侧栏模式下隐藏），启动会话移到「启动与窗口」；文件管理器页新增双击打开方式设置；名称不够直白的设置项都改了名并加一行提示，依赖其他开关的项改为隐藏而不是置灰。

### 验证

- 合并前均通过 CI：前端构建与测试、Rust fmt / clippy / 测试（macOS 与 Windows）。
- 正式安装包、真实 SSH 连接以及 Windows 真机尚未完整手动验证。

---

## Changelog (English)

### Settings Cleanup

- **Reorganized AI settings** — Grouped into Model services / Replies / Agent / Web search, and searchable. Providers are listed collapsed with key and model status; Edit opens the form. Temperature, history limit and terminal lines sit under a folded "Advanced" row in Replies. Every row has a line on what it does and which models honor it.
- **One permission mode** — The trust-level icons and the permission-mode select controlled the same thing, and picking a mode silently disabled the trust level (and the AI bar shield). Settings, the AI bar shield and the agent now all use the permission mode; users who never picked one keep their old trust level's behavior.
- **Command assist moves to Terminal** — tldr help, command completion and shell-hook injection now live under Terminal › Command Assist, without the outdated Windows warning.
- **Terminal colours per appearance** — Dark and light appearances each remember their own terminal theme, each list only offers matching themes, and switching appearance no longer overwrites your pick. Neo-Brutalism shows a note instead. Existing settings carry over from the current theme.
- **Separate window opacity and background image strength** — Two sliders; image strength is seeded from the old opacity value.
- **Other changes** — Fresh installs start in the system language instead of English; session overview is on by default; language gets its own group, UI font joins Theme, drawer height moves to File Manager (hidden in sidebar mode), startup session moves to Startup & Window; the File Manager page exposes the double-click open preference; unclear rows are renamed with a one-line hint, and dependent rows hide instead of greying out.

### Validation

- Every merge passed CI: frontend build and tests, Rust fmt / clippy / tests on macOS and Windows.
- The packaged release build, live SSH connections and Windows hardware have not been fully verified by hand.

---

## v0.3.1

### 新功能 / 界面调整

- **左侧停靠面板** — 连接列表、服务器信息、文件侧栏统一为同一种停靠卡片（标题 + 关闭按钮、可拖动宽度并记住）。连接列表不再浮在终端上方，而是停靠在左侧、把终端推开；连上、新建或切换标签时自动收起；只有焦点在列表里时 Esc 才会关闭它，终端里按 Esc 不受影响。底部文件抽屉改为同样的圆角卡片。
- **服务器信息改为仪表盘** — 顶部一行显示 user@host、系统和运行时长；CPU / 内存 / 负载 / 网络四个方块显示大数字和细进度条（网络方块可选网卡并带走势图）；每块磁盘一行，交换分区放最后；下面是进程列表。占用超过 70% 变黄、超过 90% 变红，浅色主题下同样清晰。
- **首页连接管理交互调整** — 单击只高亮一行，右侧内容不变；右键菜单「编辑」直接打开 SSH 编辑表单；原来平铺的「→ 分组」改为一个「分组」子菜单；多选后的移动 / 删除改为通过右键菜单完成。连接列表的分组标题不再显示数量。
- **控件样式统一** — 各处按钮、输入框、对话框和右键菜单统一为同一套尺寸与圆角（Neo-Brutalism 主题保持原样）。

### 问题修复 / 优化

- **Claude 5.x 工具调用中保留思考过程** — 每轮回复的 thinking 块原样回传，多轮工具调用时模型不会丢失之前的推理；服务端拒绝时自动降级重试。
- **默认模型更新** — Anthropic 默认 claude-sonnet-5-5，OpenAI 默认 gpt-6-sol。
- **修复部分颜色不显示** — 补齐未定义的样式变量，传输记录背景、完成状态绿色、JumpServer 状态颜色、标签提示文字等恢复正常。
- **设置页小修** — SearXNG 测试失败时显示正确样式；「Auth」标签已翻译。

### 验证

- 合并前均通过 CI：前端构建与测试、Rust fmt / clippy / 测试（macOS 与 Windows）。
- 正式安装包、真实 SSH 连接以及 Windows 真机尚未完整手动验证。

---

## Changelog (English)

### What's New / UI Changes

- **Left dock panels** — Connections, Server Info and the file sidebar share one docked card (title, close button, resizable width that is remembered). The connections list now docks on the left and pushes the terminal aside instead of floating over it; it closes on connect, new tab or tab switch, and Esc closes it only while focus is in the list, so Esc in the terminal stays with the terminal. The bottom file drawer becomes the same rounded card.
- **Server Info dashboard** — A top line with user@host, OS and uptime; CPU / memory / load / network tiles with a big number and a thin bar (NIC picker and sparkline in the network tile); one row per disk with swap last; then the process list. Bars turn amber above 70% and red above 90%, and read well on light themes.
- **Home connection manager tweaks** — A single click only highlights a row and leaves the right pane as is; Edit in the row menu opens the SSH form directly; the flat "→ group" entries become one Group submenu; batch move/delete happens from the row menu. Group headers no longer show item counts.
- **Unified controls** — Buttons, inputs, dialogs and context menus share one set of sizes and radii (Neo-Brutalism unchanged).

### Bug Fixes

- **Claude 5.x keeps its reasoning across tool calls** — Thinking blocks are sent back unchanged each turn; if the server rejects them, the request falls back and retries automatically.
- **Updated default models** — Anthropic claude-sonnet-5-5, OpenAI gpt-6-sol.
- **Missing colours restored** — Undefined style variables now resolve, fixing transfer-history backgrounds, completed-status green, JumpServer status colours and tab tooltip text.
- **Settings fixes** — The SearXNG test failure uses the right style; the "Auth" label is translated.

### Validation

- Every merge passed CI: frontend build and tests, Rust fmt / clippy / tests on macOS and Windows.
- The packaged release build, live SSH connections and Windows hardware have not been fully verified by hand.

---

## v0.3.0

### 重要变化

- **移除分享功能** — 局域网访问、手机配对、远程共享会话、中继/推送、内嵌网页客户端全部移除；内置服务器只监听本机 127.0.0.1，启动时不再读取 TLS 私钥（少一次钥匙串访问）。设置里的「分享」页、工具栏分享按钮、托盘「局域网连接」/「新建私有终端」、标签页「锁定会话」随之移除。
- **不再提供 Linux 版本** — 之后只发布 macOS 与 Windows 版本。

### 新功能

- **首页连接管理改为列表 + 详情** — 左侧是分组列表，右侧是连接详情（只读信息 + 连接 / 编辑 / ⋯）。单击选中，双击、回车或「连接」按钮才连接；支持 ⌘/Ctrl、Shift 多选后批量移动或删除、拖到分组；分组右键可排序，分组颜色显示为标题前的圆点。
- **连接入口改为左侧抽屉** — 工具栏「连接」按钮和 ⌘⇧O / Ctrl+Shift+O 从左侧滑出抽屉，搜索后回车即连接，连上后自动收起；连接管理统一在首页，不再弹出独立的连接窗口。
- **设置窗口重新设计** — 左侧按「外观 / 终端 / 文件管理器 / 标签与窗口 / 连接 / AI / 关于」分类，每类分组显示；侧栏搜索可跨分类查找设置项；开关统一为滑动开关；窗口可调整大小（默认 720×520）。
- **AI 确认卡片更完整** — write_file 确认时显示要写入的内容，其他工具显示完整参数；命令编辑框支持多行（Shift+Enter 换行）。

### 问题修复 / 优化

- **终端更稳更快** — 输入不再被大量输出阻塞；SSH 读写分离并加入 keepalive 与 TCP_NODELAY；本地连接被回收后自动重连；拖动窗口大小时总是应用最新尺寸；文件搜索等耗时操作移出主线程。
- **远端为 sh/dash/ash 时输入不再不可见** — SSH shell 集成脚本此前在这类远端解析失败，回显一直处于关闭状态。
- **最近连接卡片点击不再报「连接不存在」** — 已保存连接被重建后，按主机/端口/用户名找回对应连接。
- **设置调整更顺滑** — 拖动透明度等滑块时其他窗口不再整页重绘；用快捷键改字号等外部修改会同步到已打开的设置窗口。
- **AI 安全性** — AI 通过按键在终端提交命令时，同样按危险命令规则审核；终端输出不再能伪造「命令已完成」信号；补充更多危险命令规则（如 curl | sh、find -delete、git push -f、Remove-Item -Recurse）；Agent 不能写入 MeTerm 自己的配置与数据目录；全自动模式写凭据类文件需要确认；web_search 在计划与半自动模式下需要确认。
- **AI 可靠性** — 中文等多字节字符不再在流式输出里变成乱码；点「停止」会真正中断请求和正在执行的命令；流内错误与输出截断会提示，不再当作成功；长回复不再被 300 秒总超时切断；修复回答里「运行」按钮点一次可能执行两次。
- **AI 服务商兼容** — 默认模型更新（Gemini、Groq 旧模型已下线）；OpenAI 新模型与 Groq 使用 max_completion_tokens；不带密钥时允许用 HTTP 访问局域网内的服务（如另一台机器上的 Ollama）；Anthropic 提示词缓存命中率提高。
- **Windows 修复** — 本地会话下载支持 `C:\...` 盘符路径；Git 面板路径检查拒绝根路径和盘符前缀，防止越出仓库目录。
- **依赖安全更新** — 前端依赖漏洞清零（vite、postcss 等）。

### 验证

- 每次合并都通过 CI：前端构建与测试、Rust fmt / clippy / 测试（macOS 与 Windows）。
- 正式安装包、真实 SSH/SFTP 连接以及 Windows 真机尚未完整手动验证。

---

## Changelog (English)

### Breaking Changes

- **Sharing removed** — LAN access, phone pairing, remote shared sessions, relay/push and the embedded web client are gone. The built-in server listens on 127.0.0.1 only, and startup no longer reads the TLS private key (one fewer keychain access). The Sharing settings page, toolbar share button, tray "LAN connection" / "New private terminal" items and the tab "Lock session" menu are removed.
- **Linux builds discontinued** — Releases now ship for macOS and Windows only.

### What's New

- **Home page connection manager: list + detail** — Grouped list on the left, connection detail on the right (read-only facts plus Connect / Edit / ⋯). A click selects; double-click, Enter or Connect connects. Cmd/Ctrl and Shift multi-select for batch move or delete, drag onto a group, sort from a group's right-click menu, and group colours shown as a dot before the group name.
- **Connection picker drawer** — The toolbar Connect button and Cmd/Ctrl+Shift+O slide in a drawer from the left: search, press Enter to connect, and it closes once connected. Management lives on the home page; the separate connections window is gone.
- **Redesigned settings window** — Sidebar categories (Appearance / Terminal / File Manager / Tabs & Windows / Connections / AI / About) with grouped cards, a sidebar search across categories, slide toggles throughout, and a resizable window (720×520 by default).
- **Fuller AI approval card** — write_file approvals show the content to be written, other tools show full arguments, and the command editor is multi-line (Shift+Enter for a new line).

### Bug Fixes

- **Steadier, faster terminal** — Heavy output no longer blocks input; SSH reads and writes run separately with keepalive and TCP_NODELAY; local connections reconnect after being reclaimed; resize always applies the latest size; file search and other slow work moved off the main thread.
- **Typing stays visible on sh/dash/ash remotes** — The SSH shell-integration hook failed to parse there and left echo off.
- **Recent-connection cards no longer fail with "connection not found"** — A recreated saved connection is matched by host, port and user.
- **Smoother settings changes** — Dragging opacity sliders no longer fully repaints other windows, and outside changes (e.g. font size shortcuts) update an open settings window.
- **AI safety** — Commands the AI submits by typing into the terminal go through the same danger rules; terminal output can no longer fake a "command finished" signal; more danger patterns (curl | sh, find -delete, git push -f, Remove-Item -Recurse, …); the agent cannot write into MeTerm's own config and data folders; writing credential files in full-auto asks first; web_search asks in plan and semi-auto modes.
- **AI reliability** — Multi-byte text no longer garbles in streams; Stop really cancels the request and a running command; in-stream errors and truncation are reported instead of treated as success; long replies are no longer cut off by a 300 s total timeout; the answer's Run button no longer runs twice.
- **AI provider compatibility** — Updated default models (retired Gemini and Groq models replaced); new OpenAI models and Groq get max_completion_tokens; keyless requests may use HTTP to LAN hosts (e.g. Ollama on another machine); better Anthropic prompt-cache hits.
- **Windows fixes** — Local-session downloads accept `C:\...` paths; the Git panel path check rejects root and drive prefixes so it cannot escape the repository.
- **Dependency security updates** — Frontend audit findings cleared (vite, postcss, …).

### Validation

- Every merge passed CI: frontend build and tests, Rust fmt / clippy / tests on macOS and Windows.
- The packaged release build, live SSH/SFTP connections and Windows hardware have not been fully verified by hand.

---


## v0.2.20

### 问题修复 / 优化

- **服务器信息按连接标签记住开关状态** — 新连接默认关闭服务器信息；切回原连接时恢复其原有状态。SSH 与 JumpServer 连接等待期间会及时隐藏上一标签的面板。

### 验证

- 桌面前端 618 项测试通过；桌面前端与嵌入式网页前端构建、Rust `cargo check` 通过。原生 macOS 连接窗口交互、真实 SSH 与 JumpServer 连接尚未手动验证。

---

## Changelog (English)

### Bug Fixes

- **Server Info state follows each connection tab** — New connections start with the panel closed; returning to an existing tab restores its state. The previous tab's panel is hidden while SSH or JumpServer connects.

### Validation

- All 618 desktop frontend tests passed; the desktop frontend and embedded web frontend built, and Rust `cargo check` passed. Native macOS connections-window interaction and live SSH and JumpServer connections have not been manually verified.

---

## v0.2.19

### 问题修复 / 优化

- **复制不再覆盖源文件** — 本地复制拒绝相同路径、符号链接和硬链接别名；SFTP 复制使用排他临时文件与安全替换，失败时保留原目标，并兼容合法的长文件名。
- **SFTP 新建文件保持已有内容** — 新建时使用排他创建；同名文件已存在则报错，不再截断它。
- **下载失败时保留目标** — 下载先写同目录独占临时文件，完成后才替换；失败或取消只清理本次临时文件。续传保留已下载前缀并去除旧尾部，完成事件在文件提交后发送。
- **远程编辑保存可以回滚** — 保存先写唯一临时文件，再安全替换原文件；替换失败时恢复备份，恢复也失败则返回备份路径。保留原文件权限，不要求普通 SSH 用户更改所有权。
- **已保存 SSH 连接恢复完整凭据** — 沿用已保存私钥路径时，通过绑定凭据的 Broker 读取密钥口令和代理密码；本次连接的 Shell Hook 开关优先于旧保存值。
- **终端输入保持发送顺序** — WebSocket 输入在会话级队列中依次写入 PTY，本地 IPC 输入调用也按发送顺序排队。
- **共享会话重连不误断新连接** — WebSocket 重连登记与代次绑定为原子操作；IPC 重连复用桌面主控 ID，并将请求和断开操作绑定到各自代次，拒绝用 IPC 替换 WebSocket 客户端。
- **移除标签页后关闭迟到连接** — 终端标签在 IPC 连接等待期间被销毁时，迟到的连接会立即关闭，不再复活已移除的终端。
- **Agent 工具结果完整配对** — 批量工具调用达到错误阈值或串行执行被中止时，仍为每个调用补齐结果，避免后续对话请求缺少 tool result。
- **Agent 本地读取审批与 SSH 工具修正** — 普通权限模式下，工作区外、敏感路径及符号链接目标须经确认；批准绑定到执行时再次校验的规范路径，无效路径在预检时拒绝。修复 SSH grep 排除参数引号，限制 read_file 的 maxLines 为正整数，并保留 SSH 写入文本原有的末尾换行状态。
- **恢复 Agent 权限规则操作** — 半自动模式重新按命令危险性决定是否确认；新规则先编辑再保存，仅清理旧按钮生成的默认规则和无条件询问规则。按既定行为恢复硬链接读取与审计日志实现，保留设置入口。
- **窗口与服务器信息修正** — 最后主窗口关闭前确认未保存的远程编辑内容，等待编辑器关闭后再断开会话；修复 Shift 多选，并过滤网卡采集结果中的表头。

### 验证

- 前端单测 616 项、Rust 测试 743 项通过（另有 1 项需要已登录 Claude 的集成冒烟测试按既有设置跳过）；前端构建通过，桌面与前端生产依赖审计均为 0 项漏洞。
- 本地 macOS ARM64 App 与 DMG 已构建；App 为 ad-hoc 签名（无 Developer ID / 无公证），签名校验通过。真实 SSH/SFTP 服务、共享会话及原生 macOS 交互仍需现场验证。

---

## Changelog (English)

### Bug Fixes

- **Copy cannot overwrite its source** — Local copy rejects the same path and symbolic- or hard-link aliases. SFTP copy uses an exclusive temporary file and safe replacement, preserves the original destination on failure, and supports valid long filenames.
- **SFTP file creation preserves existing names** — Exclusive creation now rejects an existing filename without truncating its contents.
- **Failed downloads preserve the destination** — Downloads stage data in an exclusive same-directory temporary file and replace only on success. Failure or cancellation removes only the new temporary file; resume keeps the downloaded prefix, trims the old tail, and emits completion after commit.
- **Remote-editor saves can roll back** — Saves stage a unique temporary file before replacing the original. A failed replacement restores the backup; if restoration fails too, the backup path is returned. File permissions are preserved without requiring ownership changes.
- **Saved SSH connections recover credentials** — Reusing a saved key path loads the passphrase and proxy password through the credential-bound broker. The current Shell Hook selection takes precedence over the saved value.
- **Terminal input retains send order** — WebSocket input writes to the PTY through a session FIFO, and local IPC input calls queue in send order.
- **Shared-session reconnects protect new connections** — WebSocket registration binds the reconnect generation atomically. IPC reconnects retain the desktop owner ID and bind requests and disconnects to their generation; IPC cannot replace a WebSocket client.
- **Late IPC connections close after tab removal** — If a terminal tab is destroyed during connection, the completed connection is closed rather than reviving the removed terminal.
- **Agent tool results stay paired** — Error-threshold stops and serial cancellation still produce a result for every tool call, keeping subsequent conversations valid.
- **Agent read approvals and SSH tools are corrected** — Ordinary permission modes require confirmation for out-of-workspace or sensitive local targets, including symbolic-link targets. Approval binds to a canonical path rechecked at execution; invalid paths fail preflight. SSH grep exclusion quoting is fixed, read_file maxLines must be a positive integer, and SSH writes preserve the original trailing-newline state.
- **Agent permission-rule behavior is restored** — Semi-auto mode again prompts based on command risk. New rules are edited before saving; cleanup targets only legacy generated defaults and unconditional-ask rules. The established hard-link read and audit-log behavior is restored while retaining settings access.
- **Window and server information are corrected** — Closing the last main window confirms unsaved remote-editor content and waits for the editor before disconnecting sessions. Shift selection works, and network-interface collection excludes header rows.

### Validation

- All 616 frontend tests and 743 Rust tests passed; one integration smoke test requiring a logged-in Claude remains ignored by default. The frontend build passed, and production-dependency audits for desktop and frontend reported zero vulnerabilities.
- The local macOS ARM64 app and DMG were built. The app passed ad-hoc signature verification (no Developer ID signing or notarization). Live SSH/SFTP servers, shared sessions, and native macOS interactions still require hands-on verification.

---

## v0.2.18

### 新功能

- **恢复整页独立主页** — 无会话时主页占据完整窗口，连接入口更清晰；主页与相册页隐藏服务器信息面板，避免后台继续轮询。
- **连接窗口支持批量整理** — 可多选连接、拖入分组，排序入口收敛到同一处；连接请求仍由主窗口创建会话，连接窗口保留自己的界面状态。

### 问题修复 / 优化

- **Agent Shell Hook 更稳健** — 无 Hook 的会话不再卡住；身份检测兼容不同 Shell 方言，并通过远端 exec 通道识别主机，避免把 Hook 注入嵌套 SSH。自动重试不再被无关按键打断，也不会覆盖用户已有的 `DEBUG` trap 或丢弃数组形式的 `PROMPT_COMMAND`。
- **Agent 等待条件已满足时立即返回** — `watch_terminal` 发现终端已经处于目标状态后不再继续等待，避免 Agent 多余挂起。
- **服务器信息轮询更轻、更准确** — CPU 采样不再依赖远端 `sleep`，进程列表降低刷新频率；面板不可见时停止轮询。便携系统分支按实际输出解析进程，无法取得 CPU 时显示未知，并过滤面板自身的采样进程。
- **连接分组与窗口路由修复** — 批量移动按整个选区处理，内部保留分组名不再与用户分组冲突，已有记录仍可访问；连接窗口中的会话请求、语言、主题和保存操作也能正确到达所属窗口。
- **修复 SSH 端口输入与辅助窗口右键菜单** — SSH 端口框不再使用会拦截键盘菜单的数字输入类型；设置、关于和更新窗口不再弹出 WebView 默认菜单。
- **启动状态与工具栏同步修正** — 主页启动时不再误报本地连接；面板自行关闭时，工具栏按钮同步取消高亮。
- **发布包校验与启动稳定性改进** — DMG 重建后的内容校验更可靠，并修复终端生命周期回调的循环依赖。

### 验证

- 前端单测 591 项、Rust 测试 705 项通过（复用相同源码输入下刚完成的结果；本次仅更新版本元数据与本更新记录）。
- macOS ARM64 未公证发布包已构建；App 为 ad-hoc 签名（无 Developer ID / 无公证），签名校验通过，DMG 挂载后确认包含 App 与 Applications 快捷方式。

---

## Changelog (English)

### What's New

- **The full-page home view is back** — When no session is open, the home view fills the window and presents connection entry points more clearly. The server-info panel stays hidden on the home and gallery views instead of polling in the background.
- **The connections window can organize selections in batches** — Select multiple connections, drag them into a group, and use one shared sorting entry point. The main window still owns session creation while the connections window keeps its own UI state.

### Bug Fixes

- **Agent shell hooks are more robust** — The Agent no longer stalls on sessions without a shell hook. Host detection works across shell dialects and uses the remote exec channel, so a nested SSH session is never mistaken for the host. Unrelated keystrokes no longer cancel a retry chain, and hook installation preserves an existing `DEBUG` trap and array-form `PROMPT_COMMAND` entries.
- **Agent waits return as soon as the condition is met** — `watch_terminal` returns immediately when the terminal already has the requested state, avoiding an unnecessary wait.
- **Server-info polling is lighter and more accurate** — CPU sampling no longer relies on remote `sleep`, the process list refreshes less often, and polling stops while the panel is hidden. Portable process-list branches parse their actual output shape, report CPU as unknown when it cannot be measured, and filter out the panel's own sampling process.
- **Connection grouping and window routing are fixed** — Batch moves apply to the whole selection, the reserved internal group name no longer conflicts with user groups, and existing records remain reachable. Session requests, language, theme, and save actions from the connections window now reach the correct window.
- **SSH port entry and auxiliary-window context menus are fixed** — The SSH port field no longer uses a numeric input type that interferes with keyboard menus; Settings, About, and Updater windows no longer show the WebView's default context menu.
- **Startup and toolbar state are corrected** — Startup on the home view no longer reports a false local connection, and toolbar buttons no longer stay highlighted after a panel closes itself.
- **Packaging checks and startup stability are improved** — Rebuilt DMGs receive more reliable content validation, and a circular terminal lifecycle callback dependency is removed.

### Validation

- 591 front-end unit tests and 705 Rust tests passed (reused from the immediately preceding run on the same source inputs; this release change only updates version metadata and these notes).
- The unnotarized ARM64 macOS package has been built. Its ad-hoc app signature (no Developer ID or notarization) verified, and the mounted DMG contains the app and an Applications shortcut.

---

## v0.2.17

### 新功能

- **启动不再自动打开本地会话** — 设置里早就有「启动时自动创建本地会话」这一项（默认关、复选框与中英文案齐全），但启动路径从未读过它，每次启动都无条件打开一个本地终端，复选框怎么勾都不生效。现在它真正起作用：默认为关时应用停在首页，打开则与之前一致。以「打开此目录」方式显式启动时优先级最高，不受该设置影响 —— 那是用户的明确动作。
- **首页列出最近连接过的服务器** — 启动落在首页之后，首页需要一个「一键回到上次那台服务器」的入口。原先空态卡片下方是一条横向滚动的「最近活跃」卡片条：同样取自连接历史，但只列 SSH 与远程两类、还会被搜索框联动过滤，卡片又宽，一屏放不下几条。现在改为纵向紧凑列表，SSH 在前、远程在后，每行是图标 + 连接名 + `user@host[:port]`（非默认端口才补端口），整行点击直接建连，悬停出现的 × 可把该条从历史里移除，移除后就地重渲染。没有任何历史时整块不渲染，首页仍只显示空态卡片。
- **连接列表移入独立窗口** — 连接按钮改为打开一个 400×640 可缩放的独立窗口，内含搜索框、新建连接按钮组（本地 / SSH / 远程 / JumpServer / 手机）与分组连接列表。点选一行即在主窗口建立会话；右键仍可移动分组、取消分组、删除与编辑，但弹窗不再由主窗口代渲染 —— 编辑在连接窗口内就地完成。此前连接列表是主窗口左侧一个可切换的停靠侧边栏，与终端争抢左侧空间。
- **服务器信息成为左侧停靠面板，工具栏顺序随之调整** — 工具栏新增服务器信息按钮并排在文件管理之前，顺序为 连接 → 服务器信息 → 文件管理 → 新建终端（后两个只在该会话可用时出现）。面板停靠最左、把终端挤向右侧，可拖分隔条调宽（沿用原有侧边栏宽度设置），每 5 秒刷新一次并跟随活动会话切换，与文件侧边栏互斥。面板不自建连接：复用该会话既有的服务器信息通道，响应归属方仍是原来的接收方，面板只负责渲染与轮询。抽屉不再自带服务器信息侧边栏与分屏手柄。
- **服务器信息面板可直接看 swap、负载与进程** — 内存监控下方新增 swap（远端脚本采集 `/proc/meminfo` 或 `vm.swapusage`，按「已用 / 总量」显示并带进度条，完全没有 swap 的主机显示 0/0），运行天数下方新增 1 / 5 / 15 分钟负载（取不到就整行不渲染）。文件管理抽屉里的进程表搬进面板，成为内存与网络图之间的固定高度小窗，只留命令 / 内存% / CPU% 三列 —— 面板默认 280px，再放 PID、用户与运行时间会把命令列挤到只剩几个字符 —— 超过一半的数值标红。抽屉的「进程」标签页与刷新按钮随之取消，进程与系统信息现在由面板同一拍拉取，不会各刷各的。
- **网络监控优先展示物理网卡** — 网卡选择器按 物理（`en*` / `eth*` / `em*` / `wl*` / `ww*` / `bond*` / `team*`）→ 未识别 → 虚拟与隧道（`docker0`、`veth*`、`br-*`、`cni`、`tun`、`utun` …）排序，默认选中排第一的那块。此前直接取内核列出的第一块，在跑容器的宿主机上那常常是 `docker0`。用户手动选过的网卡只要还在就继续胜出。

### 问题修复 / 优化

- **服务器信息面板限定为 SSH 会话** — 本机会话没有远端，堡垒机会话的 Koko 连接没有 exec 通道（其文件浏览器走的是同一条已认证终端连接上复用的 SFTP 子系统），两者此前都会看到一份没有意义的数据。现在这两种会话的工具栏不再出现入口，面板自身也隐藏并停止轮询，而不是在面板里显示一句「仅对 SSH 会话可用」。
- **服务器信息面板重新打开后不再刷新** — 面板是单例，关闭时停掉定时器却不清会话 id，重开时落在同一个会话、被判定为「没有变化」，定时器就再也不启动，面板从此冻结在关闭那一刻的数据上（只有切换标签才会恢复）。现在改为无条件启动，而启动函数本身在定时器已运行时直接返回，重复调用不会叠加定时器。
- **堡垒机会话不再拿到本机数据冒充远端** — 后端原先以 `exec_type != "ssh"` 判断，会把堡垒机会话送进本机信息分支，用 MeTerm 自己机器的 hostname、系统与架构冒充远端资产。现在堡垒机单独返回 `SERVER_INFO_UNSUPPORTED`，只有本机会话走本机分支。
- **连接列表窗口不再弹出 WebView 自带的右键菜单** — 只有主窗口会用应用自己的菜单替换系统菜单，其他窗口什么都没注册，于是右键弹窗留白、空列表、底栏都会弹出 WKWebView 的英文菜单（Reload / Inspect Element），其中「Reload」还会丢掉用户正在操作的列表。现在这类窗口各自装一个文档级抑制器；列表行的右键不受影响，它们本来就弹出应用菜单。
- **文本输入框右键改用应用自己的菜单** — 「添加 JumpServer」对话框的服务器地址框右键会弹出 WebKit 的系统菜单（Look Up / Translate / Search with Bing / Inspect Element / AutoFill 等，无论界面语言始终是英文）。原因是上一版给辅助窗口装菜单抑制器时显式豁免了 input / textarea / select 以保住复制粘贴，而主窗口有同一处一模一样的豁免 —— 输入框成了最后一块漏出浏览器菜单的地方。现在文本框统一弹出应用自己的四项菜单（剪切 / 复制 / 粘贴 / 全选），主窗口与各辅助窗口共用同一套判定。下拉框仍走系统原生菜单（应用无可加项），终端区域完全不受影响。编辑按打开菜单那一刻快照的选区执行（菜单按钮会抢走焦点），写值后会主动通知输入框，因此 SSH / JumpServer 端口框的数字清洗与「有未保存改动」检查照常生效。
- **编辑连接不再把连接列表窗口顶掉** — 编辑弹窗原本在主窗口里渲染：连接窗口只发一个请求，主窗口收到后显示并聚焦自己，再打开弹窗。而主窗口常处于全屏（独占一个 macOS Space），聚焦会切走 Space，连接列表窗口随之整个消失。现在编辑在连接窗口内就地执行，只有弹窗里点「连接」这一步才委托回主窗口 —— 会话仍然只属于主窗口，跨窗口只传连接类型与 key，永不传凭据。
- **删除连接失败时给出可见提示** — 此前失败只写控制台，界面毫无反应，在没有可见控制台的独立连接窗口里尤其像「按钮坏了」。现在失败弹出提示条；同时保留原有契约：失败后不重绘视图、不通知监听方，因为凭据还在、什么都没变，分组写入失败也不会再把列表留在旧状态。
- **堡垒机资产窗口「连接」不再失败** — 在堡垒机窗口里选好账户点连接会登录不上，而侧边栏同一入口正常：同一件事两条路，只有走事件的那条被拦。窗口把连接请求转发给主窗口时，校验器要求 `account.privileged` 必须是布尔，而后端账户对象根本没有这个字段，序列化时该键被丢掉，转发命令直接返回错误，窗口底栏只剩一句 `invalid JumpServer browser connection request`。现在校验器接受该字段缺失、出现时仍必须是布尔，窗口侧则固定发送布尔值；未知字段依旧被拒，载荷长不出新字段。（账户列表里的 root 徽章仍不显示 —— 给后端加上这个字段，会让账户解析在字段类型意外时整批失败，不值得冒这个险。）

### 验证

- **空会话页「最近活跃」与上方按钮列对齐** — 该列表此前撑满整张卡片且左对齐，相对上方居中的按钮列每边外扩 50px，整体读起来偏左。现在复刻按钮列的几何并由自动外边距居中，两块共用同一条左右边界；列表项内容与标题也改读同一个缩进变量，不再各自漂移。
- **弹窗不再压暗窗口底色** — SSH、远程、JumpServer 三类弹窗的遮罩层去掉底色（连同 vibrancy 主题下的模糊），弹出时后面的窗口保持原本亮度。遮罩元素本身保留 —— 点击弹窗外关闭与 Escape 处理都依赖它。
- **删除会话历史后不再退回对话区** — 删除确认弹层挂在 body 上，面板的文档级点击监听把它判为「点了面板外」，于是确认一次删除就把历史列表关掉、面板退回对话区。现在该弹层在监听里豁免，只有对话真的删空才回到对话区。会话行的删除按钮默认不可见、鼠标移到该行才显示（键盘仍可聚焦，不可见时不接收指针事件，避免点行时误触）。
- **分组排序按钮改用三横图标** — 不再渲染裸字形「↕」（读起来像「上下传输」而非「排序」），改用共享图标集里的排序图标，画在 14 单位网格上按 1:1 渲染，边缘不糊；排序模式与当前选中项由它弹出的菜单承担。
- **抽屉侧栏移除后的残留清理** — 侧边栏宽度设置已无读取方，而保存布局的代码仍在按已不存在的元素查询宽度，于是每次拖拽抽屉高度都往本地存储写一次恒为 0 的值；分屏手柄函数也早已没有调用方。两者连同失效的样式规则一并移除。
- **开发签名身份改为构建期注入** — 此前硬编码在源码里：Team ID 是 Rust 常量、也是构建脚本里的字面量，而签名证书的通用名必然带着个人 Apple ID。现在两者都改为构建时从本机钥匙串解析并注入，发布的源码树里不再包含任何账号相关信息；缺失时仍可编译，但会在执行任何高权限操作前直接失败关闭并给出指引。安全闸门（codesign 的多路校验与 TeamIdentifier 断言）原样保留，改的只是值的来源。
- 前端单测 310 项全通过（v0.2.16 为 253 项，本版新增 57 项）、`npx tsc --noEmit` 无错误、`npm run build` 通过、`cargo check --lib` 通过
- 守卫测试均以「改回问题形态、确认确实失败」验证过，之后逐字节还原；Rust 侧新增的 `connect_asset_accepts_an_account_without_a_privileged_flag` 实测通过，把校验器改回旧写法后如期失败
- 本版 17 个功能提交各自单独跑过类型检查与全量测试（253 → 310，逐提交递增，无失败），确保每一棵中间树都可编译可测
- 尚未实测：真实 SSH 会话上面板的 swap / 负载 / 进程小窗（本机无法构造远端），以及堡垒机资产窗口的实际登录（需要可用的堡垒机账号）

---

## Changelog (English)

### What's New

- **Startup no longer opens a local session on its own** — The "auto-create local session on startup" setting already existed (off by default, with its checkbox and both language strings), but the startup path never read it and opened a local terminal on every launch whatever the checkbox said. It takes effect now: off (the default) lands on the home view, on behaves as before. An explicit "open this folder" launch still wins regardless, since that is a deliberate user action.
- **The home view lists recently connected servers** — With startup landing on the home view, that view needs a one-click way back to a previous server. The empty-state card used to carry a horizontally scrolling "recent activity" strip: it read the same history but listed only SSH and remote entries, was filtered by the search box, and its wide cards fit only a few per screen. It is a compact vertical list now, SSH first then remote, each row an icon plus the connection name and `user@host[:port]` (the port only when it is not the default); clicking a row connects straight away and a × appears on hover to drop that entry from the history and re-render in place. With no history at all the block is not rendered, so the home view keeps just its empty-state card.
- **The connection list moves to its own window** — The toolbar button now opens a resizable 400×640 window with a search box, the new-connection button row (local / SSH / remote / JumpServer / phone) and the grouped connection list. Picking a row opens the session in the main window; the context menu still moves groups, ungroups, deletes and edits, but the main window no longer renders that dialog — editing happens in place in the connections window. The list used to be a toggleable docked sidebar competing with the terminal for the left edge.
- **Server info becomes a docked left panel, and the toolbar order changes** — A new toolbar button, placed before the file manager, gives the order connections → server info → file manager → new terminal (the last two only while that session can use them). The panel docks on the far left and pushes the terminal aside, a drag handle shares the existing sidebar-width setting, it refreshes every 5s and follows the active session, and it is mutually exclusive with the file sidebar. It opens no socket of its own: it reuses the session's existing server-info channel, with the original owner still receiving the response and the panel only rendering and polling. The drawer no longer carries a server-info sidebar or a split handle.
- **The server-info panel now shows swap, load and processes** — Swap sits under memory (the remote script reads `/proc/meminfo` or `vm.swapusage`, shown as used/total with a progress bar, and 0/0 on a host with no swap) and the 1/5/15-minute load averages sit under uptime, dropped entirely when a host reports none. The file drawer's process table moved into the panel as a fixed-height box between the memory rows and the network chart, keeping three columns (command / mem% / CPU%) — the panel is 280px by default and PID, user and elapsed time would leave the command column a few characters wide — with anything over half shown in red. The drawer's Processes tab and refresh button are gone, and the panel now polls processes and system info on the same tick instead of the two drifting apart.
- **The network chart prefers the physical adapter** — The selector orders names physical (`en*` / `eth*` / `em*` / `wl*` / `ww*` / `bond*` / `team*`) → unclassified → virtual and tunnel (`docker0`, `veth*`, `br-*`, `cni`, `tun`, `utun` …) and defaults to the first of those. It used to take whatever the kernel listed first, which on a container host is often `docker0`. A NIC the user picked by hand keeps winning while it still exists.

### Bug Fixes

- **The server-info panel is SSH-only** — A local session has no remote side, and a JumpServer session's Koko connection carries no exec channel (its file browser multiplexes an SFTP subsystem on the authenticated terminal connection instead), yet both used to show a panel of numbers that meant nothing. Neither now gets a toolbar entry, and the panel itself hides and stops polling rather than rendering an "SSH sessions only" line inside it.
- **The server-info panel refreshes again after being reopened** — The panel is a singleton: closing it stopped the timer without clearing the session id, so reopening landed on the same session and was judged "unchanged", leaving the timer unstarted — the panel stayed frozen on the data from the moment it was closed (only switching tabs revived it). The start call is unconditional now, which is safe because it returns early while the timer is already running.
- **A JumpServer session no longer receives local data dressed up as the remote asset** — The backend branched on `exec_type != "ssh"`, which routed a JumpServer session into the local-information path and labelled MeTerm's own hostname, OS and architecture as the remote asset's. JumpServer now answers `SERVER_INFO_UNSUPPORTED`, and only a local session takes the local branch.
- **The connection window no longer pops the WebView's own context menu** — Only the main window replaces the system menu with the app's own; every other window registered nothing, so right-clicking dialog padding, empty list space or the footer showed WKWebView's English menu (Reload / Inspect Element), and "Reload" would discard the list being worked in. Such windows now install a document-level suppressor; the rows are unaffected because they already show the app menu.
- **Text fields get the app's own right-click menu** — Right-clicking the server-address box in the 添加 JumpServer dialog popped WebKit's system menu (Look Up / Translate / Search with Bing / Inspect Element / AutoFill, all in English whatever the UI language). The cause was the previous window-wide suppressor exempting input / textarea / select to keep copy-paste working, with the main window carrying the very same exemption — text fields were the last place the browser menu leaked through. The main window and the utility windows now share one rule and show the app's own four entries (cut / copy / paste / select all). A dropdown keeps the platform menu (the app has nothing to add) and the terminal is entirely unaffected. Edits apply to the selection snapshotted when the menu opened (the menu button steals focus) and announce themselves to the field, so the SSH/JumpServer port boxes still sanitise digits and the unsaved-changes check still fires.
- **Editing a connection no longer takes the list window down with it** — The edit dialog used to render in the main window: the list only emitted a request, and the main window answered by showing and focusing itself before opening the dialog. A full-screen main window owns its own macOS Space, so focusing it switched Spaces and the connections window vanished. Editing now runs in the connections window itself; only a dialog's "connect" outcome is delegated back, because a session belongs to the main window — and only the connection type and key cross the boundary, never credentials.
- **A failed connection deletion is now visible** — It used to log to the console and do nothing else, which reads as a dead button in the standalone connections window with no visible console; a toast reports it now. The existing contract is kept: nothing re-renders and no listener hears about a mutation that never happened, and a failing group write no longer leaves the list on stale state.
- **Connecting from the JumpServer asset window works again** — Picking an account and connecting in the asset window failed to log in while the same entry point in the sidebar worked: one action, two paths, and only the event path was blocked. When the window forwards the request to the main window, the validator demanded a boolean `account.privileged`, but the backend's account object has no such field — JSON dropped the key, the forward command returned an error, and the status bar showed nothing but `invalid JumpServer browser connection request`. The validator now accepts a missing flag and still requires a boolean when present, and the window always sends a boolean. Unknown keys stay refused, so the payload cannot grow fields. (The root badge in the account list still does not show: adding that field to the backend would make account parsing fail wholesale if an endpoint ever typed it differently, which is not worth the risk.)

### Validation

- **The home view's recent-activity list lines up with the buttons above it** — It filled the whole card and stayed left-aligned, sticking out 50px on each side of the centred button grid above and reading as shifted left. It now mirrors that grid's geometry and is centred by auto margins, so both share the same left and right edges, and the row content reads the same inset variable as the label instead of drifting.
- **The dialogs no longer dim the window behind them** — The SSH, remote and JumpServer overlays no longer paint a scrim, including the backdrop blur they applied under the vibrancy theme, so the window behind stays at its own brightness. The overlay elements stay — clicking outside to dismiss and the Escape handler both rely on them.
- **Deleting a conversation keeps the history view** — The confirmation is appended to `body`, so the panel's document-level click listener read it as a click outside and closed the history list the moment a deletion was confirmed; the overlay is now exempt and the panel falls back to the chat pane only when nothing is left. The per-row delete button is hidden until its row is hovered, stays keyboard-reachable, and is not hit-testable while invisible so a click aimed at the row cannot land on it.
- **The group sort control uses a three-bar icon** — The bare "↕" glyph read as "up/down transfer" rather than "sort"; it is the shared `sort` icon now, drawn on a 14-unit grid and rendered 1:1 so the edges stay sharp, with the modes and the active one carried by the menu it opens.
- **Leftovers of the removed drawer sidebar are gone** — Nothing read the sidebar-width setting any more, yet the layout saver still measured an element that no longer exists and wrote a constant 0 to local storage on every height drag; the split-handle helper had no caller left either. Both are gone, along with their dead style rules.
- **The development signing identity is injected at build time** — It used to be hardcoded in the source: the team ID was a Rust constant and a literal in the build scripts, and the signing certificate's common name necessarily carries a personal Apple ID. Both are now resolved from the local keychain at build time, so the published source tree carries no account-specific value; a build without them still compiles but fails closed before any privileged operation with guidance. The security gate (the codesign checks and the TeamIdentifier assertion) is unchanged — only where the values come from.
- Front-end unit tests: 310 passing (253 at v0.2.16, so 57 new in this release), `npx tsc --noEmit` clean, `npm run build` succeeded, `cargo check --lib` clean
- Every guard was validated by restoring the problem form and watching it fail, then restored byte-for-byte; the new Rust test `connect_asset_accepts_an_account_without_a_privileged_flag` passes and fails as expected when the validator is put back
- Each of the 17 feature commits was type-checked and tested on its own (253 → 310, rising monotonically, no failures), so every intermediate tree builds
- Not yet verified on real hardware: the panel's swap / load / process box against a live SSH host (no remote available here), and an actual login from the JumpServer asset window (needs a working JumpServer account)

---

## v0.2.16

### 新功能

- **编辑器窗口自带右键菜单** — 此前在任何位置右键都会弹出 WebKit 的系统默认菜单（Reload / Share / Inspect Element / AutoFill），文字由系统提供、不随界面语言变化，一直是英文。现在由应用接管：在编辑正文或状态栏弹出文档菜单（剪切 / 复制 / 粘贴 / 全选 / 保存 / 关闭标签 / 换行 / Markdown 预览 / 格式化），在标签上弹出标签菜单（关闭此标签 / 关闭其他标签 / 关闭左侧标签 / 关闭右侧标签 / 关闭所有标签），标题栏空白处作用于当前活动标签。菜单样式复用主窗口那套，视觉一致。
- **编辑器标签栏优先完整显示路径** — 标签此前继承了主窗口为工具栏调的 340px 上限，长路径必然被截断，跟这一行还剩多少空间无关；改用主窗口那套水位法分配（`planTabWidths`）：放得下就全部完整显示，不够时只收窄最长的那些，连地板都放不下才横向滚动。
- **图片粘贴/拖入接入统一的体积预算** — 五条入口（document 粘贴、原生剪切板桥、两处拖放、文件选择器）统一走同一道闸门；超预算先用 canvas 按阶梯重编码、每步以真实编码长度重过闸，PNG 保持 PNG 以保文字清晰，GIF 不重编码以免丢帧。此前剪切板路径完全没有校验，且前端允许的 4×5MB 经 base64 膨胀后必然撞上后端 16MB 请求体上限，报错却只说 "AI request body is too large"。
- **AI 上下文行数、历史预算与思考预算真正生效** — 「上下文行数」此前是个死设置（六处引用全是类型与文案，没有任何业务代码读它），Agent 固定抓 80 行、渲染层又二次截成每面板 3 行；现在抓取与渲染同源读设置值。新增「历史预算」（此前压缩阈值恒按 128k 窗口 / 4k 输出硬编码，"最大 Token"设置对压缩时机毫无影响）与「思考预算」三档（默认"跟随模型"= 不发参数，零行为变更）。
- **上下文压缩提示带数量并可见** — 提示早已存在，只是被 10px 字号 + 0.6 透明度 + 次要色三重弱化基本藏住；现在文案为「上下文已压缩以适应模型限制 (42 → 8)」，并区分主动压缩与溢出后重试。

### 问题修复 / 优化

- **编辑器窗口无法关闭** — `capabilities/editor.json` 给了 `core:window:allow-close` 却没给 `core:window:allow-destroy`，而 Tauri 的 `close()` 流程末尾会走 `destroy()`，请求被窗口自己的权限白名单拒绝：点 × 纹丝不动、也不弹框。该文件出自上游 v0.2.12，属上游漏配。
- **编辑器视图重建后同一文件永久卡在"加载中"** — 编辑器标签的事实源在主窗口（`file-editor-bridge.ts`），而 `EDITOR_WINDOW_CLOSED_EVENT` 只在真正关窗时发出；视图被重建（reload、webview 进程重启）时主窗口毫不知情，再点同一文件会走"已存在标签"分支、只重发打开事件而不排队读取。现在编辑器在握手里带上「视图实例 id」，主窗口发现 id 变了就清掉陈旧记录，重新打开即正常加载。
- **标签菜单批量关闭尊重用户的否决** — `closeTab` 对未保存改动弹确认、取消时只是安静返回；批量关闭现在每次之后都重新确认标签确实关掉了，一旦被否决立刻中止整批，而不是把剩下的标签在用户说"不"之后继续关掉。
- **剪切先写剪贴板再删文字** — 依赖已废弃的 `execCommand` 改为直接改 CodeMirror state；写入失败时不能先把内容弄丢。
- **状态栏「格式化」按钮写死中文** — 英文界面下也显示中文，改为走 i18n。
- **工具确认对可选的 abort signal 改判空** — 原先 `toolCtx.abortSignal!` 非空断言把可选字段当成必填；无头与测试驱动未必挂 signal，改为显式分支。

### 验证

- 前端单测 253 项全通过（新增 55 项：菜单模型 23、标签宽度守卫 8、视图身份判定 9、图片体积预算 15）、`npx tsc --noEmit` 无错误、`npm run build` 通过
- 编辑器右键菜单、标签完整显示路径、视图自愈均在 macOS 实机验收；标签宽度改动附带读源码的守卫测试，并把 `flex: 0 0 auto` 故意改坏验证过守卫确实会失败
- 阿里云 Token Plan 是否透传 `thinking_budget` 尚未实测（第三方网关文档称 `deepseek-v4.1-flash` 支持、默认 32768，大于本项目 `max_tokens`，是长回答被截断的可疑根因）
- 图片降采样的真机表现（Retina 全屏截图粘贴）尚未实测

---

## Changelog (English)

### What's New

- **The editor window owns its context menu** — Right-clicking anywhere used to produce WebKit's default menu (Reload / Share / Inspect Element / AutoFill); those labels come from the system, follow the localisations the app declares (this bundle declares none), and so stayed English whatever the UI language was. The app now takes over: the editor body and status bar get a document menu (cut / copy / paste / select all / save / close tab / word wrap / Markdown preview / format), a tab gets a tab menu (close tab / close others / close left / close right / close all), and the bare title bar acts on the active tab. The chrome is the same one the main window uses, so the two look alike.
- **Editor tabs show a full path rather than clipping one** — Tabs inherited the toolbar's 340px cap, so a long path was always clipped no matter how much room the row had. They now use the same water-filling allocation as the window strip (`planTabWidths`): show every path in full when the row can hold them, trim only the longest when it cannot, and scroll only when even the floors do not fit.
- **Image paste and drop go through one size budget** — All five entry points (document paste, the native clipboard bridge, both drag-and-drop surfaces, the file picker) share a single gate; over-budget images are re-encoded down a ladder with each step re-checked on its real encoded length, PNG stays PNG to keep terminal text crisp, and GIF is never re-encoded so the animation survives. The clipboard path previously had no check at all, and the 4×5MB the front end allowed grew past the backend's 16MB request-body cap once base64-expanded, surfacing only as "AI request body is too large".
- **AI context lines, history budget and thinking budget now take effect** — "Context lines" was a dead setting (six references, all type/label/default; no consumer), with the Agent hardcoded to fetch 80 lines and the renderer cutting that to 3 lines per pane; capture and rendering now read the same value. A new "history budget" replaces the hardcoded 128k window / 4k output reservation that made the max-tokens setting irrelevant to compaction, and a three-tier "thinking budget" defaults to "follow the model", which sends no parameter at all.
- **The compaction notice carries counts and is actually visible** — The notice already existed but was hidden by 10px type at 0.6 opacity in a secondary colour; it now reads "context compressed to fit model limits (42 → 8)" and distinguishes proactive compaction from overflow rescue.

### Bug Fixes

- **The editor window could not be closed** — `capabilities/editor.json` granted `core:window:allow-close` but not `core:window:allow-destroy`, and Tauri's `close()` flow ends in `destroy()`, so the request was rejected by the window's own allow-list: the × did nothing and no dialog appeared. The file dates from upstream v0.2.12 and is an upstream omission.
- **Reopening a file after the editor view was rebuilt stuck on "Loading…" forever** — The open-tab record lives in the main window (`file-editor-bridge.ts`), while `EDITOR_WINDOW_CLOSED_EVENT` only fires on a real close, so a rebuilt view (reload, webview restart) went unnoticed and the same file took the already-open shortcut without queueing a read. The editor now stamps a view-instance id on every handshake; when the id changes the owner drops its stale record and the file loads normally.
- **Batch tab closing respects a veto** — `closeTab` prompts before discarding unsaved edits and silently returns on cancel; batch closing now re-checks after each await that the tab really went away and stops the whole batch the moment one is refused, instead of closing the rest behind the user's back.
- **Cut writes to the clipboard before removing the text** — The deprecated `execCommand` path is replaced with direct CodeMirror state edits, so a failed clipboard write cannot lose the content first.
- **The status bar's format button had a hardcoded Chinese label** — It read Chinese even in the English UI; it now goes through i18n.
- **Tool confirmation branches on the optional abort signal** — `toolCtx.abortSignal!` treated an optional field as required; headless and test drivers need not attach one, so the call now branches explicitly.

### Validation

- Front-end unit tests: 253 passing (55 new: 23 menu model, 8 tab-width guards, 9 view-identity, 15 image budget), `npx tsc --noEmit` clean, `npm run build` succeeded
- The editor context menu, full-path tab strip and view recovery were verified on macOS; the tab-width change ships source-reading guard tests, and the guards were validated by deliberately breaking `flex: 0 0 auto` and watching them fail
- Whether Alibaba Cloud's Token Plan forwards `thinking_budget` is unverified (third-party gateway docs say `deepseek-v4.1-flash` supports it with a default of 32768, larger than this project's `max_tokens`, making it the prime suspect for truncated long answers)
- Image downscaling on a real Mac (pasting a Retina full-screen shot) is not yet verified

---

## v0.2.15

### 新功能

- **标签栏按连接名完整显示** — 每个标签按自身连接名的实测宽度分配空间：短名称不再被无谓压扁，只有确实过长的才收窄，整排装不下时才降级为横向滚动。同时修复图标区宽度被漏算、导致末尾字符被关闭按钮压住的老问题。
- **未签名分发改为拖放安装** — dmg 内只放 `MeTerm.app` 与 `Applications` 快捷方式，接收方拖进「应用程序」，首次打开由接收方在「系统设置 → 隐私与安全性」放行（或执行 `xattr -cr`）。dmg 组装改为本地与 CI 共用的脚本，打包后会挂载回读核对内容与签名完整性。

### 问题修复 / 优化

- **横向滚动的标签栏不再被压回 CSS 地板** — 标签栏降级为横向滚动后，JS 算好的宽度曾被 flex 收缩压回 CSS 的 `min-width: 84px`：带图标的标签计划 108px、实际只画 84px，名字只剩三四个字。更隐蔽的是压回后内容恰好填满容器，`scrollWidth` 等于 `clientWidth`，滚动箭头、滚轮横滚与「切标签自动滚入视野」**一并失效**。现在窗口标签栏的标签宽度只由 JS 决定，放不下就滚动而不是压扁。
- **访达扩展嵌入后包签名残缺** — 未签名路径下不再产出签名与内容不匹配的 `.app`，避免接收方看到「已损坏，无法打开」；那种状态下清除隔离属性无效，任何放行方式都救不回来。
- **dmg 打包失败不再被吞掉** — 三处 CI 重建 dmg 的步骤在 `create-dmg` 失败时不再留下空目录却报告成功。
- **移除不成立的首次打开助手** — 曾在 dmg 内附带 `Open-MeTerm.command`，设想「在映像窗口里双击即可放行」。真机实测失败：双击弹出「Apple 无法验证」且没有可用的放行选项。这条路径在出货前无法验证（本机无 GUI 交互），因此不再出货任何需要双击的脚本，改回 macOS 标准的拖放安装。
- **检查更新改为打开发布页** — 不再向外部更新服务器查询版本，启动后的静默自检已移除；菜单栏、托盘与关于页的「检查更新」统一用浏览器打开本仓库的 Releases 页面，已安装的版本因此不会被上游发布静默替换。

### 验证

- 前端单测 166 项全通过、`npx tsc --noEmit` 无错误、Rust `cargo check` 通过
- 不设置更新签名密钥时 release 打包成功，且不再产出 `.tar.gz` / `.sig`
- 本地分发构建端到端跑通，dmg 挂载核对通过（映像内为 `.app` 与 `Applications` 快捷方式）；签名残缺的包会被打包脚本拦下
- 标签栏按连接名分配宽度已在 macOS 实机验收
- 未签名分发的放行路径在真机实测后改版：原「映像内放行助手」被 Gatekeeper 拦下，改为拖放安装 + 系统设置放行
- CI（`Build macOS`，tag `v0.2.15`）两架构均通过并发布 dmg；下载产物核对通过：映像内含 `.app` 与 `Applications` 链接，`codesign --verify` 报 `valid on disk`，嵌套的 `.appex` 一并校验
- CI（`Build Windows`，tag `v0.2.15`）首次运行即通过，产出 NSIS 安装包并追加进同一发布页

---

## Changelog (English)

### What's New

- **Title-bar tabs sized to their own names** — Each tab is sized to its own measured connection name, so short names are no longer squeezed and only genuinely over-long ones are trimmed, with horizontal scrolling as the last resort. Also fixes the omitted icon area that let the close button clip the last glyph.
- **Unsigned distribution now installs by drag and drop** — The DMG now holds only `MeTerm.app` and an `Applications` shortcut: recipients drag it in and allow the first launch from System Settings (or run `xattr -cr`). DMG assembly moved to a script shared by local builds and CI that mounts the image back and verifies its contents and signature integrity.

### Bug Fixes

- **A scrolling tab strip is no longer squashed back to the CSS floor** — Once the strip fell back to horizontal scrolling, the flex container shrank the JS-planned width back to the CSS `min-width: 84px`: an icon tab planned at 108px was drawn at 84px, leaving three or four characters of its name visible. The knock-on effect was worse — the row then fit its container exactly, so `scrollWidth` equalled `clientWidth` and the scroll arrows, wheel scrolling and scroll-active-tab-into-view all went dead together. Tabs in the window toolbar now take their width from JS alone: the row scrolls instead of squashing.
- **Broken bundle signature after embedding the Finder extension** — The unsigned path no longer produces a bundle whose signature does not match its contents, which recipients would see as "damaged" — a state that stripping the quarantine attribute cannot repair.
- **DMG failures are no longer swallowed** — The three CI DMG rebuild steps no longer report success while leaving an empty directory behind after a failed `create-dmg`.
- **Dropped the first-launch helper that does not work** — The image used to ship `Open-MeTerm.command` to be double-clicked from the mounted window. On a real Mac that fails: the dialog offers no way through. The path cannot be verified before shipping either (no GUI interaction available locally), so no double-clickable script is shipped any more and installation is the standard drag and drop.
- **Check for Updates opens the releases page** — The app no longer queries an external update server and the silent startup check is gone; all three "Check for Updates" entries open this repository's Releases page in a browser, so an installed build cannot be silently replaced by an upstream release.

### Validation

- 166 frontend unit tests pass, `npx tsc --noEmit` is clean, `cargo check` passes
- release build succeeds without the updater signing key and no longer emits `.tar.gz` / `.sig`
- end-to-end local distribution build passes and the mounted image verifies (the app plus the Applications shortcut); a bundle with a broken signature is rejected by the packaging script
- the name-sized title-bar tabs are verified on a real Mac
- after testing on a real Mac the unsigned path changed: the in-image helper is rejected by Gatekeeper, so installation is drag and drop plus a System Settings release
- CI (Build macOS, tag v0.2.15) passes on both architectures and publishes the DMGs; the downloaded artifact checks out — the image holds the app and the Applications link, and `codesign --verify` reports "valid on disk" with the nested appex validated
- CI (Build Windows, tag v0.2.15) passes on its first run and publishes the NSIS installer to the same release page

---

## v0.2.14

### 新功能

- **连接后自动打开 AI** — 新增两个默认关闭的设置：连接成功后自动打开 AI 面板，以及自动恢复当前主机最近的非空历史；后台连接不抢占当前面板，跨主机或未绑定历史不自动恢复，已有任务或对话不被覆盖。
- **Agent 回答复制** — 回答新增复制按钮，复制成功或失败提供反馈。
- **主机历史与全部对话** — 新对话按首次发送窗格绑定本机或 SSH 地址和端口；两个历史入口默认显示当前主机，可切换全部对话并按标题、内容和主机搜索。跨主机继续发送会被阻止。
- **只读侧栏预览与旧历史绑定** — 跨主机与未绑定历史仅供预览和复制，不执行代码或覆盖当前任务；旧历史可确认后绑定当前主机，保留内容并备份原文件，重新打开后继续。

### 问题修复 / 优化

- **摘要与审批取消** — 摘要请求可及时取消并有 30 秒截止时间；停止待审批任务时清理确认卡、计时器和监听，补齐未执行工具结果，防止历史工具配对缺失。
- **历史展示与搜索** — 只读历史采用正常对话气泡、推理折叠与工具卡样式，保留只读限制；搜索复用输入控件，避免输入法组合输入被列表刷新打断，并完善双语提示。
- **设置与连接面板** — 设置面板仅将本次修改合并到最新设置，减少陈旧快照覆盖；隐藏连接面板不重复刷新，SSH 标签默认使用终端动态标题。
- **终端观察有界与可取消** — 取消时释放监听、定时器和锁；观察默认 60 秒，可设置 3–300 秒，持续输出也按时返回；仅保留最近 64 KiB 字符并标注截断。观察超时不会中止实际进程。
- **Agent 中断与任务状态** — 修复模型提供方吞掉取消错误导致停止无效的问题；命令手动中断后停止 Agent 继续执行，并将进行中的计划标为已中断，保留已完成和待办项。
- **压缩目标保留** — 摘要优先保留目标、授权、约束、证据和未完成事项；本地裁剪或摘要失败时保留首条请求、已有摘要和最近补充，总预算 6000 字符，头尾截取并标注遗漏，保持工具调用配对且不修改原始聊天记录。保留记录可能不完整，后续用户纠正优先。
- **历史切换与预览配色** — 修复全部对话切换被误判为外部点击而关闭的问题；预览使用不透明主题背景，侧栏返回保留搜索与列表位置，异步保存携带主机归属。
- **历史操作与文件清理** — 修复历史视图中“新对话”和“清空对话”无效的问题，并将返回入口移到预览左上角；显式删除对话时同步清理其主机绑定备份与临时文件，失败时保留可恢复副本且不影响其他历史。
- **设置按字段保存** — 将运行时设置写入统一收口为基于最新值的字段补丁，避免旧窗口快照覆盖其他窗口刚保存的设置；字号快捷键和主题切换同步使用最新状态，并增加回归保护。
- **命令补全恢复** — 修复 xterm 5.5 私有字段变化导致灰色补全文字始终被隐藏的问题；补全不再等待异步索引加载，已打开、设置切换及跨窗口转移的终端都会正确挂载和释放监听。

---

## Changelog (English)

### What's New

- **Automatically open AI on connection** — Add two opt-in settings to open AI after connecting and restore the current host's latest nonempty conversation; background connections do not steal focus, unrelated or unbound history is excluded, and active tasks or conversations are preserved.
- **Copy Agent responses** — Add response copy buttons with success and failure feedback.
- **Host-scoped history and all conversations** — Bind new conversations to the first sending pane's local or SSH host and port; both history surfaces default to the current host, support all conversations and search by title, content and host, and block cross-host continuation.
- **Read-only side previews and legacy binding** — Preview and copy cross-host or unbound history without executing code or replacing the active task; explicitly confirm legacy ownership to bind to the current host, preserving content and backing up the original before reopening to continue.

### Bug Fixes

- **Summary and approval cancellation** — Bound summary requests to 30 seconds and settle cancellation promptly; stopping pending approvals cleans cards, timers and listeners and fills missing tool results to preserve complete history pairs.
- **History rendering and search** — Render read-only history with normal chat bubbles, collapsible reasoning and tool cards without execution controls; reuse search inputs to preserve IME composition and improve bilingual feedback.
- **Settings and connection panel** — Merge only the current panel edit into fresh settings to reduce stale overwrites; avoid refreshing hidden connection panels and default SSH tabs to dynamic terminal titles.
- **Bounded, cancellable terminal watching** — Release listeners, timers and locks on cancellation; default to 60 seconds with a 3–300 second range even for continuous output, retain the latest 64 KiB characters and flag truncation. Observation timeout does not stop the process.
- **Agent cancellation and plan state** — Settle cancellation even when providers suppress abort errors; stop Agent continuation after manually interrupted commands and mark active plan items interrupted while retaining completed and pending items.
- **Task retention during compaction** — Prioritize goals, authority, constraints, evidence and pending work in summaries; local trimming or failed summarization retains the original request, existing summary and recent additions within 6,000 characters, with marked head/tail truncation and complete tool pairs, without changing original history. Retention may be incomplete and later user corrections take priority.
- **History switching and preview colors** — Prevent all-conversation switching from being mistaken for an outside click; use opaque themed preview surfaces, preserve side-list search and scroll on return, and carry host ownership in asynchronous saves.
- **History actions and file cleanup** — Fix New Conversation and Clear Conversation actions while history is open and move Back to the preview's upper-left; explicit deletion now removes the matching host-binding backup and temporary file while preserving recoverable copies on failure and leaving other history untouched.
- **Field-level settings updates** — Route runtime settings writes through field patches merged into the latest persisted value, preventing stale window snapshots from overwriting recent changes; font shortcuts and theme changes now use fresh state with regression coverage.
- **Command completion restored** — Fix ghost text being hidden by an obsolete xterm 5.5 private-field check; completion no longer races asynchronous index loading, and listeners are attached and released correctly for existing, settings-toggled and transferred terminals.

---

## v0.2.13

### 新功能

- **组内连接排序** — 分组与“最近 / 未分组”标题的数量旁新增排序按钮，支持默认顺序、IP 升降序、名称升降序，各组分别保存偏好；排序不改写原始连接顺序。
- **SSH 标签名称** — 设置 → 通用可选择连接名称或终端动态标题，默认连接名称；切换立即更新已打开的标签和提示，分屏跟随聚焦会话。

### 问题修复 / 优化

- **连接面板实时刷新** — 新增、编辑后立即刷新连接面板，SSH 删除等待完成后再刷新，避免继续显示旧内容。
- **AI 历史上下文恢复** — 重开历史对话时恢复 Agent 的消息上下文，保留工具调用前的正文与推理，恢复工具返回的图片和错误标记，并为中断的工具调用补齐结果占位。
- **主窗口状态记忆** — 保存与恢复主窗口尺寸、位置及最大化状态；辅助窗口不覆盖主窗口记录。
- **设置回写修复** — 设置面板与窗口几何保存基于最新设置合并，减少陈旧快照覆盖其他设置的问题。
- **窗口保存请求顺序** — 新保存请求使较早的异步读取失效，避免旧尺寸和位置覆盖最新记录；退出前等待当前保存完成。
- **多屏恢复** — 按历史窗口位置选择仍连接的显示器，原显示器不可用时回退到当前屏幕并限制恢复尺寸。

---

## Changelog (English)

### What's New

- **Connection sorting within groups** — Add sorting beside each group count, including recent / ungrouped connections, with default, IP and name ascending or descending order; persist preferences per group without changing saved connection order.
- **SSH tab titles** — General settings let SSH tabs use connection names (default) or dynamic terminal titles; changes immediately update existing labels and tooltips, following the focused session in split panes.

### Bug Fixes

- **Live connection panel refresh** — Refresh the connection panel after additions and edits, and await SSH deletion before refreshing to avoid stale entries.
- **AI conversation context restoration** — Restore the Agent message context when reopening a conversation, retain assistant text and reasoning before tool calls, restore tool images and error markers, and supply placeholder results for interrupted calls.
- **Main window state persistence** — Save and restore the main window size, position and maximized state; utility windows do not overwrite the main window record.
- **Settings persistence fix** — Merge panel edits and geometry updates into the latest settings to reduce stale snapshot overwrites.
- **Geometry save ordering** — Invalidate earlier asynchronous reads when a newer geometry save starts, preventing stale dimensions and positions from overwriting the latest record; await the current save before exit.
- **Multi-monitor restoration** — Select an attached monitor using the saved window position, and fall back to the current screen with bounded window dimensions when the original monitor is unavailable.

---

## v0.2.12

### Agent 双形态(原生 TUI + 手机聊天镜像)

- **审批桥(手机可批)** — claude 弹权限确认时,手机 Agent 页直接出审批卡(允许/拒绝),点了即回投给 claude,**终端不再弹窗**;手机 90 秒未决/离线自动回落原生 TUI 弹窗,审批永不被吞。local TUI 模式手机可批,这是 Happy 做不到的
- **对话实时展示** — assistant 正文改走 MessageDisplay hook 实时流式下行(markdown 原文行批),不再等整轮结束 transcript 落盘才一次性冒出;hook 失联轮自动回落 transcript 全文兜底,历史回放不受影响
- **工具进行中态** — PreToolUse hook 实时合成工具卡(执行开始瞬间出现「运行中」spinner 徽章),轮末 transcript 的重复卡由手机归约器幂等吸收(同 id 就地合并,不重复建卡、不打断流式气泡)
- **Agent 页状态条** — 顶部实时显示 claude 在做什么:思考中(紫)/ 执行 <工具>(蓝)/ 等待你的确认(橙);idle 自动隐藏。由 hook 事件流驱动(UserPromptSubmit/PreToolUse/PostToolUse/Stop/Notification),零 token
- **启动模式** — 欢迎页新增启动模式选择:标准 / 继续上次对话(--continue)/ 计划模式(--permission-mode plan)/ 跳过权限确认(--dangerously-skip-permissions,红色警示);对当前目录与选目录启动均生效
- **通知去重** — 审批卡在手机上时不再同时弹「去终端确认」的 attention 卡;任务完成后的空闲提醒不再误报成审批提示(状态条置 idle)
- **Agent 页 statusline(对齐 ccstatusline)** — 输入框下方状态行:模型(展示名,可点切换 /model)· 思考等级(可点切换 /effort)· git 分支 · 上下文占用百分比(分级着色,接近 compact 阈值转橙/红);数据零侵入取自 transcript(model/usage/gitBranch/cwd)与 hook 的 CLAUDE_EFFORT,不注入 statusLine 配置、不影响用户终端里自己的 statusline
- **模型/思考等级菜单动态化(告别硬编码漂移)** — 新增 `GET /api/agent-options`:桌面运行时从本机 claude 二进制提取 /model 别名全集与 /effort 档位全集(claude 升级增删模型后自动跟随,含 ultracode 第 6 档),带进程级缓存与结构校验;提取失败逐级回落(内置快照,UI 可标注);手机菜单 label 按规则生成,未知新别名自动可读
- **状态指示器归位** — 从页面左上角移进对话流,跟在最新消息下方(思考中/执行工具/等待确认小胶囊),出现自动滚入视野
- **工具卡合并 + 紧凑化** — 同批连续工具调用合并为一张组卡(每工具一行、独立展开、独立运行中/完成徽章);卡片留白减半、不再占满全宽
- **Agent 页标题** — 跟随会话标签名(与终端页一致),不再固定显示 "Agent"
- **审批卡对齐终端语义** — 选项 = 允许 / 总是允许(claude 建议的 don't-ask-again,回 updatedPermissions)/ 拒绝(可附"告诉 Claude 该怎么做"反馈);已决后收缩为一行结果摘要
- **AskUserQuestion 选择题** — claude 问选择题时手机出问题卡:单选点即提交、多选、自定义文本回答;答案经 updatedInput.answers 回传(masko-code 同款机制)
- **对话体验** — 气泡长按复制;列表底部锚定(新内容自动追随、键盘弹出内容跟随上推);右上角操作菜单(打断 / /compact / 复制全部对话 / /clear)
- **新增底部 tab:任务** — claude 任务清单(TodoWrite)实时展示:进度条 + pending/进行中/已完成状态,claude 退出自动清空
- **新增底部 tab:Git(GitHub 图标)** — 会话目录的仓库面板:分支与 ahead/behind、变更文件列表(点开逐行着色 diff,支持 untracked)、提交说明输入 + 全部暂存提交、pull(--ff-only)/push、提交历史;桌面新增 5 个会话级 git REST 端点(仅本机会话,cwd 由 shell integration OSC 上报实时跟踪)
- **Git tab 完善(fix14)** — 右上角操作菜单:切换分支(sheet 列表,当前打勾)/ 新建分支 / Fetch / Stash 暂存与恢复 / 丢弃全部改动(双确认);文件行右滑暂存/取消暂存(带绿勾反馈)、左滑丢弃(确认);提交历史点开看完整提交 diff(git show,超长截断)、长按复制 hash;桌面再增 6 个 git 端点(branches/show/checkout/stage/discard/stash),分支名防 flag 注入、hash 严格校验
- **Git tab 图标** — GitHub mark 换 SF Symbol 分支符号(arrow.triangle.branch),自动跟随 tab 高亮着色,删自定义资源

### 主页「文件」tab(配对电脑文件管理)

- **文件浏览** — 主页第 2 个 tab 从占位实现为配对桌面本机文件浏览器:从家目录逐级进入(系统返回/右滑),图标/大小/修改时间与会话页一致,下拉刷新、搜索过滤当前目录、显示隐藏文件;不依赖终端会话、不需要接管;桌面新增 4 个会话无关文件 REST 端点(list/download/upload/op,Bearer 鉴权,上传临时文件+原子落位、同名自动加 (N) 后缀)
- **传输队列** — 右上角队列按钮(进行中数量角标):多任务上传/下载并发 2,进度条、取消、失败重试、清除已完成;下载落系统文件 app 可见的 MeTerm/Downloads(完成项点开预览、可分享);上传支持文件多选与相册照片
- **预览分流** — 点文件:图片/音视频/PDF/Office 走 QuickLook;小文本原生预览可编辑保存;可执行/库/压缩包等不可预览类型直接弹操作菜单(下载到文件/复制路径),不再下载后弹无意义占位页;下载后再过一遍 canPreview 兜底(损坏/伪装扩展名)
- **多桌面 + 冷启动** — 顶部多桌面切换器(会话页同款,0/1 台自动隐藏);冷启动三态:离线橙条 / 首载「连接中…」占位 / 失败内联通知卡带重试,桌面回连自动重载,不闪空态不弹错
- **切换桌面传输保护** — 有进行中的传输任务时,切换桌面(切换器/桌面管理页任一入口)先弹确认「中断传输并切换」,确认后干净取消在飞任务再切换;无任务直切零打扰
- **系统分享接入(用 MeTerm 打开)** — 注册为通用文档处理 app:文件 app 分享菜单与任何应用的「用其他应用打开」里出现 MeTerm,选中后进「上传到电脑」引导——选目标电脑(多台可选,默认当前活跃)→ 逐级浏览选目标文件夹 → 逐文件进度上传(失败单个重试);多文件连续分享合并一次引导;冷启动预热窗口静默重试 3 发(显示"连接中…",不闪假错),回连自动重载

### 问题修复 / 优化

- **连接 JumpServer 堡垒机报「No common algorithm」** — SSH 算法偏好不再隐式继承 russh 的默认表。上游默认表在版本间会漂移，而漂移会静默改变「能连上哪些服务器」：russh 0.46 不提供 `ssh-rsa` 主机密钥算法，而 JumpServer Koko 的 RSA 主机密钥恰恰只以这一个名字宣告，两边交集为空导致密钥交换直接失败，且旧版错误信息不含任何算法类别、无从诊断。现改为在上游表基础上**只做追加**（上游新增的 mlkem768 等仍自动获得）：补 `ssh-rsa` 主机密钥、补 OpenSSH/Go 标配但 russh 至今不默认提供的 `ecdh-sha2-nistp256/384/521` 密钥交换、补 `aes128-gcm@openssh.com`；追加项一律排在末尾，现代服务器的协商结果不变。桌面端的终端会话与 SFTP 两条连接、移动端 SSH 核心一处，共三处保持同一套偏好，并由两侧同构的单元测试锚定——今后升级 russh 若收窄可连服务器集合，由 CI 而不是用户在堡垒机前发现。同时补回上游 0.61 移出默认的 SHA-1 HMAC（`hmac-sha1` / `hmac-sha1-etm`），但严格排在全部 SHA-2 MAC 之后——只支持 SHA-1 MAC 的老堡垒机与网络设备恢复可连（这是升级 russh 相对 v0.2.11 的回退），而现代对端不受任何影响：它们要么提供 SHA-2 MAC，要么协商到 AEAD 密码从而根本不进行 MAC 协商。该排序由单元测试锚定，防止今后被无意提前
- **macOS 开发版钥匙串弹窗收口** — SSH、Remote、JumpServer 与 Settings 启动均不再逐条自动扫描/重试旧 Keychain：主窗口只检查 Web Storage 并记录脱敏 pending/manual/complete 状态或非敏感 presence cache，辅助窗口只读 cache；明文来源保留，只允许由显式连接、设置或后续正式 recovery UI 处理。原生 Release 服务启动也不再扫描 registry 对应 SSH 项或整库删除 legacy service。签名 `MeTerm Dev` 的单连接 v2 恢复永不读取正式 v3，桌面私钥路径必须本机重选，key-ladder 只写新 authority marker。SSH、Remote、JumpServer、Settings、Relay 与 TLS 的 macOS 新 account 均采用 add-only 创建；SSH 不凭公开 binding 自动提升 v2，Relay 孤儿/legacy current item 不会被覆盖。SSH registry 双写使用 before-image、延迟删源及 post-rename 可见提交语义。Relay 禁用状态启动不读取/删除 vault。真实签名升级、包括 SSH/Remote/JumpServer/Settings/Relay 在内的 deterministic current-item ACL provenance/随机 generation、持久崩溃恢复 journal、正式 recovery UI 与孤儿审计等事项仍按发布清单阻断
- **macOS 终端从后台恢复后低频字形错乱** — 窗口重新聚焦时仅重建 xterm 渲染纹理并全量重绘；WebGL context 无法恢复时自动回退默认 renderer。保留锁屏/休眠与 PiP 退出原有的 SIGWINCH 尺寸抖动逻辑，普通聚焦不改变 PTY 尺寸
- **移动端与中继安全加固** — 中继参数不再出现在 Android/iOS 界面或普通日志；移动端改用设备级可撤销凭据与固定证书，桌面端按精确凭据代次断开连接/推送，慢请求在正文读取期间持续复验撤销状态；本机 Agent Hook 在读取正文前校验可信入口和会话密钥，并限制为 64 KiB/30 秒空闲超时。完整威胁模型与正式分发阻断项见 `docs/SECURITY.md`
- **分发安全基线与供应链闸门** — 标准桌面 Release 的移动控制 scope 默认全空并由编译期/36 路由矩阵共同锁定；Android 改为直接使用 AndroidKeyStore 与有界 RFC 6455 reader，正式 AAB 强制 upload key 签名校验；iOS 加入 privacy manifest、Keychain group 隔离与 production APNs entitlement，FFI 原生依赖固定最低系统 18.0。新增依赖锁定、含 Control Broker 与更新服务 Worker 的 9 份 CycloneDX SBOM、统一审计脚本、Relay 最小权限 systemd 样例及 `docs/RELEASE_CHECKLIST.md`；9 份 SBOM 本机已成功生成，OSV/审计门禁对 RSA、`quick-xml` 与 allowed/unmaintained 残余持续失败关闭
- **正式签名隔离拆分** — 针对旧工作流“同 runner 构建后再注入长期密钥”的风险，macOS、Windows、Linux、Android、iOS 已全部改为新鲜 build → 唯一生产 signer → 新鲜 public-only verifier；所有 `v*` 仍在 checkout/Environment/secret 前阻断，直到真实签名演练、源码证据单一编排、密钥迁移和仓库外保护闭环
- **独立 Control Broker 第一阶段** — 新增第四个独立 Rust workspace，落地严格长度前缀 CBOR、transport peer 认证门、固定只读 `status.get`、版本/deadline/大小/in-flight/replay 失败关闭及跨进程负向测试；生产 binary 从不自行创建 listener，继续返回 `blocked`/空 scope，不迁移或暴露任何现有 secret
- **Linux Control Broker 第二阶段** — 增加只接受 systemd fd 3 的固定 Unix socket adapter，校验 `SO_PEERCRED`、PID/start-time/UID/GID、root-owned App inode 与 SHA-256 manifest，并加入连接限额、hash 单调时钟预算/I/O deadline、hardened service/socket/sysusers/tmpfiles 及负向测试；仍为 status-only，跨 UID `/proc` 发行矩阵未验收时失败关闭，不授予 root/`CAP_SYS_PTRACE`，不启用任何 scope
- **Windows/macOS Control Broker 第二阶段** — Windows 落地 restricted service SID、固定 pipe、token/file ID/ACL/Authenticode 验证；macOS 落地 XPC audit-token/Developer ID requirement、root manifest/file ID/SHA-256/CDHash 验证与 `_meterm-control`/SMAppService 部署输入。两者仍只返回 `blocked`/空 scope，不持有 secret 或联网；当前 macOS App 的动态库/可执行内存例外会被新 peer policy 故意拒绝，三平台仍需完成 clean-machine 安装/升级/回滚、secret/scope/业务 operation 迁移
- **依赖残余风险收口** — 桌面 `plist` 升至 1.10.0 并移除一组易受攻击的 `quick-xml 0.38`；剩余 Windows 通知/Linux 构建期 XML 路径与 RSA SSH advisory 已记录可达性和发布签字要求

---

## v0.2.11

### 新功能

- **macOS 代码签名 + 公证** — 使用 Apple Developer ID 对 App 与 DMG 签名并公证、装订（staple），下载后**双击即可打开**，不再需要手动解除隔离（`xattr -cr`）
- **访达右键「Open in MeTerm」** — macOS Finder 右键菜单可直接用 MeTerm 打开所选目录/文件所在目录（Finder Sync 扩展，签名后自动生效）
- **主页改为连接侧边栏** — 取消独立主页，连接管理改为停靠式左侧侧边栏（鼠标悬浮工具栏按钮可浮出菜单，不遮挡终端）；应用启动默认打开一个本地终端
- **标签拖出独立窗口** — 标签可拖到窗口外新建独立应用窗口，拖动时有跟随预览
- **AI 对话侧栏化** — AI 对话改为仅在侧边栏，agent 按钮移到工具栏（分享按钮左侧），底部命令输入框默认折叠
- **文件侧栏递归搜索** — 文件树新增搜索按钮，支持本地与 SFTP/JumpServer 递归搜索
- **面板增强** — 右键可将面板抽取为独立标签；面板可拖动重排（拖到中间替换、靠边插入）；移动手柄激活时向左滑出显示该面板标题
- **文件树「在访达/资源管理器中打开」** — 本地会话右键菜单新增（macOS 访达 / Windows 资源管理器）

### 问题修复 / 优化

- **工具栏图标体系统一** — 按钮纯图标化（激活高亮），AI 改文字图标、文件管理器改侧边栏式图标，左右两侧图标大小与间距统一；标签栏与终端之间留出呼吸间距且无接缝
- **面板区分更清晰** — 去掉激活面板外高亮框，改为未激活面板内容暗化 + 面板间可见分隔线（悬浮/拖动高亮）
- **状态栏自动隐藏** — 空闲时收起并回收占位空间，连接/传输/AI 活动时再显示
- **连接侧边栏跟随毛玻璃设置** — 关闭毛玻璃后侧边栏显示为实色，不再固定半透明
- **Windows 本地搜索结果定位** — 修复本地搜索命中路径分隔符与文件树不一致，导致点击结果无法定位、目录列错位
- **Linux 拖拽预览透明** — 修复拖拽预览窗口在 GTK 下透明边距被渲染成不透明方块

---

## v0.2.9

### 新功能

- **Plan 面板浮在对话框输入栏上方** — 任务计划从聊天消息流里拿出来作为独立悬浮卡片，贴在 AI 对话面板底部、紧靠输入框。Apple 风丝滑动画：入场从底部滑起 + 淡入；进度条 cubic-bezier 平滑填充；项目状态 icon 跳变（pending→in_progress→completed）；运行中项有横向 shimmer；全部完成后高亮 3 秒再滑回。视觉与对话面板 liquid-glass 风格一致，两侧 inset、四角圆角

### 问题修复

- **错误分类器误将「模型不存在」当作「工具不支持」永久降级** — 之前只要错误消息含「not supported」就把 agent 标记为 `toolsSupported=false`，结果一次「Not supported model X」之后所有模型都被切到 chat-only。改为必须同时出现「tool/function」+「not supported/unsupported/unrecognized」才归类为工具不支持
- **切换模型后仍卡在「无工具」模式** — `ToolAgent` 新增 `lastResolvedModel`，runLoop 检测到模型变了就重置 `toolsSupported`。让换模型能恢复
- **Plan UI 任务执行中看不到、做完才突然出现** — 老逻辑里 board 跟 tool card 都 append 到 chat-messages 末尾，每个 tool card 都把 board 顶上去；最后一次 todo_write 才重新拉回底部，所以「任务完成才看到」。新设计把 board 移出 messages 流，作为 chat panel 直接子元素位于消息区与输入框之间

---

## v0.2.8

### 新功能

- **AI 思考模式开关** — 设置面板新增「思考模式」总开关，AI Bar / 侧面板新增脑图标快速切换；启用时向请求体注入 `thinking.type` / `enable_thinking` / `chat_template_kwargs.enable_thinking` 三种字段，覆盖 DeepSeek V4 / Qwen3 / GLM / MiMo / vLLM 等思考模型；本轮对话中途切换无须重连，未知字段被 OpenAI / Anthropic / Gemini 忽略
- **SSH 无凭据连接** — 选「密钥」认证、密钥路径留空时走 OpenSSH 风格梯子：先 `$SSH_AUTH_SOCK` (ssh-agent) 轮询所有 identities，再按 `id_ed25519 → id_ecdsa → id_rsa → id_dsa` 顺序试默认密钥。成功后底部 toast 提示实际走的路径
- **SSH 私钥文件选择器** — 密钥输入框旁新增浏览按钮，原生文件对话框，默认起始 `~/.ssh/`
- **SSH 动态提示** — 切到密钥模式时检测默认密钥与 ssh-agent 状态：placeholder 显示「留空将自动使用 ~/.ssh/id_ed25519」或「留空将通过 ssh-agent 认证」；agent 有身份时显示 `agent: N` 徽章
- **JumpServer 连接反馈即时化** — 点击资产后 tab + 占位符**立即出现**（之前要等 token API 返回才出，资产慢时会等 1-3 秒）；占位符按阶段更新文案：正在认证 → 正在获取连接令牌 → 正在连接 user@host

### 问题修复

- **AI 调用 400「reasoning_content must be passed back」** — Qwen3 / DeepSeek V4 等思考模型要求带 tool_calls 的 assistant 必须回传 reasoning_content。前端在流式累积 reasoning、序列化时强制带回（空也带空串），符合官方文档要求
- **SSH 私钥路径无法连接** — 前端发的是路径但 Rust 后端直接当 PEM 解析必败；补回 Go 后端迁移漏掉的 `~` 展开 + HOME 沙箱 + 文件读取逻辑，russh 终端 / ssh2 SFTP 两条路径都修
- **JumpServer SFTP 无法初始化** — Koko 的连接 token 按 protocol 隔离且常为单次使用，第二条独立 SSH 连接被拒。改为在已认证的终端 session 上起 sftp 子通道（multiplex），普通 SSH 仍走独立连接保留传输性能；SFTP 初始化失败时把具体原因带回前端，不再只是「retry」
- **JumpServer 侧边栏文件树加载慢** — 多个原因叠加：
  - `loadDirectoryRaw` 没加 `soft_limit:5000` 软上限，大目录通过复用通道一次性拉数万条
  - 没用上现有的目录缓存，drawer 刚拉过的目录 sidebar 又走网络
  - `fm.currentPath==='/'` 被误判为「未加载」，导致根目录就是 home 的资产（如多数 JumpServer 资产）侧边栏一直等一个不会再来的事件
- **JumpServer 侧边栏不跟随 auto-cd** — `FileManager.onPathChanged` 从单回调改成订阅者集合，sidebar 长期 follower 跟随 FM 的路径变化（auto-cd / 终端 cd），面包栏手动输入或锁定时停止跟随
- **重命名报「Invalid filename」** — `renameFile(oldPath, newName)` API 改了支持绝对路径但校验没跟着改，必拒；改为只校验 basename
- **侧边栏树重命名 1-2 秒空白** — sidebar 模式下 drawer 的「重命名中...」overlay 被隐藏，用户无反馈；新增乐观更新：按 Enter 立刻在树里改名 + 服务端响应回来 refreshAll 自然吻合；失败时也派发 file-op-done 自动回滚
- **树移动文件后展开节点闭合** — `refreshAll` 把 expansion 快照捕获放在第一个 await 之后，并发 refresh 时读到的是被另一个调用清掉的空 nodeMap；快照挪到 await 之前 + 删除 `onMove` 里冗余的 setTimeout refreshAll

---

## v0.2.7

### 新功能

- **JumpServer 会话过期处理** — 全链路会话过期识别与恢复：资产面板 banner、pop-out 窗口引导回主窗口、面板 header 右键菜单（重新登录 / 退出登录）、toolbar 下拉项右键菜单、掉线重连前置过期/登出检查
- **JumpServer SFTP 认证自愈** — 凭据失效时自动刷新并恢复传输；新增 SFTP 凭据刷新 HTTP 端点；错误分类细化（`SFTP_AUTH_FAILED` / `SESSION_EXPIRED`），分类器覆盖上传/下载嵌套 error 字段
- **AI Agent 中文化** — 工具卡名称中文显示（`run_command` → 运行命令、`read_terminal` → 读取终端、`todo_write` → 更新计划等 19 项），任务计划状态中文化（待办 / 进行中 / 已完成），`wait_for_user_input` 状态文案中文化
- **任务计划 UI 优化** — 宽度对齐工具卡片，padding/字号/边距收紧，去掉状态徽章 uppercase 防中文挤压
- **文件管理器右键菜单优化** — "刷新"提到一级菜单；自定义右键菜单（Tab/Shell/文件链接）补齐高斯模糊样式
- **文件名校验放宽** — 支持 Linux/SFTP 合法字符（含括号、空格等 POSIX 文件系统允许的字符）

### 问题修复

- **更新重启被退出确认对话框拦截** — 修复点击"立即重启"后被退出确认弹窗拦截导致更新不生效
- **终端粘贴图片被 AI Bar 全局捕获** — 修复在终端 Cmd/Ctrl+V 粘贴时,AI Bar 错误地从系统剪贴板拉取图片附加到聊天
- **任务计划 UI 被挤压消失** — 修复长聊天中 plan board 被后续消息挤压到 0 高
- **思考块泄漏 XML 标签碎片** — 过滤 `</think>` / `</arg_value>` 等流式残片,历史压缩切到换行边界减少 dangling 片段
- **树视图右键新建文件夹路径错乱** — 修复对话框停留过久后 contextPath 5 秒超时漂移导致目录创建到错误位置;新建后自动展开父目录立即显示

---

## v0.2.6

### 新功能

- **Neo-Brutalism 可选主题** — 含圆角变体 + 11 套预设配色（赛博朋克/深渊/薰衣草/午夜/糖果/复古/极光/德古拉/曝光/纯黑系列）+ 自定义调色板，支持跨窗口实时同步

### 问题修复

- **SSH 锁屏恢复后 OSC 响应回显为可见文本** — 修复 OSC 10/11/12 颜色查询在锁屏恢复后泄漏到终端输出
- **锁屏恢复后 TUI 鼠标模式丢失及内容不完整** — 恢复鼠标跟踪状态并重绘 TUI 界面
- **JumpServer v2 资产浏览器平台字段未显示** — 修复 v2 API 响应字段解析
- **分屏切换时命令高亮闪烁 + 分割面板虚假滚动条** — 修复跨面板高亮闪烁及多余滚动条
- **窗口缩小时滚动区域高度计算错误** — 修复缩小窗口后出现异常滚动条的问题

---

## v0.2.5

### 新功能

- **AI Agent 系统** — 多面板感知、跨面板操作；任务规划、文件传输、结构化搜索、会话 PTY 锁；复用 SFTP 链路实现通用文件附件；传输进度可视化、文件管理器同步、智能超时检测
- **内置编辑器增强** — Markdown 渲染预览、图片预览、自动换行
- **SFTP 高速传输** — 双通道 WebSocket + 文件传输并行化 + 内存优化；下载路径修复
- **文件管理器大目录性能优化** — 虚拟滚动渲染、详情弹窗、符号链接修复；文件管理侧边栏、上传下载全面优化
- **终端字体大小快捷键** — Ctrl/Cmd +/- 实时调整终端字号
- **审计日志** — 改用系统默认文本编辑器打开

### 问题修复

- **上传冲突/取消卡片显示正确状态** — 区分用户主动取消与被动冲突的卡片状态
- **upload_file 重名文件拦截** — 不再静默覆盖，正确弹出冲突确认
- **Agent 传输四项修复** — 重名检测、取消感知、文件列表刷新、引导消息竞态

---

## v0.2.4

### 新功能

- **文件管理器全面升级**
  - 面包屑导航 + 键盘导航 + 文件搜索 + 多选操作
  - 远程文件复制/移动、状态栏、文件属性弹窗、符号链接支持
  - chmod 权限修改、书签收藏、限速控制、传输完成通知
  - 右键菜单增强（空白区域支持 + 显示隐藏文件切换）
  - 缩略图开关（关闭可节省内存并隐藏总览按钮）
  - 删除确认弹窗显示 rm 命令并提供复制按钮；批量上传冲突支持全部覆盖/全部跳过
- **内置编辑器格式化** — 一键格式化 JSON/XML/HTML/CSS
- **终端字体增强** — 新增字体选项、字重控制、文字锐化
- **AI 对话框侧栏模式** — 可切换为侧边栏，液态玻璃 UI 风格，Markdown 渲染增强
- **Shell Hook 回退模式** — 无 Shell Hook 时，鼠标点击依然可定位光标、拖拽依然可选中编辑
- **服务器信息紧凑卡片** — 工具栏图标化、AI bar 动态占位提示

### 问题修复

- 多个文件管理相关细节修复（拖拽上传防抖、路径重复拼接、UI 遮挡等）

---

## v0.2.3

### 新功能

- **Linux 平台支持** — 新增 Linux x64 / arm64 CI 构建（已测试 Ubuntu 24.04），发布 `.deb` / `.AppImage` / `.rpm` 包
- **README 下载入口更新** — 新增 Linux 平台下载链接和安装说明

---

## v0.2.2

### 新功能

- **OSC 序列全面增强**
  - OSC 52 剪贴板穿透（支持远程程序向本地剪贴板写入）
  - OSC 8 超链接（终端内可点击 URL）
  - OSC 133 语义提示符拦截
  - 图片显示协议支持
  - Unicode 11 字符宽度更新
- **Shell Hook 注入**
  - 点击移动光标（基于 OSC 7768 语义提示符，支持精确定位）
  - 命令区拖拽选中编辑（删除/替换/剪切/复制）
- **Linux UI 完善** — 多轮适配 GTK CSD/圆角/透明窗口，修复顶部透明条、下拉框主题化等问题

---

## v0.2.1

### 新功能

- **本地终端 IPC Channel** — 替代 WebSocket，本地会话连接延迟更低
- **SSH 代理支持** — SOCKS5 / HTTP CONNECT 代理，JumpServer 可独立配置代理
- **窗口置顶按钮** — 快速将当前窗口固定在最前
- **Chrome 风格标签切换快捷键** — Ctrl/Cmd 1-9 直接跳转对应标签
- **自定义设备名 + 远程设备别名** — 局域网共享时可自定义显示名称
- **可配置代理模式** — 本地终端与远程终端可分别配置连接方式

### 问题修复

- **开发版与安装版单实例冲突** — 修复使用相同 identifier 导致无法同时运行的问题

---

## v0.2.0

### 架构迁移

- **纯 Rust 进程内后端** — 从 Go sidecar 架构迁移至 Rust in-process，消除外部进程管理和 IPC 开销
- 后端基于 Axum + Tokio，支持 WebSocket 二进制协议
- 跨平台 PTY：统一抽象 Unix PTY、Windows ConPTY、WSL、SSH
- 会话状态机：Created → Running → Draining（环形缓冲区）→ Closed，支持无缝重连
- SFTP 自适应流水线：基于 RTT 动态调整窗口（2→64），实现高吞吐传输
