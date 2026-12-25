<img src="plugins/atelier/assets/atelier.png" alt="Atelier" width="80" align="right">

# Atelier

**用对话创作和修改图片。** 说清要改的对象，或在副本上随手圈一下。换风格时延续已经确认的内容，想回退时只恢复需要的部分。

Atelier is a conversational art direction and image editing skill for multimodal AI hosts. It includes an optional offline compositor, revision history and original-file recovery.

[下载 v0.5.0](https://github.com/sunjay-lee/Atelier/releases/tag/v0.5.0) · [SHA256SUMS](https://raw.githubusercontent.com/sunjay-lee/Atelier/393c7c63d685b919c13a214c487dd7da091a3643/v0.5.0/SHA256SUMS) · [浏览艺术目录](plugins/atelier-chat/skills/studio/references/index.md) · [四轮试用](docs/interaction.md) · [命令参考](plugins/atelier/skills/atelier/references/workflow.md) · [开发与构建](docs/development.md) · [MITNC-1.0](LICENSE)

## 从一句话开始

> 画一幅横向插画。清晨的港口有两座灯塔，近处漂着一只橘色浮标。不加文字。

> 把浮标去掉，补成一片水面，保留两座灯塔。

> 沿用刚才的无人水面，把画面换成木刻和水墨混合的质感。

> 把换风格前的那版原尺寸图片发给我，当前版保留。

可以用口述、框、圆、任意轮廓或多处不同颜色的标记指示范围。不要求先学图层命令。适用于绘画、插画、摄影感创作、角色、场景、静物、系列图、图标、排版和其他图像创作。

## 艺术方向与四项选择

[120 个艺术方向](plugins/atelier-chat/skills/studio/references/index.md)分 10 组，包括艺术运动、地域传统、审美观念和视觉技法。每个方向有中英文名称、创作观察、研究问题与作品或背景资料链接。另有 [14 类媒介与实践](plugins/atelier-chat/skills/studio/references/practices.md)。可以点名、混合、自定，或交给 AI 选择。

[色彩、构图、光影、情绪](plugins/atelier-chat/skills/studio/references/axes.md)分别管理，各提供 16 个参考词。可以只说一项，也可以完全用自己的话描述。旧版仍可从 [v0.4.0](https://github.com/sunjay-lee/Atelier/releases/tag/v0.4.0) 下载。

> 用青绿山水和新地形摄影的视角画一座水库。保持低饱和，水平展开，光线柔和，气氛克制。画面无文字。

> 只改成右侧逆光，其他三项沿用。把初稿的光影选择也留着。

完整版按画板、版本记录这几项。用户可以要求“只参考第一版的光影，保持现在的构图”。记录用于指导下一轮实际改图。聊天版依据当前会话中的可见版本执行。

## 安装

按使用环境选一种。已安装旧版时，先确认当前对话调用的插件名和来源，避免同时启用多个同名副本。

| 使用场景 | 对应入口 | 包含的能力 |
| --- | --- | --- |
| Codex，或支持 Agent Plugins 且能执行随包工具的环境 | [完整版插件 ZIP](https://raw.githubusercontent.com/sunjay-lee/Atelier/393c7c63d685b919c13a214c487dd7da091a3643/v0.5.0/Atelier-Plugin-0.5.0.zip) 或下面的插件市场命令 | 艺术指导、宿主生图、工程分层、精确合成、版本和导出 |
| 普通 ChatGPT 聊天，账号支持个人插件导入时 | [Atelier Chat ZIP](https://raw.githubusercontent.com/sunjay-lee/Atelier/393c7c63d685b919c13a214c487dd7da091a3643/v0.5.0/Atelier-Chat-0.5.0.zip) | 纯文字技能和参考资料，使用聊天原生生图、编辑与下载能力 |
| 支持 Agent Skills 的工具 | [独立 Skill ZIP](https://raw.githubusercontent.com/sunjay-lee/Atelier/393c7c63d685b919c13a214c487dd7da091a3643/v0.5.0/Atelier-Skill-0.5.0.zip) | 完整 Skill，含可选的本地安装器和离线工具 |

### Codex 插件市场

支持插件市场命令的 Codex CLI 可直接从此仓库安装。

```sh
codex plugin marketplace add sunjay-lee/Atelier --ref v0.5.0
codex plugin add atelier@atelier-tools
codex plugin list
```

也可在仓库根目录用 `codex plugin marketplace add .` 添加本地来源。启用后开一个新对话，选择 Atelier 或直接描述想做的图。安装到某个 Codex 环境只影响该环境。市场只列出完整版，以免普通聊天版重复触发。

**从固定的旧版本升级**　若先前用 `--ref v0.4.0` 添加过本仓库，直接再添加新标签可能提示市场来源冲突。先用 `codex plugin marketplace list --json` 核实 `atelier-tools` 确实指向 `https://github.com/sunjay-lee/Atelier.git`。仅在这种情况下使用下面的命令移除旧市场登记、注册新标签并重新启用插件。手动导入 ZIP 或复制独立 Skill 的用户无需执行这些命令。

```sh
codex plugin marketplace remove atelier-tools
codex plugin marketplace add sunjay-lee/Atelier --ref v0.5.0
codex plugin add atelier@atelier-tools
codex plugin list
```

看到已启用的 `atelier@atelier-tools` 版本为 `0.5.0` 后，在新对话中试问“目前有几个独立艺术方向？请单独列出光影参考”。

### ChatGPT 网页与手机

在 ChatGPT 网页的「插件」中，如果有「添加 ZIP 文件」，导入上表中对应的**插件 ZIP**。已有手动上传的同名插件时，进入插件详情查看是否提供「上传新版本」。导入后在新对话选择对应插件。GitHub 自动生成的源码包不能当作插件 ZIP 导入。

个人插件导入的是副本，GitHub 发布不会自动更新副本。可用入口取决于账号、工作区、客户端和对话模式。手机上是否能看到插件、生成结果能否自动进入图库，都由平台决定。详见 [ChatGPT 插件说明](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt) 和 [Codex 插件打包文档](https://developers.openai.com/plugins/build/plugins)。

### 没有插件入口时

可下载[单文件创作指南 TXT](https://raw.githubusercontent.com/sunjay-lee/Atelier/393c7c63d685b919c13a214c487dd7da091a3643/v0.5.0/Atelier-Guide-0.5.0.txt)。在支持文件的项目里添加这份资料，或直接附在对话中。它包含聊天版的工作方法、120 个艺术方向、14 类实践和四项参考。若在网页上直接看到文本，可用浏览器的保存功能保留为 TXT。

> 请参考项目里的 Atelier 指南，比较侘寂和新地形摄影。只讨论创作思路，先不用画。

这份资料不安装插件。项目外的新对话不一定能读取它，实际生图与改图依赖平台能力。

### 独立 Skill

解压后在包含 `atelier/` 的目录执行。也可直接复制 [完整 Skill 目录](plugins/atelier/skills/atelier/) 到宿主指定的技能目录。

```sh
node atelier/scripts/install.cjs codex --dry-run
node atelier/scripts/install.cjs codex
node atelier/scripts/install.cjs codex --check
```

默认示例的目标是用户目录下的 `.agents/skills/atelier`。将 `codex` 换为 `project` 只装到当前项目，`codex-home` 安装到 `CODEX_HOME/skills`，另有 `gemini` 和 `claude` 目录选项。安装器会保留内容不同的现有版本。升级前请备份并移走旧目录。其他宿主是否能执行技能、调用图片工具，取决于其实际支持情况与适用许可。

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

Atelier 原创部分采用 [MIT + NO CLAUDE License（MITNC-1.0）](LICENSE)，[上游版本](https://github.com/the-shop/mitnc/tree/v1.0)。采用此协议公开源码。符合授权条件的独立用户可按条款使用、修改、分发和商用。第 2 条对 Anthropic 等定义的排除方及转授设有限制。该协议不符合 [OSI 开源定义](https://opensource.org/osd) 中的无歧视要求。请以许可全文为准。

第三方字体、渲染器和解码器保留[各自的许可](THIRD_PARTY_NOTICES.md)。项目许可不替代输入素材、模型服务或输出图像的权利判断。
