import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  readdirSync,
  copyFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { parse } from 'yaml';
import { account, accountVersion, archived, checkPin, runtime, instructions } from '../tools/portable.mjs';
import { python } from '../tools/python.mjs';
import { version } from '../tools/build.mjs';

function isolated(t) {
  const base = mkdtempSync(join(tmpdir(), 'Atelier 临时-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  return base;
}
function files(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: false }).sort();
}
test('账号插件不需要随包脚本、安装器、MCP 或项目配置，固定两种启动命令', (t) => {
  const base = isolated(t);
  const pkg = account(join(base, 'account.zip'));
  assert.ok(pkg.bytes < 200000);
  const dest = join(base, 'account');
  execFileSync(python, ['-m', 'zipfile', '-e', pkg.archive, dest]);
  const manifest = JSON.parse(readFileSync(join(dest, 'plugin.json')));
  assert.equal(manifest.version, accountVersion);
  assert.equal(pkg.version, accountVersion);
  const meta = parse(readFileSync(join(dest, 'skills/atelier/agents/openai.yaml'), 'utf8'));
  assert.equal(meta.interface.display_name, 'Atelier');
  assert.equal(meta.interface.display_name, manifest.extensions['com.openai'].interface.displayName);
  assert.equal(manifest.name, 'atelier');
  const all = files(dest);
  assert.ok(!all.some((path) => /\.cjs|\.wasm|\.ps1|\.sh$|\.toml|mcp\.json|\.otf/.test(path)));
  const body = readFileSync(join(dest, 'skills/atelier/SKILL.md'), 'utf8');
  const { ref, sha256 } = checkPin();
  assert.ok(body.includes(instructions(ref, sha256)));
  assert.throws(() => instructions('main', sha256));
  assert.throws(() => instructions(ref, 'abc'));
  assert.match(body, /普通 Chat/);
  assert.match(body, /nodePath/);
});
test('独立运行包的成员与本版源码一致，重新构建后解压内容相同', (t) => {
  const base = isolated(t);
  const pkg = runtime(join(base, 'runtime.tar.gz'));
  execFileSync(python, [
    '-c',
    [
      'import sys,tarfile',
      'def unpack(path):',
      ' with tarfile.open(path) as tf:',
      '  result = {}',
      '  for m in tf:',
      '   assert m.isfile() and not m.name.startswith("/") and ".." not in m.name and m.name not in result',
      '   result[m.name] = tf.extractfile(m).read()',
      '  return result',
      'a,b = map(unpack,sys.argv[1:])',
      'assert a == b and "runtime/scripts/atelier.cjs" in a and "runtime/SKILL.md" not in a',
    ].join('\n'),
    pkg.archive,
    archived,
  ]);
});
test('从其他项目跨目录启动已核验的缓存，拒绝损坏的压缩包和已修改的入口', (t) => {
  const base = isolated(t);
  const { sha256, ref } = checkPin();
  const cache = join(base, 'cache', 'atelier', version);
  mkdirSync(cache, { recursive: true, mode: 0o700 });
  const archive = join(cache, sha256 + '.tar.gz');

  const win = process.platform === 'win32';
  const pieces = instructions(ref, sha256).split('```');
  const cmd = (win ? pieces[3] : pieces[1]).split('\n').slice(1).join('\n');
  const script = cmd
    .replace('$n=$null', '$n=$env:TEST_NODE')
    .replace("([Environment]::GetFolderPath('LocalApplicationData'))", '$env:XDG_CACHE_HOME');
  const start = (project) => {
    const cwd = join(base, project);
    mkdirSync(cwd, { recursive: true });
    const env = {
      ...process.env,
      TEST_NODE: process.execPath,
      ATELIER_OFFLINE: '1',
      XDG_CACHE_HOME: join(base, 'cache'),
      HTTPS_PROXY: 'http://127.0.0.1:1',
    };
    const result = spawnSync(
      win ? 'pwsh' : 'sh',
      win ? ['-NoProfile', '-NonInteractive', '-Command', script] : ['-c', script],
      { cwd, env, encoding: 'utf8', timeout: 60000 },
    );
    assert.deepEqual(readdirSync(cwd), []);
    return result;
  };
  const offline = start('无缓存');
  assert.notEqual(offline.status, 0);
  assert.match(offline.stderr, /offline/);
  copyFileSync(archived, archive);
  const one = start('作品 1');
  assert.equal(one.status, 0, one.stderr);
  const a = JSON.parse(one.stdout);
  assert.ok(a.ok && a.exactStyles && a.scopeAudit);
  assert.equal(a.version, version);
  assert.equal(a.source, 'cache');
  assert.equal(a.sha256, sha256);
  const two = start('作品 2');
  assert.equal(two.status, 0, two.stderr);
  assert.equal(JSON.parse(two.stdout).entry, a.entry);
  assert.ok(a.entry.includes(sha256));
  assert.notEqual(a.entry, resolve('plugins/atelier/skills/atelier/scripts/atelier.cjs'));
  writeFileSync(a.entry, 'throw Error("STUB_EXECUTED")');
  const bad = start('作品 3');
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /cache mismatch/);
  assert.doesNotMatch(bad.stderr, /STUB_EXECUTED/);
  writeFileSync(archive, 'truncated');
  const mismatch = start('作品 4');
  assert.notEqual(mismatch.status, 0);
  assert.match(mismatch.stderr, /SHA256 mismatch/);
});
