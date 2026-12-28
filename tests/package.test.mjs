import { python } from '../tools/python.mjs';
import { fixture } from './support.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  mkdirSync,
  statSync,
  readdirSync,
} from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join, resolve, sep as pathSeparator } from 'node:path';
import { createHash } from 'node:crypto';
const home = mkdtempSync(resolve(fixture('logs/isolated-home-')));
const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: join(home, '.codex') };
const node = process.execPath;
const skill = resolve('plugins/atelier/skills/atelier'),
  install = join(skill, 'scripts/install.cjs');
const run = (script, ...args) =>
  JSON.parse(execFileSync(node, [script, ...args], { env, cwd: home, stdio: 'pipe', encoding: 'utf8' }));
const fail = (script, ...args) => {
  const p = spawnSync(node, [script, ...args], { env, cwd: home, encoding: 'utf8' });
  assert.notEqual(p.status, 0);
  return p.stderr;
};
function digest(dir) {
  const hashes = {};
  function walk(folder) {
    for (const x of readdirSync(join(dir, folder), { withFileTypes: true })) {
      assert.ok(!x.isSymbolicLink());
      const name = join(folder, x.name);
      if (x.isDirectory()) walk(name);
      else
        hashes[name.split(pathSeparator).join('/')] = createHash('sha256')
          .update(readFileSync(join(dir, name)))
          .digest('hex');
    }
  }
  walk('');
  return hashes;
}
test('技能元数据、指引及许可齐全，无工作区、原作或私有模型依赖', () => {
  const doc = readFileSync(join(skill, 'SKILL.md'), 'utf8');
  assert.ok(doc.startsWith('---\nname: atelier\ndescription: Use when'));
  assert.ok(doc.includes('references/workflow.md'));
  const files = Object.keys(digest(skill));
  for (const rel of [
    'agents/openai.yaml',
    'references/movements.json',
    'references/practices.json',
    'scripts/vendor/NOTICE.txt',
    'scripts/install.cjs',
    'scripts/atelier.cjs',
  ])
    assert.ok(files.includes(rel), rel);
  for (const f of files) {
    assert.doesNotMatch(
      f,
      /node_modules|\.gguf|\.html|original|\.pyc|__pycache__|\.env|session|\.log|\.DS_Store/,
    );
    if (/\.(?:cjs|md|yaml|json)$/.test(f) && !f.includes('vendor/'))
      assert.doesNotMatch(
        readFileSync(join(skill, f), 'utf8'),
        /\/workspace\/|\/home\/agent\/|localhost:|[a-zA-Z0-9_-]{250}/,
      );
  }
});
test('安装器仅写入选定目录，预演、重复安装、完整性冲突与中文空格路径', () => {
  const loc = join(home, '.agents', 'skills', 'atelier');
  assert.equal(run(install, 'codex', '--dry-run').path, loc);
  assert.equal(existsSync(loc), false);
  assert.equal(run(install, 'codex').status, 'installed');
  assert.ok(existsSync(join(loc, 'SKILL.md')));
  assert.deepEqual(digest(loc), digest(skill));
  assert.equal(run(install, 'codex').status, 'unchanged');
  assert.equal(run(install, 'codex', '--check').ok, true);
  assert.match(fail(install, '--no-idea'), /codex|参数/);
  writeFileSync(join(loc, 'SKILL.md'), '我自己改的内容');
  assert.match(fail(install, 'codex'), /保留|覆盖|冲突/);
  assert.equal(readFileSync(join(loc, 'SKILL.md'), 'utf8'), '我自己改的内容');
  assert.match(fail(install, 'codex', '--check'), /不一致|保留|冲突/);
});
test('Codex 专用目录、Gemini CLI、Claude Code 和项目目录都能独立自检', () => {
  for (const [host, base] of [
    ['codex-home', '.codex'],
    ['gemini', '.gemini'],
    ['claude', '.claude'],
  ]) {
    const result = run(install, host);
    assert.equal(result.path, join(home, base, 'skills', 'atelier'));
    assert.deepEqual(digest(result.path), digest(skill));
    assert.equal(run(join(result.path, 'scripts/atelier.cjs'), 'doctor').ok, true);
  }
  const second = join(home, '另一份 空间');
  mkdirSync(second);
  const p = JSON.parse(
    execFileSync(node, [install, 'project'], { env, cwd: second, encoding: 'utf8', stdio: 'pipe' }),
  );
  assert.equal(p.path, join(second, '.agents/skills/atelier'));
  assert.deepEqual(digest(p.path), digest(skill));
});
test('全新解压的 ZIP 可独立运行，单根目录，可重现且没有额外文件', () => {
  const build = resolve('tools/build.mjs'),
    file = join(home, '测试 包.zip');
  const first = run(build, 'skill', file);
  assert.equal(first.archive, file);
  assert.ok(statSync(file).size < 10 * 1024 * 1024);
  const second = run(build, 'skill', join(home, '第二次.zip'));
  assert.equal(second.sha256, first.sha256);
  assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'), first.sha256);
  const unpack = join(home, '解压');
  execFileSync(python, ['-m', 'zipfile', '-e', file, unpack], { env, stdio: 'pipe' });
  assert.deepEqual(readdirSync(unpack), ['atelier']);
  const folder = join(unpack, 'atelier');
  assert.deepEqual(digest(folder), digest(skill));
  assert.equal(run(join(folder, 'scripts/atelier.cjs'), 'doctor').ok, true);
});
