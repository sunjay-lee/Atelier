# 账号入口与运行条件

在具备账号插件、文件及命令执行能力的 Codex 中，直接在当前项目选择 @Atelier。技能把启动步骤交给助手，用户无须执行命令。安装 ZIP 时不会运行脚本或注册后台进程。这种启动方式依赖当前模型读取并执行技能说明。宿主仍可要求授权。

手动导入过 0.7.1 的用户需要[更新一次账号插件](../README.md#安装)。旧插件指定的是 0.7.0 运行包。新版账号插件和运行包均为 0.7.2，首次启动使用新的缓存目录，保留 0.7.0 缓存。

## 启动过程

1. 若宿主提供完整的同版随包工具和合适的 Node.js，助手可直接执行 `doctor`。账号 ZIP 只带技能、参考资料、图标、清单与许可。只有账号说明时，助手按操作系统执行 `SKILL.md` 中的命令。
2. 首次启动从 raw.githubusercontent.com 下载固定 Git 提交中的运行包，约 5.5 MiB。核对技能内的 SHA-256 后才解压。后续启动优先读取同版缓存，仍会核对摘要。
3. 先查找 Codex 自带的 Node.js，再检查受支持的系统安装，均要求 18.18 或更高版本。均不可用时，在支持的 x64、ARM64 环境复用便携版缓存或从 nodejs.org 下载 Node.js 22.24.0。下载时核对压缩包和可执行文件，复用时再次核对可执行文件。不会改动系统 PATH、注册表、Codex 配置或项目依赖。
4. 启动命令核对运行包文件清单和内容，执行 `doctor`，检查版本、中文字体、离线渲染、风格目录和像素审计。校验失败即停止并保留冲突副本。检查来源后，可移走有问题的版本缓存，再从可信账号包重新获取。
5. 生成和补绘由宿主负责。严格圈选会保留蒙版、工程与报告。只有范围是 `mask` 且 `changed` 大于 0、`outside` 等于 0 时，才可报告这次局部编辑有实际效果且圈外未改变。

## 如何看自检结果

| 账号启动命令的字段 | 含义 |
| --- | --- |
| `source` | Atelier 运行包来自本次下载 `download` 或已有缓存 `cache`。 |
| `nodeSource` | Node.js 来自 Codex `codex`、系统安装 `system`、本次下载的便携版 `portable-download` 或便携版缓存 `portable-cache`。 |
| `nodePath` 与 `entry` | 实际执行的 Node.js 和 Atelier CLI 入口的绝对路径。 |

例如，`source=download` 与 `nodeSource=codex` 同时出现，表示本次只下载了 Atelier 运行包。直接运行随包工具的 `doctor` 时，可用路径确认所用副本，无法据此推断下载记录。

## 运行环境

**Windows**　需要 PowerShell 和系统 `tar.exe`。启动命令通过当前 PowerShell 所在位置、发布者匹配的 Codex Primary Runtime 应用包和用户目录 `~\.cache\codex-runtimes\codex-primary-runtime` 查找 Codex。每个位置依次检查 `dependencies\node\bin\node.exe` 和 `dependencies\bin\node.exe`。然后检查 Program Files 下的 Node.js。仅便携版需要允许执行已校验的 `.ps1` 文件。缓存默认位于本地应用数据目录下的 `Atelier\0.7.2`，可用本地盘符开头的绝对路径 `XDG_CACHE_HOME` 指定缓存根目录。无法创建目录时尝试用户临时目录。

**Linux / WSL**　需要 sh、curl、tar、gzip 和 GNU 基础工具。优先在 `~/.cache/codex-runtimes`、`/opt/codex/runtimes` 及 ChatGPT、Codex 的 `/usr/lib` 资源目录查找 Node.js，再检查 PATH 中受支持的绝对路径。跳过当前项目目录和 `node_modules`。便携版要求兼容官方二进制的系统，典型为 glibc Linux。缓存位于 `XDG_CACHE_HOME` 或 `~/.cache` 下的 `atelier/0.7.2`。无法创建目录时尝试 `/tmp/atelier-<用户 ID>-0.7.2`，权限为 0700。

**Codex 云端**　按实际系统选择启动方式。临时目录可被回收。新任务可能重新下载，工作区策略可能禁止网络、临时目录执行或要求审批。

**普通 Chat**　可按可见上下文创作、标注、补绘、保存和下载，不执行引导命令。无法只凭原生改图保证圈外像素、原始文件或工程历史可恢复。

只有会话能看到此插件时才会加载指引。项目无需包含技能或配置。不同账号、工作区、客户端和未启用插件的会话不保证可见。缓存不包含作品。项目文件不会随着账号插件同步，跨设备续作要让目标环境能访问对应的工程及素材。

## 验证范围

[GitHub Actions 工作流](../.github/workflows/local-runtime.yml) 在 GitHub 托管的 Windows 和 Ubuntu 执行器上，把真实的 Node.js 可执行文件复制到模拟的 Codex 用户目录，检查查找顺序，并单独检查便携版下载与离线复用。工作流不启动 Windows 桌面客户端，也不登录个人账号。插件可见性和跨设备启用状态需在目标环境核实。

## 离线与隐私

离线时可以告诉助手“这次只用已有缓存，不联网”。助手应在启动进程设置 `ATELIER_OFFLINE=1`。缺少运行包或 Node 时明确报错。此开关只限制 Atelier 引导下载。原生模型服务仍按宿主的网络与权限设置工作。

下载请求只获取固定的公开程序文件，正常网络请求会向下载站点暴露连接信息。不会把提示词、工程、图片、标注或账号凭据作为下载参数。发给宿主模型的素材按对应平台的规则处理。只在可信会话、可信来源及允许的策略下使用。自检失败时，无需降低系统安全策略。

[账号包、运行包和校验清单](../releases/v0.7.2/) · [构建和维护](development.md) · [可选 npm 包](npm.md)
