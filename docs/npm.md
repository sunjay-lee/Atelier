# Atelier 命令行运行包

在同一台电脑上需要独立使用 `atelier` 命令时，可以选择 npm 包。它包含合成工具、参考目录、中文字体、WASM、许可和第三方声明。运行时只需 Node.js 18.18 或更高版本，建议使用仍在维护的 LTS。图像生成由宿主提供。安装此包不会注册 Codex 技能、绑定账号或启动常驻服务。日常对话使用 [Atelier 账号插件](../README.md)，无需 npm。

## 本地构建与离线使用

在仓库根目录运行 `npm run build:npm`。构建器按清单复制文件，在临时目录使用 `npm pack --ignore-scripts --offline`，无需登录。仓库根包和默认生成的 `atelier-runtime` 都标记为 `private: true`，防止误发布。构建结果包含路径、版本和 SHA-256。输出同名但内容不同的文件时，用 `npm run build:npm -- --out-dir other-dist` 指定新目录。

以 0.7.2 为例，把生成的 TGZ 复制到目标电脑的空目录，在该目录运行以下命令。版本变化时替换文件名。

```sh
npm install --offline --ignore-scripts --no-audit --no-fund --no-save --package-lock=false ./atelier-runtime-0.7.2.tgz
node ./node_modules/atelier-runtime/scripts/atelier.cjs doctor
node ./node_modules/atelier-runtime/scripts/atelier.cjs styles "水墨 × 木刻" --exact
```

自检应显示本地脚本路径、包版本、`ok: true` 和 `render: "offline"`。也可以调用 `./node_modules/.bin/atelier`，Windows 使用 `.\node_modules\.bin\atelier.cmd`。宿主调用时保留作品目录作为工作目录，使用自检返回的绝对路径。

## 可选的公开发布

只有确实打算公开分发时才进行这一步。先核实 npm 用户或组织的命名空间、写权限、目标 registry、许可及版本。GitHub 组织名不会授予同名 npm 权限。同一个包名和版本发布后不能复用。

将示例中的 `your-scope` 换成有权使用的 npm scope。以下命令只打包并预演，作用域包名是 `@your-scope/atelier-runtime`。检查文件清单及公开范围。

```sh
npm run build:npm -- --scope "@your-scope"
npm publish ./dist/your-scope-atelier-runtime-0.7.2.tgz --access public --ignore-scripts --dry-run
```

确认公开发布后，维护者登录 npm 并完成双因素认证，再对同一 TGZ 执行去掉 `--dry-run` 的命令。直接发布需要账号启用 2FA，或使用符合包策略且允许绕过 2FA 的细粒度令牌。不要把令牌写进仓库。持续发布可在 npm 端配置受信任的发布者，使用 OIDC。该方式要求 Node.js 22.14.0 及以上和 npm CLI 11.5.1 及以上。仓库的本地构建脚本没有发布步骤。

官方说明见 [创建及发布作用域公开包](https://docs.npmjs.com/creating-and-publishing-scoped-public-packages/)、[npm publish](https://docs.npmjs.com/cli/v11/commands/npm-publish/) 和 [受信任发布](https://docs.npmjs.com/trusted-publishers/)。
