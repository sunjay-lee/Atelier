#!/usr/bin/env node
'use strict';
// Local-only, opt-in installation. Never replace an existing skill or run commands from attachments.
const path = require('node:path'),
  fs = require('node:fs'),
  os = require('node:os');
const { execFileSync } = require('node:child_process');
const src = path.resolve(__dirname, '..'),
  home = os.homedir();
const roots = {
  codex: path.join(home, '.agents'),
  'codex-home': process.env.CODEX_HOME || path.join(home, '.codex'),
  project: path.resolve('.agents'),
  gemini: path.join(home, '.gemini'),
  claude: path.join(home, '.claude'),
};
const usage = 'node atelier/scripts/install.cjs codex|codex-home|project|gemini|claude [--dry-run|--check]';
const copyList = [
  'SKILL.md',
  'LICENSE',
  'agents/openai.yaml',
  'assets/AtelierSans-Bold.otf',
  'assets/AtelierSans-Regular.otf',
  'assets/AtelierSerif-Regular.otf',
  'assets/coverage.txt',
  ...Object.values(require('./catalog.cjs').files).map((f) => 'references/' + f),
  'references/index.md',
  'references/names.json',
  'references/axes.json',
  'references/workflow.md',
  ...[
    'install',
    'service',
    'atelier',
    'archive',
    'continuity',
    'catalog',
    'decision',
    'core',
    'director',
    'language',
    'mark',
    'operations',
    'render',
    'studio',
  ].map((n) => 'scripts/' + n + '.cjs'),
  ...[
    'Apache-2.0',
    'MPL-2.0',
    'OFL-1.1',
    'NOTICE.txt',
    'libwebp-COPYING.txt',
    'resvg.cjs',
    'index_bg.wasm',
    'webp.mjs',
    'webp_dec.wasm',
  ].map((n) => 'scripts/vendor/' + n),
];
function regular(root, rel) {
  const file = path.join(root, rel);
  if (
    !fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() ||
    !fs.realpathSync(file).startsWith(fs.realpathSync(root) + path.sep)
  )
    throw Error('缺少文件或目录存在不安全引用。保留原目录。' + rel);
  return file;
}
function check(root) {
  for (const f of copyList) {
    const installed = fs.readFileSync(regular(root, f));
    if (!installed.equals(fs.readFileSync(regular(src, f))))
      throw Error('同名技能的内容不一致，已保留原版。为避免覆盖，请先检查 ' + root);
  }
}
function doctor(folder) {
  const tool = path.join(folder, 'scripts', 'atelier.cjs');
  const result = JSON.parse(
    execFileSync(process.execPath, [tool, 'doctor'], {
      encoding: 'utf8',
      stdio: 'pipe',
      timeout: 60000,
      windowsHide: true,
    }),
  );
  if (!result.ok) throw Error('自检未通过');
  return result;
}
function run(args) {
  const [target, mode] = args;
  if (!target || target === '--help')
    return { usage, scope: 'codex 指向个人 .agents，codex-home 使用 CODEX_HOME，project 只用于当前项目' };
  if (
    !Object.hasOwn(roots, target) ||
    args.length > 2 ||
    (mode && !['--dry-run', '--check'].includes(mode))
  )
    throw Error('请检查参数。' + usage);
  const parent = path.resolve(roots[target], 'skills'),
    dest = path.join(parent, 'atelier');
  const status = { ok: true, target, path: dest };
  if (mode === '--dry-run') return { ...status, status: 'dry-run', exists: fs.existsSync(dest) };
  const prior = fs.lstatSync(dest, { throwIfNoEntry: false });
  if (prior) {
    if (!prior.isDirectory()) throw Error('已有同名路径，为避免覆盖已保留');
    check(dest);
    return { ...status, status: mode === '--check' ? 'checked' : 'unchanged', selfTest: doctor(dest) };
  }
  if (mode === '--check') throw Error('尚未安装。' + dest);
  copyList.forEach((f) => regular(src, f));
  fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
  const stage = fs.mkdtempSync(path.join(parent, '.atelier-stage-'));
  for (const f of copyList) {
    const file = path.join(stage, f);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.copyFileSync(regular(src, f), file, fs.constants.COPYFILE_EXCL);
  }
  check(stage);
  const selfTest = doctor(stage);
  if (fs.lstatSync(dest, { throwIfNoEntry: false })) throw Error('目标路径冲突，已保留原目录');
  fs.renameSync(stage, dest);
  return { ...status, status: 'installed', selfTest };
}
if (require.main === module)
  try {
    console.log(JSON.stringify(run(process.argv.slice(2)), null, 2));
  } catch (e) {
    console.error(
      JSON.stringify({ ok: false, error: e.message, detail: e.stderr?.toString('utf8')?.slice(0, 500) }),
    );
    process.exitCode = 1;
  }
module.exports = { copyList };
