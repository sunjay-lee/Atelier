import { python } from '../tools/python.mjs';
import { parse } from 'yaml';
import { fixture } from './support.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, statSync, existsSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { execFileSync } from 'node:child_process';
const root = mkdtempSync(resolve(fixture('logs/webplugin-'))),
  builder = resolve('tools/build.mjs');
const cli = process.execPath;
const run = (command, args, options = {}) =>
  execFileSync(command, args, { encoding: 'utf8', stdio: 'pipe', ...options });
const packageFile = join(root, '安装测试.zip'),
  source = join(root, 'extracted');
function build() {
  if (existsSync(source)) return;
  assert.ok(existsSync(builder), '缺少 ChatGPT 插件构建入口');
  const { archive, sha256 } = JSON.parse(run(cli, [builder, 'plugin', packageFile]));
  assert.equal(archive, packageFile);
  const two = JSON.parse(run(cli, [builder, 'plugin', join(root, 'duplicate.zip')]));
  assert.equal(two.sha256, sha256);
  run(python, ['-m', 'zipfile', '-e', archive, source]);
}
test('在线插件 ZIP 包含 Agent Plugins 1.0 清单，目录唯一，无本机服务、外部上传和重复安装脚本', () => {
  build();
  const names = readdirSync(source).sort();
  assert.deepEqual(names, ['LICENSE', 'assets', 'plugin.json', 'skills']);
  const manifest = JSON.parse(readFileSync(join(source, 'plugin.json')));
  assert.equal(manifest.name, 'atelier');
  assert.equal(manifest.version, JSON.parse(readFileSync(resolve('package.json'))).version);
  const ui = manifest.extensions['com.openai'].interface;
  assert.equal(ui.category, 'Creativity');
  assert.ok(ui.shortDescription.length <= 30);
  assert.equal(ui.defaultPrompt.length, 3);
  assert.ok(ui.defaultPrompt.every((x) => x.length < 128 && !x.includes('@')));
  assert.equal(ui.developerName, manifest.author.name);
  assert.ok(statSync(join(source, ui.logo)).size > 500);
  assert.equal(readFileSync(join(source, ui.logo)).toString('hex', 0, 8), '89504e470d0a1a0a');
  const skill = join(source, 'skills/atelier');
  const metadata = parse(readFileSync(join(skill, 'agents/openai.yaml'), 'utf8'));
  assert.deepEqual(metadata.policy, { allow_implicit_invocation: true });
  assert.doesNotMatch(metadata.interface.default_prompt, /\$atelier/);
  assert.ok(!existsSync(join(skill, 'scripts/install.cjs')));
  const doc = readFileSync(join(skill, 'SKILL.md'), 'utf8');
  assert.ok(doc.includes('手机') && doc.includes('只用文字') && doc.includes('宿主'));
  assert.ok(doc.includes('未验证') || doc.includes('无法验证'));
  assert.doesNotMatch(doc, /\/workspace|localhost|python3? -m pip|API_KEY/);
  assert.ok(JSON.parse(run(cli, [join(skill, 'scripts/atelier.cjs'), 'doctor'], { cwd: root })).ok);
});
test('插件指引无需旧会话和本机服务，当前设备无需配置，清楚区分像素校验', () => {
  const prompt = readFileSync(resolve('plugins/atelier/skills/atelier/SKILL.md'), 'utf8');
  assert.ok(prompt.length < 12500);
  assert.match(prompt, /文字|口述/);
  assert.match(prompt, /重绘|局部/);
  assert.match(prompt, /框/);
  assert.match(prompt, /像素/);
  assert.match(prompt, /媒介/);
  assert.doesNotMatch(prompt, /\/workspace|localhost|API_KEY/);
});
test('技能的目录、分组与四项参考数据在插件中完整一致，命令行能独立运行和读取旧格式测试文件', () => {
  build();
  const folder = join(source, 'skills/atelier');
  for (const file of [
    'index.md',
    'axes.json',
    'movements.json',
    'practices.json',
    'workflow.md',
    ...readdirSync(join(folder, 'references/directions')).map((name) => 'directions/' + name),
  ]) {
    const rel = join('references', file);
    assert.ok(
      readFileSync(join(folder, rel)).equals(readFileSync(join('plugins/atelier/skills/atelier', rel))),
    );
  }
  const result = JSON.parse(
    run(cli, [join(folder, 'scripts/atelier.cjs'), 'inspect', resolve(fixture('input/legacy.html'))], {
      cwd: root,
    }),
  );
  assert.equal(result.boards, 3);
  assert.equal(result.layers, 25);
});
