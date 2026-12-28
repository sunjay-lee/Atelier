import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import {
  mkdtempSync,
  readFileSync,
  existsSync,
  writeFileSync,
  mkdirSync,
  renameSync,
  realpathSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fixture } from './support.mjs';
import { python } from '../tools/python.mjs';
import { buildLocal } from '../tools/local.mjs';

const root = mkdtempSync(resolve(fixture('logs/local-')));
const tmp = (name) => join(root, name);
const home = tmp('用户 空间'),
  kit = tmp('安装 包'),
  project = tmp('云端 项目');
const user = join(home, '.agents', 'skills', 'atelier-local');
const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: join(home, '.codex') };
const cli = (file, ...args) => {
  try {
    return JSON.parse(
      execFileSync(process.execPath, [file, ...args], {
        cwd: project,
        encoding: 'utf8',
        env,
        stdio: 'pipe',
      }),
    );
  } catch (err) {
    throw Error(err.stderr?.toString() || err.message);
  }
};
const call = (...args) => cli(join(kit, 'install.cjs'), ...args);
test('独立入口可复现，用户安装、项目安装与便携模式分开，损坏或冲突时拒绝覆盖', () => {
  mkdirSync(home);
  mkdirSync(project);
  const built = buildLocal(tmp('deploy.zip'));
  assert.equal(built.sha256, buildLocal(tmp('again.zip')).sha256);
  execFileSync(python, ['-m', 'zipfile', '-e', built.archive, kit]);
  const market = JSON.parse(readFileSync(join(kit, '.agents', 'plugins', 'marketplace.json')));
  assert.equal(market.plugins[0].name, 'atelier-local');
  assert.equal(call('--dry-run').exists, false);
  assert.throws(() => call('--check'), /目录不存在/);
  assert.equal(call('--portable').doctor.skill, 'atelier-local');
  assert.equal(existsSync(user), false);
  const old = join(home, '.agents', 'skills', 'atelier');
  mkdirSync(old, { recursive: true });
  writeFileSync(join(old, 'SKILL.md'), 'keep');
  const result = call();
  assert.equal(result.status, 'installed');
  assert.equal(result.doctor.entry, realpathSync(join(user, 'scripts', 'atelier.cjs')));
  assert.match(readFileSync(join(user, 'SKILL.md'), 'utf8'), /^name: atelier-local$/m);
  assert.equal(call('--check').doctor.version, built.version);
  assert.equal(call().status, 'unchanged');
  assert.equal(readFileSync(join(old, 'SKILL.md'), 'utf8'), 'keep');
  assert.equal(call('--project').path, join(project, '.agents', 'skills', 'atelier-local'));
  assert.ok(call('--project', '--check').ok);
  const entry = join(user, 'scripts', 'atelier.cjs');
  writeFileSync(entry, 'local changes');
  assert.throws(() => call('--check'), /不一致/);
  assert.throws(() => call(), /不一致/);
  assert.equal(readFileSync(entry, 'utf8'), 'local changes');
  renameSync(kit, tmp('bundled-away'));
  assert.equal(
    cli(join(project, '.agents', 'skills', 'atelier-local', 'scripts', 'atelier.cjs'), 'doctor').ok,
    true,
  );
});
