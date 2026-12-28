import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fixture } from './support.mjs';
const root = mkdtempSync(resolve(fixture('logs/binding-')));
const home = resolve(process.env.ATELIER_SKILL || 'plugins/atelier/skills/atelier');
const require = createRequire(import.meta.url);
const { run } = require(join(home, 'scripts/atelier.cjs'));
const R = require(join(home, 'scripts/render.cjs'));
const call = (name, ...args) => run([...args, '--out', join(root, name)]);
test('同像素不同意图的分支不能串用选区或回图。报告保留合成所用的真实蒙版', async () => {
  await R.init();
  const image = (name, value) => {
    const file = join(root, name + '.png'),
      frame = R.blank(180, 120);
    frame.data.fill(value);
    writeFileSync(file, R.toPNG(frame));
    return file;
  };
  const source = image('original', 255),
    replacement = image('raw', 170);
  const initial = (s) =>
    call(
      s,
      'preserve',
      source,
      '--intent',
      JSON.stringify([{ scope: 'board', source: 'user', field: 'keep', status: 'required', value: s }]),
    );
  const a = await initial('甲'),
    b = await initial('乙');
  const sel = await call('sel', 'select', a.project, '--polygon', '12,9 126,40 92,90 19,64');
  assert.equal(sel.referenceId, a.referenceId);
  const options = [
    '--selection',
    sel.selection,
    '--id',
    'photo',
    '--image',
    replacement,
    '--space',
    'board',
    '--scope',
    'mask',
  ];
  await assert.rejects(
    call('cross', 'edit', b.project, ...options, '--base', b.referenceId),
    /版本已经改变/,
  );
  // 0.6 permits a version-bound selection by itself. A bare image without a base is unsafe.
  await assert.rejects(
    call('missing', 'edit', a.project, '--image', replacement, '--space', 'board'),
    /--base/,
  );
  const bound = await call('bound', 'edit', a.project, ...options);
  assert.equal(bound.baseReferenceId, a.referenceId);
  await assert.rejects(call('wrong', 'edit', a.project, ...options, '--base', b.referenceId), /参考图/);
  assert.ok(!existsSync(join(root, 'wrong')));
  const done = await call('ok', 'edit', a.project, ...options, '--base', a.referenceId);
  assert.deepEqual(readFileSync(done.mask), readFileSync(sel.mask));
  const report = JSON.parse(readFileSync(done.report));
  assert.equal(report.baseReferenceId, a.referenceId);
  assert.equal(report.audit.scope, 'mask');
  assert.equal(report.audit.area + report.audit.protected, 180 * 120);
  assert.ok(report.audit.changed > 0);
  assert.equal(report.audit.outside, 0);
  assert.equal(report.saved.mask.sha256, createHash('sha256').update(readFileSync(sel.mask)).digest('hex'));
});
