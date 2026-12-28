import { guideText, guideName } from '../tools/guide.mjs';
import catalog from '../plugins/atelier/skills/atelier/scripts/catalog.cjs';
import { python } from '../tools/python.mjs';
import { fixture } from './support.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, mkdtempSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
const root = mkdtempSync(resolve(fixture('logs/only-chat-'))),
  source = resolve('plugins/atelier-chat');
const run = (...args) => execFileSync(python, args, { encoding: 'utf8', stdio: 'pipe' });
const read = (p) => readFileSync(p, 'utf8');
const json = (p) => JSON.parse(read(p));
import { parse } from 'yaml';
const yaml = (p) => parse(read(p));
const skill = join(source, 'skills', 'studio');
test('独立安装，名称明确，不要求已有插件或外部服务', () => {
  assert.ok(existsSync(join(source, 'plugin.json')), '缺少面向 Chat 的插件');
  const m = json(join(source, 'plugin.json'));
  assert.equal(m.name, 'atelier-chat');
  assert.notEqual(m.name, json('plugins/atelier/plugin.json').name);
  assert.equal(m.extensions['com.openai'].interface.displayName, 'Atelier Chat');
  assert.equal(m.extensions['com.openai'].interface.category, 'Creativity');
  assert.deepEqual(Object.keys(m.extensions['com.openai']), ['interface']);
  assert.equal(m.extensions['com.openai'].interface.defaultPrompt.length, 3);
});
test('使用 CHAT 兼容声明，保留从普通聊天隐式使用的许可，不捆绑运行环境', () => {
  const meta = yaml(join(skill, 'agents', 'openai.yaml'));
  assert.deepEqual(meta.policy, { products: ['CHAT'], allow_implicit_invocation: true });
  assert.doesNotMatch(meta.interface.default_prompt, /\$atelier|Codex/);
  const contents = read(join(skill, 'SKILL.md'));
  assert.ok(contents.startsWith('---\nname: studio\ndescription: Use when'));
  assert.doesNotMatch(
    contents,
    /\.cjs|Node\.js|\/workspace|http:|API_KEY|\.html|localhost|工作目录|使用脚本/,
  );
  for (const term of ['原生图像', '口述', '有多', '笔色', '完整', '下载', '图库', '不承诺', '局部', '版本'])
    assert.ok(contents.includes(term), term);
  assert.deepEqual(readdirSync(skill).sort(), ['SKILL.md', 'agents', 'references']);
});
test('普通聊天版与完整版的 120 个艺术方向、14 类实践和四项参考一致', () => {
  const result = JSON.parse(
    execFileSync(process.execPath, ['tools/catalog.mjs', '--check'], { encoding: 'utf8' }),
  );
  assert.deepEqual(result, {
    directions: 120,
    practices: 14,
    axes: { color: 16, composition: 16, light: 16, mood: 16 },
    checked: true,
  });
  const index = read(join(skill, 'references/index.md'));
  for (const name of [
    '风格派',
    '梦核',
    '青绿山水',
    '新地形摄影',
    '低饱和',
    '逆光',
    '宁静',
    '多视点',
    '图标与独立素材',
  ])
    assert.ok(index.includes(name), name);
  for (const file of [join(skill, 'SKILL.md'), 'plugins/atelier/skills/atelier/SKILL.md']) {
    const doc = read(file);
    for (const term of ['references/index.md', '120', '14', '色彩', '构图', '光影', '情绪'])
      assert.ok(doc.includes(term), term);
  }
});
test('导入包只有文字和图标，不含用户图、脚本、模型或可执行文件', () => {
  const archive = join(root, 'Atelier Chat.zip');
  execFileSync(process.execPath, ['tools/build.mjs', 'chat', archive]);
  assert.ok(statSync(archive).size < 120000);
  const listing = run(
    '-c',
    'from zipfile import ZipFile;import sys; z=ZipFile(sys.argv[1]); assert not z.testzip();print("\\n".join(z.namelist()))',
    archive,
  )
    .trim()
    .split(/\r?\n/);
  assert.deepEqual(
    listing.sort(),
    [
      'LICENSE',
      'plugin.json',
      'assets/atelier.png',
      'skills/studio/SKILL.md',
      'skills/studio/agents/openai.yaml',
      ...[
        'index',
        'axes',
        'movements',
        'painting',
        'modern',
        'east-asia',
        'world',
        'animation',
        'digital',
        'internet',
        'photo',
        'design',
        'practices',
      ].map((g) => 'skills/studio/references/' + g + '.md'),
    ].sort(),
  );
  run('-m', 'zipfile', '-e', archive, join(root, 'extract'));
  for (const name of listing)
    assert.ok(readFileSync(join(root, 'extract', name)).equals(readFileSync(join(source, name))), name);
});

test('单文件指南无需本地路径，包含完整的参考资料和许可，能离线查阅', () => {
  const guide = guideText();
  assert.equal(guide, guideText());
  assert.equal(guideName, 'Atelier-Guide-' + json('package.json').version + '.txt');
  assert.doesNotMatch(guide, /references\/|\.md\)|\.cjs|\.html\)|\/workspace\/|---\nname:/);
  assert.match(guide, /不安装插件/);
  assert.ok(guide.endsWith(read('LICENSE').trim() + '\n'));
  for (const item of [...catalog.sections(), ...catalog.controls()]) {
    for (const value of [item.zh, item.en, item.note, item.study, item.url, item.question].filter(Boolean))
      assert.ok(guide.includes(value), item.zh);
  }
});
