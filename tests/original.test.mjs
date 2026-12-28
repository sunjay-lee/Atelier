import { fixture } from './support.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdtempSync,
  renameSync,
  mkdirSync,
  symlinkSync,
} from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const home = resolve(process.env.ATELIER_SKILL || 'plugins/atelier/skills/atelier'),
  cli = join(home, 'scripts/atelier.cjs');
const dir = mkdtempSync(resolve(fixture('logs/retention-'))),
  R = require(join(home, 'scripts/render.cjs'));
await R.init();
const run = (...args) => {
  try {
    return JSON.parse(
      execFileSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' }),
    );
  } catch (e) {
    throw Error(e.stderr?.toString() || e.message);
  }
};
const digest = (data) => createHash('sha256').update(data).digest('hex');
const json = (p) => JSON.parse(readFileSync(p, 'utf8'));
function setup(name) {
  const path = join(dir, name);
  mkdirSync(path);
  const file = join(path, '云端返回.jpeg');
  const data = Buffer.alloc(256 * 144 * 4);
  for (let i = 0; i < data.length; i++) data[i] = i % 4 === 3 ? 255 : (37 * i) % 251;
  const bytes = require('jpeg-js').encode({ width: 256, height: 144, data }, 93).data;
  writeFileSync(file, bytes);
  return { file, bytes, path };
}
test('首轮先存生图原件，另有内嵌备份。临时源和独立副本都不可见时从工程逐字节恢复', () => {
  const { file, bytes } = setup('original');
  const first = run('preserve', file, '--title', '第一 张');
  assert.equal(first.original, first.delivery.file);
  assert.notEqual(first.delivery.file, file);
  assert.equal(first.delivery.mediaType, 'image/jpeg');
  assert.equal(first.delivery.sha256, digest(bytes));
  assert.ok(readFileSync(first.original).equals(bytes));
  assert.equal(json(first.report).saved.original.sha256, digest(bytes));
  assert.equal(first.saved.original.file, 'original.jpeg');
  assert.ok(!readFileSync(first.report, 'utf8').includes(dir));
  renameSync(file, file + '.unavailable');
  renameSync(first.original, first.original + '.unavailable');
  const rec = run('recover', dirname(first.project));
  assert.equal(rec.source, 'embedded');
  assert.equal(rec.matched, true);
  assert.equal(rec.delivery.sha256, digest(bytes));
  assert.ok(readFileSync(rec.delivery.file).equals(bytes));
  assert.equal(rec.delivery.mediaType, 'image/jpeg');
  assert.ok(!existsSync(first.original));
  const isolated = run('recover', first.project);
  assert.equal(isolated.matched, null);
  assert.ok(readFileSync(isolated.delivery.file).equals(bytes));
});
test('改图首轮直接接收源文件时仍保留原件、原始回图和最终成图，恢复时按用途区分', () => {
  const { file, bytes } = setup('redraw');
  const repaint = join(dir, 'returned.png');
  const newData = R.toPNG({ w: 256, h: 144, data: Buffer.alloc(256 * 144 * 4, 255) });
  writeFileSync(repaint, newData);
  const img = run(
    'edit',
    file,
    '--id',
    'photo',
    '--image',
    repaint,
    '--box',
    '50,50,25,30',
    '--space',
    'board',
    '--scope',
    'mask',
    '--compare',
  );
  assert.ok(readFileSync(img.original).equals(bytes));
  assert.ok(readFileSync(img.redraw).equals(newData));
  assert.equal(img.proof, img.delivery.file);
  assert.notEqual(img.saved.redraw.sha256, img.saved.proof.sha256);
  const v = dirname(img.proof),
    final = readFileSync(img.proof);
  const original = run('recover', v);
  assert.equal(original.source, 'copy');
  assert.ok(readFileSync(original.delivery.file).equals(bytes));
  renameSync(img.proof, img.proof + '.offline');
  const rec = run('recover', v, '--format', 'png');
  assert.equal(rec.source, 'rendered');
  assert.equal(rec.matched, true);
  assert.ok(readFileSync(rec.delivery.file).equals(final));
  const replaced = run('edit', img.project, '--id', 'photo', '--image', repaint);
  assert.ok(readFileSync(run('recover', replaced.project).delivery.file).equals(bytes));
});
test('缺少副本与工程、内容损坏或清单路径越界时，不以预览图冒充原件', () => {
  const { file, bytes } = setup('damage');
  const first = run('preserve', file);
  const folder = dirname(first.original);
  writeFileSync(first.original, Buffer.alloc(bytes.length, 0));
  assert.equal(run('recover', folder).source, 'embedded');
  renameSync(first.project, first.project + '.offline');
  assert.throws(() => run('recover', folder, '--out', 'missing'), /校验|可用|原件|缺少/);
  assert.ok(!existsSync(join(dir, 'missing')));
  const log = json(first.report);
  log.saved.original.file = '../outside.jpeg';
  writeFileSync(first.report, JSON.stringify(log));
  writeFileSync(join(dirname(folder), 'outside.jpeg'), bytes);
  assert.throws(() => run('recover', folder, '--out', 'traversal'), /记录|文件|名称/);
  assert.ok(!existsSync(join(dir, 'traversal')));
});
test('按指定的生图目录列出候选，排除链接、子目录和非图像，不擅自选择最新一张', () => {
  const { path, file } = setup('listed');
  writeFileSync(join(path, 'abc.jpg'), readFileSync(file));
  mkdirSync(join(path, 'nested'));
  writeFileSync(join(path, 'fake.png'), 'bad');
  writeFileSync(join(path, 'nested', 'extra.jpg'), readFileSync(file));
  try {
    symlinkSync(file, join(path, 'link.jpg'));
  } catch (error) {
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error;
    symlinkSync(join(path, 'nested'), join(path, 'link.jpg'), 'junction');
  }
  const catalog = run('candidates', path);
  assert.equal(catalog.candidates.length, 2);
  assert.equal(catalog.delivery, undefined);
  assert.equal(catalog.candidates[0].sha256, catalog.candidates[1].sha256);
  assert.ok(
    catalog.candidates.every((x) => x.width === 256 && x.height === 144 && x.mediaType === 'image/jpeg'),
  );
});
test('普通导入也自动保存，旧版独立素材可找回，多图层需指定素材，自动备份不会覆盖旧版本', () => {
  const { file, bytes } = setup('existing');
  const raw = run('import', file);
  assert.ok(readFileSync(raw.original).equals(bytes));
  assert.equal(raw.delivery.file, raw.proof);
  assert.throws(() => run('preserve', file, '--out', dirname(raw.proof)), /已存在/);
  const test = resolve(fixture('input/legacy.html'));
  assert.throws(() => run('recover', test), /原始|图层|素材/);
  const scene = run('inspect', test);
  const b = scene.docs.find((x) => x.layers.some((l) => l.type === 'image'));
  const layer = b.layers.find((l) => l.type === 'image');
  const found = run('recover', test, '--board', String(b.board), '--id', layer.id);
  assert.equal(found.source, 'embedded');
  assert.equal(found.matched, null);
  assert.ok(found.delivery.bytes > 1024);
});
test('技能先保存再交付，脚本不可用时也有文件保留办法', () => {
  const body = readFileSync(join(home, 'SKILL.md'), 'utf8');
  for (const token of [
    'preserve',
    'generated_images',
    'recover',
    '逐字节',
    '无法访问',
    '下载链接',
    '原件',
    '不重新生成',
  ])
    assert.ok(body.includes(token), token);
});

test('单个便携工程可补发指定版本，支持撤销后的未来版本，不破坏当前版', () => {
  const { file } = setup('history');
  const a = run('preserve', file);
  const b = run(
    'edit',
    a.project,
    '--id',
    'photo',
    '--box',
    '64,30,70,50',
    '--scope',
    'mask',
    '--effect',
    'light:25',
  );
  const c = run(
    'edit',
    b.project,
    '--id',
    'photo',
    '--box',
    '130,73,78,60',
    '--scope',
    'mask',
    '--effect',
    'light:-35',
  );
  const u = run('undo', c.project);
  const start = readFileSync(u.project);
  for (const [n, target] of [
    [1, a],
    [2, b],
    [3, c],
  ]) {
    const res = run('recover', dirname(u.project), '--format', 'png', '--to', String(n));
    assert.equal(res.matched, n === 2 ? true : null);
    assert.ok(readFileSync(res.delivery.file).equals(readFileSync(target.proof)));
  }
  assert.throws(() => run('recover', c.project, '--format', 'png', '--to', '7'), /版本/);
  assert.throws(() => run('recover', c.project, '--format', 'source', '--to', '2'), /版本|png/);
  assert.deepEqual(readFileSync(u.project), start);
});
