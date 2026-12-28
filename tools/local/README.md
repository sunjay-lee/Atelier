# Atelier Local · Windows、Linux 与 Codex 云端

Atelier Local 0.7.2 适用于需要预先部署本机工具或在离线环境中使用的用户。它使用独立入口 `$atelier-local`，包含圈选、版本管理和实际合成蒙版归档。安装本机包不会更新账号里的 @Atelier。手动导入过 0.7.1 的账号如需新版启动方式，请单独上传一次 `Atelier-Account-0.7.2.zip`。

## 在自己的电脑上

每台运行 Codex 的电脑或 WSL 环境分别安装一次。先安装 [Node.js LTS](https://nodejs.org/) 并确保 Codex 的执行环境也能运行 `node -v`。最低版本为 18.18。完整解压本包，保留目录结构。运行时不用 npm、Python、额外密钥或本机模型。

- Windows 可以双击 `Install-Windows.cmd`，也可以在解压目录运行下方命令。若使用 WSL 中的 Codex，请在 WSL 内按 Linux 方法安装。
- Linux 在解压目录执行 `sh install-linux.sh`。两种系统均可在解压目录使用下面的通用命令。

```sh
node install.cjs
node install.cjs --check
```

安装器只写入当前用户的 `.agents/skills/atelier-local`，不编辑全局配置。Windows 位于用户配置文件目录下，Linux 位于主目录下。它会核对随包清单、从实际安装路径执行自检并显示版本、脚本绝对路径及渲染状态。`ok` 为 true 且 `doctor.entry` 指向这份安装副本时，重新打开本机 Codex 对话，选择 **$atelier-local**，或者从技能列表选 **Atelier Local**。复制下面的话做一次实机确认。

> 用 $atelier-local 运行 doctor，告诉我版本、脚本路径和离线渲染是否正常，再精确查水墨和木刻，不要生图。

看到 `0.7.2`、`scopeAudit: true` 及两项媒介说明后即可试画。生图和补绘还需要当前宿主提供图像工具。直接执行本机工具时，以 `doctor.nodePath` 和 `doctor.entry` 确认所用路径。账号启动命令另有 `source` 和 `nodeSource` 两项来源信息。若自检成功但技能未出现在选择器中，请确认 Codex 和安装器使用同一个操作系统、用户主目录和工作模式，重启客户端再试。也可以直接让 Codex 用自检结果中的脚本绝对路径执行命令。

**升级与移除**　同内容重装不会重复复制。已有不同版本时安装器会保留原目录并报错。先将 `atelier-local` 移出技能目录保留为备份，再运行安装程序。移除时只移走这份 `atelier-local` 目录。请把创作工程存在自己的作品目录里。安装器不会自动删除作品。使用 `node install.cjs --dry-run` 可以预看路径。

## 在 Codex 云端

仅有云端说明页时，无法直接从该页面执行本机脚本。云端任务有 Node、文件执行能力且能取得完整包时，把解压目录保存在该任务可读的位置，然后执行以下命令。

```sh
node install.cjs --portable
```

无需写入用户目录，后续直接用返回的 `doctor.entry` 从作品目录执行。也可把解压后的包放在仓库的 `tools/atelier-local`，在可写仓库根运行 `node tools/atelier-local/install.cjs --project`，再执行相同命令并追加 `--check`。只写该项目的 `.agents/skills/atelier-local`。若项目目录只读，优先使用便携方式。新云任务需能取得同一份工具。保留在本地电脑的文件不会自动同步到新云任务。没有脚本执行能力的 Chat 仍可使用账号插件的说明与原生图片能力，无法凭说明验证圈外像素。

## 可选的本地插件入口

若更喜欢 @ 插件选择方式，且 Codex CLI 已支持本地市场，请选择这一方式替代用户级技能安装，避免重复发现。将解压文件夹放在固定位置并在其中运行。需要解压工具保留隐藏的 `.agents/plugins/marketplace.json`。

```sh
codex plugin marketplace add .
codex plugin add atelier-local@atelier-local-tools
codex plugin list --marketplace atelier-local-tools --json
```

在新的本机对话中选择 **Atelier Local**。此方式由 Codex 管理本地插件缓存，源目录变更后应重新安装并在新会话核对缓存中脚本的版本。无需向个人账号上传安装 ZIP。

## 可选的本地服务

安装结果的 `mcp` 给出 Node 与 `scripts/service.cjs` 的绝对路径，可填入支持 stdio MCP 的宿主。服务跟随宿主启动和退出，无网络端口，无需常驻。它只提供 `atelier_doctor` 和 `atelier_styles`。工程读写在实际文件所在环境由同一份技能的 CLI 完成。本包不会注册后台服务或改动现有 MCP 配置。

## 可复核的交付

每轮保存原始回图。完整图片用本轮 `delivery.file`，另存 `work.atelier.json` 和 `report.json`。要求圈外不变时用实际选区的 `mask.png` 核对 `scope=mask`、`changed>0`、`outside=0` 以及保护像素数。版本和原件恢复的详细用法见 `plugins/atelier-local/skills/atelier-local/references/workflow.md`。
