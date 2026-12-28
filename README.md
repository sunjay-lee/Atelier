<img src="plugins/atelier/assets/atelier.png" alt="Atelier" width="80" align="right">

# Atelier 0.7.2

[下载 0.7.2 账号插件 ZIP](releases/v0.7.2/Atelier-Account-0.7.2.zip?raw=1) · [校验清单](releases/v0.7.2/SHA256SUMS) · [发布说明](https://github.com/sunjay-lee/Atelier/releases/tag/v0.7.2) · [升级与使用](#安装) · [运行说明](docs/account-runtime.md)

在能加载账号插件的 Codex 中，新开任意项目，选择 **@Atelier**。需要处理文件时，助手会在宿主允许的范围内获取并校验本地工具。普通 Chat 直接使用它自身的图像能力。

**用对话创作和修改图片。** 说清要改的对象，或在副本上随手圈一下。换风格时延续已经确认的内容，想回退时只恢复需要的部分。

Atelier is a conversational art direction and image editing skill for multimodal AI hosts. It includes an optional offline compositor, revision history and original-file recovery.

[浏览艺术目录](plugins/atelier-chat/skills/studio/references/index.md) · [使用示例](docs/interaction.md) · [命令参考](plugins/atelier/skills/atelier/references/workflow.md) · [开发与构建](docs/development.md) · [MITNC-1.0](LICENSE)

## 从一句话开始

“没定方向，给我几个有区别的思路”会先得到 2～3 个选择和一项推荐。“风格你定，直接画”则直接创作。指明风格才查名称，普通题材不自动带入流派。调整时只更新点名的对象与属性，AI 的建议要经过用户确认才作为要求沿用。

> 画一幅横向插画。清晨的港口有两座灯塔，近处漂着一只橘色浮标。不加文字。

> 把浮标去掉，补成一片水面，保留两座灯塔。

> 沿用刚才的无人水面，把画面换成木刻和水墨混合的质感。

> 把换风格前的那版原尺寸图片发给我，当前版保留。

可以用口述、框、圆、任意轮廓或多处不同颜色的标记指示范围。不要求先学图层命令。适用于绘画、插画、摄影感创作、角色、场景、静物、系列图、图标、排版和其他图像创作。

## 艺术方向与四项选择

[120 个艺术方向](plugins/atelier-chat/skills/studio/references/index.md)分 10 组，包括艺术运动、地域传统、审美观念和视觉技法。每个方向有中英文名称、创作观察、研究问题与作品或背景资料链接。另有 [14 类媒介与实践](plugins/atelier-chat/skills/studio/references/practices.md)。可以点名、混合、自定，或交给 AI 选择。

[色彩、构图、光影、情绪](plugins/atelier-chat/skills/studio/references/axes.md)分别管理，各提供 16 个参考词。可以只说一项，也可以完全用自己的话描述。

> 用青绿山水和新地形摄影的视角画一座水库。保持低饱和，水平展开，光线柔和，气氛克制。画面无文字。

> 只改成右侧逆光，其他三项沿用。把初稿的光影选择也留着。

完整版按画板、版本记录这几项。用户可以要求“只参考第一版的光影，保持现在的构图”。记录用于指导下一轮实际改图。聊天版依据当前会话中的可见版本执行。

## 安装

**手动导入过 0.7.1 的用户需更新一次账号插件。** 账号插件和运行包都已升至 0.7.2。新版优先使用 Codex 自带的 Node.js，其次查找受支持的系统安装，最后才使用便携版。首次使用新运行包时按版本单独缓存，旧的 0.7.0 缓存保留，无需清理。

1. 保留旧工程和旧安装包。下载本页的 **Atelier-Account-0.7.2.zip**，保持 ZIP 原样。
2. 在 ChatGPT 网页的「插件」里打开现有 Atelier。手动上传的版本有「上传新版本」时，选择这份 ZIP。首次导入时用「添加 ZIP 文件」。来源托管的插件按原来源更新。入口和权限取决于账号及工作区，详见 [OpenAI 插件帮助](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt)。请避免同时启用多个同名副本。
3. 在能选择该插件的新 Codex 对话中输入「@Atelier 自检当前版本，分别告诉我运行包和 Node 的来源，精确查询水墨与木刻，先不画」。确认运行包版本为 0.7.2、离线渲染可用，查询命中两种媒介。看到 `source=download` 和 `nodeSource=codex` 同时出现，表示本次下载了 Atelier 运行包，Node 来自 Codex。

账号 ZIP 同时提供 Codex 的按需执行说明和普通 Chat 的原生工作流。无需逐机运行安装器、注册 npm、设置 MCP 或进入专门的画室项目。Windows 与 Linux 仍须有受支持的执行环境，冷启动需要网络和写入缓存的权限。首次请求可能触发宿主审批。新云端容器可能需要重新下载。

账号是否会在另一个客户端、工作区或云端任务中提供此插件，由平台决定。个人导入生成的是独立副本，GitHub 后续更新不会直接改变已导入的版本。若宿主没有提供插件或禁止运行命令，技能不能自行加载或越过限制。详细的执行条件、缓存、隐私和离线行为见 [运行说明](docs/account-runtime.md)。

### 可选的其他入口

- 能使用账号插件时，不需要其他入口。离线部署者可使用 [本机包](tools/local/README.md)。开发者可构建 [npm 包](docs/npm.md) 或使用独立 Skill、完整版插件、纯聊天版和单文件指南。构建方式见 [开发文档](docs/development.md)。
- 仅使用本地市场的 Codex CLI 可运行 `codex plugin marketplace add sunjay-lee/Atelier --ref v0.7.2` 和 `codex plugin add atelier@atelier-tools`。该来源包含完整随包脚本，作用于配置它的执行环境。

**从固定的旧版本升级**　若先前用旧标签或试用分支添加过本仓库，直接再添加新标签可能提示市场来源冲突。先用 `codex plugin marketplace list --json` 核实 `atelier-tools` 确实指向 `https://github.com/sunjay-lee/Atelier.git`。仅在这种情况下使用下面的命令移除旧市场登记、注册新标签并重新启用插件。手动导入 ZIP 或复制独立 Skill 的用户无需执行这些命令。

```sh
codex plugin marketplace remove atelier-tools
codex plugin marketplace add sunjay-lee/Atelier --ref v0.7.2
codex plugin add atelier@atelier-tools
codex plugin list
```

确认本地市场的 `atelier@atelier-tools` 已启用且运行包为 `0.7.2` 后，在新对话中试问“目前有几个独立艺术方向？请单独列出光影参考”。

## 工作方式

- **艺术指导**　从各方向关心的问题和制作方法出发，不为题材绑定固定图形、隐喻或配色。
- **生成与修改**　宿主负责理解图像、生成和补绘。完整版自带的 Node.js 工具负责处理文件与像素，运行时无需下载模型、启动常驻服务、安装 npm 包或配置另一套生图密钥。宿主的图像功能可能有自己的费用和额度。
- **分层与定位**　可以从一开始分开制作主体、背景和文字。单张照片导入后先是一层。原图中被遮住的部分需要补绘。批注只用来定位，合成使用干净原图。
- **范围与版本**　严格蒙版和对象移动分别审计。前者检查蒙版外的 RGBA 像素，后者检查对象新旧位置并集之外的像素。只有实际执行并通过校验时才可报告零变化。参考图的版本校验能识别错用旧工程，语义是否正确仍要看成图。
- **原图与成图**　可读取的原件可按原字节保留，后续版本另存。完整版支持 PNG、分层 SVG、栅格 PDF、透明图层和可编辑 JSON 工程。原生图片卡片、独立下载文件和长期云端备份具有不同的可用性。平台没有交付原始字节时，及时使用原生保存功能。

## 隐私与限制

随包合成工具在运行环境内处理素材，不自带外部上传服务。使用宿主的图像能力仍受相应平台的数据政策约束。可编辑工程可能包含初版原图、历史图层和修改说明。要公开作品时，先确认交付的文件及其元数据适合分享。

支持 Node.js 18.18+，推荐使用仍在维护的 LTS。命令行内置少量中文快捷表达，复杂口述由宿主翻译成修改方案。没有图片工具的宿主无法仅靠这套脚本生成摄影或绘画内容。聊天版没有独立执行环境，无法保证像素级保护或跨会话文件保留。

## 授权

Atelier 原创部分采用 [MIT + NO CLAUDE License（MITNC-1.0）](LICENSE)，[上游版本](https://github.com/the-shop/mitnc/tree/v1.0)。本版本沿用原许可。符合授权条件的独立用户可按条款使用、修改、分发和商用。第 2 条对 Anthropic 等定义的排除方及转授设有限制。该协议不符合 [OSI 开源定义](https://opensource.org/osd) 中的无歧视要求。请以许可全文为准。

第三方字体、渲染器和解码器保留[各自的许可](THIRD_PARTY_NOTICES.md)。项目许可不替代输入素材、模型服务或输出图像的权利判断。
