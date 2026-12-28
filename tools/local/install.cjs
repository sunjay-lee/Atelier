#!/usr/bin/env node
'use strict';
// Standalone installer. Only load the bundled code after checking its inventory.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { parseArgs } = require('node:util');
const assert = require('node:assert/strict');
const name = 'atelier-local';
const source = path.join(__dirname, 'plugins', name, 'skills', name);
const inventoryFile = path.join(__dirname, 'runtime.json');
const stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false });
function digest(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
function check(root, files) {
  assert(stat(root)?.isDirectory(), '目录不存在或为链接：' + root);
  for (const [rel, hash] of Object.entries(files)) {
    const parts = rel.split('/');
    assert(
      parts.every((x) => /^[A-Za-z0-9_.-]+$/.test(x) && x !== '.' && x !== '..'),
      '无效文件名',
    );
    let file = root;
    for (const part of parts.slice(0, -1)) {
      file = path.join(file, part);
      assert(stat(file)?.isDirectory(), '缺少目录或存在链接：' + file);
    }
    file = path.join(file, parts.at(-1));
    assert(
      stat(file)?.isFile() && digest(file) === hash,
      '文件缺失或与安装包不一致，已保留原目录：' + file,
    );
  }
}
function smoke(root, version) {
  const entry = path.join(root, 'scripts', 'atelier.cjs');
  const info = JSON.parse(
    execFileSync(process.execPath, [entry, 'doctor'], {
      cwd: root,
      stdio: 'pipe',
      encoding: 'utf8',
      timeout: 60000,
      windowsHide: true,
    }),
  );
  assert(
    info.ok &&
      info.version === version &&
      info.scopeAudit &&
      info.exactStyles &&
      info.chinese &&
      info.entry === fs.realpathSync(entry),
    '安装副本自检未通过',
  );
  return info;
}
function run() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  assert(major > 18 || (major === 18 && minor >= 18), '需要 Node.js 18.18 或更新的 LTS 版本');
  const { values: o } = parseArgs({
    options: {
      project: { type: 'boolean' },
      check: { type: 'boolean' },
      portable: { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean' },
    },
    strict: true,
  });
  if (o.help)
    return { usage: 'node install.cjs [--project] [--dry-run | --check] 或 node install.cjs --portable' };
  assert(
    [o.check, o.portable, o['dry-run']].filter(Boolean).length <= 1 && !(o.project && o.portable),
    '请选择一种安装或检查方式',
  );
  const { version, files } = JSON.parse(fs.readFileSync(inventoryFile, 'utf8'));
  assert(
    [
      'SKILL.md',
      'scripts/atelier.cjs',
      'scripts/service.cjs',
      'references/names.json',
      'scripts/vendor/index_bg.wasm',
    ].every((k) => Object.hasOwn(files, k)),
    '安装清单不完整',
  );
  const dir = path.resolve(o.project ? process.cwd() : os.homedir(), '.agents', 'skills');
  const dest = o.portable ? source : path.join(dir, name);
  const result = { scope: o.portable ? 'portable' : o.project ? 'project' : 'user', path: dest, version };
  if (o['dry-run']) return { ...result, status: 'dry-run', exists: !!stat(dest) };
  let status = 'checked';
  if (!o.check && !o.portable) {
    check(source, files);
    if (!stat(dest)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const stage = fs.mkdtempSync(path.join(dir, '.atelier-local-'));
      try {
        for (const key of Object.keys(files)) {
          const to = path.join(stage, key);
          fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 });
          fs.copyFileSync(path.join(source, key), to, fs.constants.COPYFILE_EXCL);
        }
        check(stage, files);
        smoke(stage, version);
        assert(!stat(dest), '同名路径已存在，保留原版');
        fs.renameSync(stage, dest);
        status = 'installed';
      } finally {
        if (stat(stage)) fs.rmSync(stage, { recursive: true, force: true });
      }
    } else status = 'unchanged';
  }
  check(dest, files);
  const doctor = smoke(dest, version);
  return {
    ...result,
    ok: true,
    status,
    doctor,
    mcp: { command: process.execPath, args: [path.join(dest, 'scripts', 'service.cjs')] },
    next: o.portable
      ? '此副本可直接调用 doctor.entry，不会自动注册到其他会话'
      : '打开新的本机对话，选择 $atelier-local。使用 doctor.entry 确认实际执行的版本。',
  };
}
try {
  console.log(JSON.stringify(run(), null, 2));
} catch (e) {
  console.error(
    JSON.stringify({ ok: false, error: e.message, detail: e.stderr?.toString().slice(0, 500) }),
  );
  process.exitCode = 1;
}
