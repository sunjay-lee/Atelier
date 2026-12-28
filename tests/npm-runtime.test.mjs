import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { buildNpm } from '../tools/npm-runtime.mjs';
import { python } from '../tools/python.mjs';
import { copyList } from '../plugins/atelier/skills/atelier/scripts/install.cjs';

const { version } = JSON.parse(readFileSync('package.json'));
const skill = resolve('plugins/atelier/skills/atelier');
function unpack(t, scope) {
  const outDir = mkdtempSync(join(tmpdir(), 'Atelier 离线包-'));
  t.after(() => rmSync(outDir, { recursive: true, force: true }));
  const bundle = buildNpm({ scope, outDir });
  assert.equal(bundle.version, version);
  assert.match(bundle.sha256, /^[0-9a-f]{64}$/);
  execFileSync(python, [
    '-c',
    'import sys,tarfile\nwith tarfile.open(sys.argv[1]) as t:\n' +
      ' t.extractall(sys.argv[2], **({"filter":"data"} if hasattr(tarfile, "data_filter") else {}))',
    bundle.archive,
    outDir,
  ]);
  const root = join(outDir, 'package');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json')));
  assert.equal(pkg.name, bundle.name);
  assert.equal(pkg.version, version);
  assert.deepEqual(pkg.bin, { atelier: 'scripts/atelier.cjs' });
  for (const field of ['scripts', 'dependencies', 'devDependencies', 'optionalDependencies'])
    assert.equal(pkg[field], undefined);
  return { root, pkg };
}

test('默认 npm 离线包只包含运行文件、离线资源与许可，解压后无需安装依赖', (t) => {
  const { root, pkg } = unpack(t);
  assert.equal(pkg.name, 'atelier-runtime');
  assert.equal(pkg.private, true);
  function list(prefix = '') {
    return readdirSync(join(root, prefix), { withFileTypes: true }).flatMap((dirent) => {
      const rel = prefix + dirent.name;
      if (dirent.isDirectory()) return list(rel + '/');
      assert.ok(dirent.isFile());
      return [rel];
    });
  }
  const runtime = copyList.filter((rel) => rel !== 'scripts/install.cjs');
  assert.deepEqual(
    list().sort(),
    [...runtime, 'package.json', 'README.md', 'THIRD_PARTY_NOTICES.md'].sort(),
  );
  for (const rel of runtime)
    assert.ok(readFileSync(join(root, rel)).equals(readFileSync(join(skill, rel))), rel);
  const entry = join(root, pkg.bin.atelier);
  assert.ok(readFileSync(entry, 'utf8').startsWith('#!/usr/bin/env node\n'));
  const call = (...args) =>
    JSON.parse(
      execFileSync(process.execPath, [entry, ...args], {
        cwd: tmpdir(),
        encoding: 'utf8',
      }),
    );
  const doctor = call('doctor');
  assert.ok(doctor.ok && doctor.scopeAudit && doctor.chinese && doctor.exactStyles);
  assert.equal(doctor.render, 'offline');
  assert.equal(doctor.entry, realpathSync(entry));
  assert.equal(doctor.version, version);
  const styles = call('styles', '水墨 × 木刻', '--exact');
  assert.deepEqual(
    styles.matches.map((row) => row.id),
    ['ink', 'ukiyo-e'],
  );
});

test('仅显式指定 npm scope 才构建可发布的命名包，拒绝路径和无效名称', (t) => {
  for (const scope of ['', '@', '../tmp', 'BAD', 'some/name', 'bad scope'])
    assert.throws(() => buildNpm({ scope }), /scope/);
  const { pkg } = unpack(t, '@example-team');
  assert.equal(pkg.name, '@example-team/atelier-runtime');
  assert.equal(pkg.private, false);
});
