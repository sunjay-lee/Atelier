# 构建与验证

源码在 `main` 维护，正式版用 Git 标签固定。要复现本次发布，请检出 `v0.7.2`。独立的 [downloads](https://github.com/sunjay-lee/Atelier/tree/downloads) 分支按版本归档下载文件和校验清单。主线持续集成在 Windows 和 Linux 上运行测试，不会更新账号里的插件。

从仓库根目录运行。使用已维护的 Node.js LTS、npm 与 Python 3.10 或更高版本。运行插件里的合成工具只需 Node.js 18.18 以上。构建与测试默认用 `python3`，Windows 用 `python`，也可以设置 `PYTHON` 指向解释器。普通聊天版不含执行代码。

```sh
npm ci --ignore-scripts
npm run doctor
npm run verify:vendor
npm run check:catalog
npm test
npm run build
```

- `npm ci` 只安装开发依赖。测试会在系统临时目录生成三画板、25 层的坐标与透明度样张，以及旧格式的纯数据容器，结束时移除本次生成的临时目录。不需要用户图片、模型权重或密钥。
- 只跑一组时可用 `npm test -- continuity mark`。传入的是测试文件名中的关键字。
- `npm run build` 在 `dist/` 生成 Skill、完整版插件、聊天版插件、单文件参考指南与 `SHA256SUMS`。同一环境下重复构建应得到相同字节。若同名文件内容不同，先移走原有产物。ZIP 压缩实现可能随 Python 与 zlib 版本变化。
- 从[安装说明](../README.md#安装)下载安装包与对应的校验清单，或在本地构建。下载全部文件后，在清单所在目录执行 `sha256sum -c SHA256SUMS`。macOS 使用 `shasum -a 256 -c SHA256SUMS`。只下载了单个文件时，可用 `sha256sum 文件名` 或 Windows 的 `Get-FileHash -Algorithm SHA256 文件名` 对照清单中的同名条目。

## 0.7.2 账号版构建与验证

`npm run build:account` 单独生成给用户导入的轻量 ZIP。本次账号插件和运行包均使用根清单中的 0.7.2。仅改账号元数据时可用 package.json 中的 `atelierAccountVersion` 升级账号包。升级运行包时同步更新或移除此字段，让账号包版本跟随运行包。`npm run build:runtime` 重建运行包。`npm run build:npm` 生成可选离线包，默认禁止发布。独立的 `npm run build:local` 供需要离线部署的管理员使用。版本相同、内容不同的旧产物请移到其他目录保存。

运行包的输入明确列在 `tools/portable.mjs` 中。它不包含 SKILL.md，因此可把所在的 Git 提交固定到账号插件中而不造成循环依赖。归档内只有常规文件。不同平台的压缩字节可能不同，运行时校验的是下载版本的精确摘要，测试还对照重建后的全部成员字节。

1. 升版时同步修改根清单、锁文件、两个插件清单、CLI 及技能说明。用 `npm run build:runtime` 构建，把经审核的 tar.gz 保存到新版本的 `releases/v<版本>/`，先提交运行包。保留旧版地址。
2. 用 `node tools/portable.mjs pin <运行包所在的完整提交SHA>` 生成两套启动命令。检查仓库、文件路径与摘要。命令块的源文件是 `tools/portable/boot.sh` 与 `boot.ps1`。账号 ZIP 不要求平台提供脚本目录。
3. 用 `npm run build:account` 构建，运行 `npm test`，再按下文验证两种启动方式。确认下载、自检、版本、目录与内容后发布[账号包、运行包和 SHA256SUMS](../releases/v0.7.2/)。
4. 手动导入过 0.7.1 的目标账号需更新一次插件，在新会话核实按需执行。新版本保留 0.7.0 运行包缓存。

### 验证账号启动命令

两种测试都从账号 ZIP 读取实际命令，使用独立缓存，先在空项目中联网冷启动，再切换到另一个空项目离线复用。Windows 需要 PowerShell 7（`pwsh`）和位于本地盘的临时目录。脚本不上传产物。

- `python tools/portable/smoke.py` 设置 `ATELIER_PORTABLE_NODE=1` 强制使用便携版，要求 `nodeSource` 依次为 `portable-download` 和 `portable-cache`。
- `python tools/portable/smoke.py --host` 清除强制选项，要求两次 `nodeSource` 都为 `codex`。只有系统 Node.js 的环境无法通过此项。

两种测试都要求运行包的 `source` 依次为 `download`、`cache`，核对版本、摘要、两次的执行路径和“水墨 × 木刻”的精确查询结果。字段与 Windows 两种目录布局见[运行说明](account-runtime.md)。

[GitHub Actions 工作流](../.github/workflows/local-runtime.yml) 在 GitHub 托管的 Windows 和 Ubuntu 执行器上将真实 Node.js 复制到模拟的 Codex 用户目录，运行 `--host` 检查。它不运行 Windows 桌面客户端，也不验证个人账号安装或跨设备同步。

## 其他回归验证

先用隔离的 v0.5.0 测试基线。新版重点可运行 `npm test -- decisions intent trial`，随后跑全量测试。通过 `ATELIER_SKILL` 指向解包或缓存中的 `skills/atelier` 路径复核 CLI。打包和清单测试仍针对当前源码。验证升级时使用仅含合成样例的临时 HOME、CODEX_HOME 和独立本地插件市场。先保持插件标识升级，再切回旧包。不要在真实账号上做自动卸载试验。

单元测试里的色片、裁片和预设回图只验证本地逻辑。真实生图试验另外记录同一来源图、用户指令、可观测的提示词与参考、工具暴露的模型版本、保留到的原始字节和各版 SHA-256。未观测到的字段留空。将原生回图与合成结果分开测量。不要以单次随机生成效果推断模型优劣。不能通过命令行测试证明账号安装、手机端下载、图库或长期保存。

## 可选的官方清单校验

在单独的 Python 虚拟环境安装 `jsonschema`，再执行下列命令。校验程序只下载公开的 [Agent Plugins 1.0.0 Schema](https://agent-plugins.org/schemas/1.0.0/plugin.schema.json)，比对固定的 SHA-256 后在本机检查两份清单。也可在离线时传入预先保存的文件。清单有效只说明结构符合规范，不能代替客户端测试。

```sh
python3 -m pip install jsonschema==4.26.0
npm run check:schema
# Or supply a checked local copy
python3 tools/check-schema.py path/to/plugin.schema.json
```

## 修改艺术参考资料

编辑[完整版参考目录](../plugins/atelier/skills/atelier/references/)的 JSON 源文件。原有基础方向保存在 `movements.json`，新增分组在 `directions/`。方向条目使用稳定的 `id`、中英文名称、类别或年代、检索词、观察、研究、问题及出处。别名放入 `aliases`，避免同一方向通过不同译名重复计数。给背景资料标清来源，避免照抄原著或上传他人图片。新增组时在 [catalog.cjs](../plugins/atelier/skills/atelier/scripts/catalog.cjs) 中注册，并核对安装包清单。

`practices.json` 管理媒介与实践，`axes.json` 按色彩、构图、光影和情绪分别管理。单独添加参考词不会新增一个艺术方向。描述应允许自由诠释，避免把题材、象征、情绪或特定色彩做成固定搭配。

```sh
npm run catalog
npm run check:catalog
npm test -- catalog chat-plugin director continuity
```

`npm run catalog` 生成完整版的目录和仅含名称、标识及别名的 `names.json`，以及[聊天版参考](../plugins/atelier-chat/skills/studio/references/)。把生成物与源码一起保留。构建时会再次检查资料是否一致。有意改变目录数量时，同步更新插件说明、文档与测试。离线检查覆盖结构、链接格式、唯一性、检索与版本行为。发布前另行人工复核资料是否支持具体观察，外部链接可能变动。

## 技术结构

| 位置 | 职责 |
| --- | --- |
| [marketplace.json](../.agents/plugins/marketplace.json) | 仓库级 Codex 插件入口 |
| [plugins/atelier](../plugins/atelier) | 完整插件及可单独安装的 Skill |
| [plugins/atelier-chat](../plugins/atelier-chat) | 聊天版说明、艺术资料和图标 |
| [scripts](../plugins/atelier/skills/atelier/scripts) | 文件校验、画板与图层、版本、定位、合成、渲染与导出 |
| [tools](../tools) | 仅供开发者使用的打包、测试和溯源程序 |

项目中的路径、文字、说明和图像按数据处理。读取历史 HTML 时只解析指定的 JSON 数据块。渲染工具不加载外部图片地址。引用本地图片时由操作者显式提供文件。参见 [命令与数据格式](../plugins/atelier/skills/atelier/references/workflow.md)。

## 第三方文件

`npm run verify:vendor` 将打包的渲染器与 WebP 解码器逐字节对照 `package-lock.json` 固定版本。修改依赖后一起检查许可证、来源与 [第三方声明](../THIRD_PARTY_NOTICES.md)。第三方文件保持原始字节，不交给代码格式化工具。

无需重新生成即可使用仓库附带的字体。如需复现子集，在单独的检出目录准备 Noto Sans CJK 2.004 的 Regular、Bold 与 Noto Serif CJK 2.003 的 Regular 三个 TTC 文件，SC 字面为索引 2。可用环境变量 `ATELIER_NOTO_DIR` 指定目录，默认目录为 `/usr/share/fonts/opentype/noto`。

```sh
python3 -m pip install fonttools==4.61.1
python3 tools/build-fonts.py
```

如对外分发，保留完整许可、版权声明和来源。请勿将用户图像、工程、私密链接、测试日志、个人配置或账号凭据加入仓库。
