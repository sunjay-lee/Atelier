import { fixture } from './support.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
const home = resolve(process.env.ATELIER_SKILL || 'plugins/atelier/skills/atelier');
const exe = join(home, 'scripts/atelier.cjs'),
  dir = mkdtempSync(resolve(fixture('logs/download-')));
const require = createRequire(import.meta.url),
  R = require(join(home, 'scripts/render.cjs'));
await R.init();
const run = (...args) =>
  JSON.parse(execFileSync(process.execPath, [exe, ...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' }));
const painting = {
  title: '夏日 习作',
  width: 320,
  height: 240,
  paper: 'none',
  layers: [{ id: 'h', type: 'circle', x: 140, y: 90, r: 30, fill: '#4455dd' }],
};
const start = () => run('create', JSON.stringify(painting));
function complete(result, filename) {
  const info = result.delivery;
  assert.equal(info.file, filename);
  assert.equal(info.mediaType, 'image/png');
  assert.deepEqual([info.width, info.height], [320, 240]);
  assert.equal(info.bytes, statSync(info.file).size);
  assert.ok(R.decode(readFileSync(info.file)).data.length === 320 * 240 * 4);
}
test('创作、修改、恢复、导出均指向完整成图，避免误发拼接图或裁片', () => {
  const original = start();
  complete(original, original.proof);
  const revised = run(
    'edit',
    original.project,
    '--id',
    'h',
    '--say',
    '向右移动20像素',
    '--compare',
    '--sheet',
  );
  complete(revised, revised.proof);
  assert.notEqual(revised.delivery.file, revised.comparison);
  assert.notEqual(revised.delivery.file, revised.sheet);
  const restored = run('restore', revised.project, '--id', 'h', '--to', '1');
  complete(restored, restored.proof);
  assert.deepEqual(readFileSync(restored.proof), readFileSync(original.proof));
  const delivered = run('export', revised.project, '--format', 'layer,png', '--id', 'h');
  complete(delivered, delivered.files.png);
  assert.equal(run('export', revised.project, '--format', 'svg,layer', '--id', 'h').delivery, undefined);
  assert.equal(run('select', revised.project, '--box', '90,90,80,80').delivery, undefined);
});
test('补交已有图片保持原文件和尺寸，不会创建新版本或覆盖旧下载', () => {
  const png = start().proof;
  const raw = run('deliver', png);
  complete(raw, png);
  assert.equal(raw.project, undefined);
  const copy = run('deliver', png, '--out', '取回 图像 (1)');
  complete(copy, join(dir, '取回 图像 (1)', 'artwork.png'));
  assert.deepEqual(readFileSync(copy.delivery.file), readFileSync(png));
  assert.throws(() => run('deliver', png, '--out', '取回 图像 (1)'));
});
test('原文件的格式与扩展名不同时按内容识别，仅按要求转换，坏图和无文件不产生下载', () => {
  const img = R.decode(readFileSync(start().proof));
  const jpeg = require('jpeg-js').encode({ data: img.data, width: img.w, height: img.h }, 89).data;
  const original = join(dir, '未命名.png');
  writeFileSync(original, jpeg);
  const copy = run('deliver', original, '--out', '原文件');
  assert.equal(copy.delivery.mediaType, 'image/jpeg');
  assert.match(copy.delivery.file, /\.jpeg$/);
  assert.deepEqual(readFileSync(copy.delivery.file), jpeg);
  const converted = run('deliver', original, '--format', 'png', '--out', '指定 PNG');
  complete(converted, join(dir, '指定 PNG', 'artwork.png'));
  assert.deepEqual(readFileSync(original), jpeg);
  writeFileSync(join(dir, '无效.png'), '这不是图片');
  for (const file of ['无效.png', '失效附件.png']) {
    assert.throws(() => run('deliver', file, '--out', '不应生成'));
    assert.equal(existsSync(join(dir, '不应生成')), false);
  }
});
test('主技能明确交付链接、原生图像及图库边界，补交原文件时禁止重画', () => {
  const skill = readFileSync(join(home, 'SKILL.md'), 'utf8');
  for (const term of ['下载链接', '原生图像', '图库', '重新生成', 'delivery.file', '完整成图'])
    assert.ok(skill.includes(term), term);
  const workflow = readFileSync(join(home, 'references/workflow.md'), 'utf8');
  assert.match(workflow, /deliver .+\.png/);
  assert.ok(workflow.includes('delivery.file'));
});
