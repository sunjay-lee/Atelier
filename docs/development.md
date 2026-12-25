# 构建与验证

从仓库根目录运行。使用已维护的 Node.js LTS、npm 与 Python 3.10 或更高版本。运行插件里的合成工具只需 Node.js 18.18 以上。构建与测试默认用 `python3`，Windows 用 `python`，也可以设置 `PYTHON` 指向解释器。普通聊天版不含执行代码。

```sh
npm ci --ignore-scripts
npm run doctor
npm run verify:vendor
npm test
npm run build
```

- `npm ci` 只安装开发依赖。测试会在系统临时目录生成三画板、25 层的坐标与透明度样张，以及旧格式的纯数据容器，结束时移除本次生成的临时目录。不需要用户图片、模型权重或密钥。
- 只跑一组时可用 `npm test -- continuity mark`。传入的是测试文件名中的关键字。
- `npm run build` 在 `dist/` 生成 Skill、完整版插件、聊天版插件与 `SHA256SUMS`。同一环境下重复构建应得到相同字节。若同名文件内容不同，先移走原有产物。ZIP 压缩实现可能随 Python 与 zlib 版本变化。
- 下载 Release 资产后，可在下载目录执行 `sha256sum -c SHA256SUMS`。macOS 使用 `shasum -a 256 -c SHA256SUMS`。Windows 可用 `Get-FileHash -Algorithm SHA256 文件名` 逐一比对。

## 可选的官方清单校验

在单独的 Python 虚拟环境安装 `jsonschema`，再执行下列命令。校验程序只下载公开的 [Agent Plugins 1.0.0 Schema](https://agent-plugins.org/schemas/1.0.0/plugin.schema.json)，比对固定的 SHA-256 后在本机检查两份清单。也可在离线时传入预先保存的文件。清单有效只说明结构符合规范，不能代替客户端测试。

```sh
python3 -m pip install jsonschema==4.26.0
npm run check:schema
# Or supply a checked local copy
python3 tools/check-schema.py path/to/plugin.schema.json
```

## 修改艺术参考资料

完整版的 [流派](../plugins/atelier/skills/atelier/references/movements.json) 和 [媒介](../plugins/atelier/skills/atelier/references/practices.json) 分开管理。流派记录作品、出处、观察和可继续研究的问题。媒介记录制作方法和感知经验。中文名、英文名和检索词可以并存。示例用于分析，避免把象征、情绪或特定色彩做成固定搭配。

同步更新 [聊天版参考](../plugins/atelier-chat/skills/studio/references/) 中的信息并运行 `npm test -- chat-plugin director continuity`。有意改变目录数量时，更新清单、文档与断言。发布前确认两个版本的说明没有承诺未经实测的能力。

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
