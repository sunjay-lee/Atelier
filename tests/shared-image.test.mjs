import { python } from '../tools/python.mjs';
import { fixture } from './support.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs';
const home = resolve(process.env.ATELIER_SKILL || 'plugins/atelier/skills/atelier');
const cli = join(home, 'scripts/atelier.cjs'),
  root = mkdtempSync(resolve(fixture('logs/shared-picture-')));
const R = createRequire(import.meta.url)(join(home, 'scripts/render.cjs'));
await R.init();
function run(...args) {
  try {
    return JSON.parse(
      execFileSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8', stdio: 'pipe' }),
    );
  } catch (e) {
    throw Error(e.stderr?.toString() || e.message);
  }
}
// A browser may give an image a random extensionless name. Place an ancillary
// PNG text chunk in the fixture so that re-encoding cannot pass this test.
const chunk = Buffer.from('000000077445587469640064656d6f00000000', 'hex');
const png = R.toPNG({ w: 100, h: 150, data: Buffer.alloc(100 * 150 * 4, 255) });
const checksum = execFileSync(python, [
  '-c',
  'import sys,zlib; print(zlib.crc32(bytes.fromhex(sys.argv[1])))',
  chunk.subarray(4, -4).toString('hex'),
]);
chunk.writeUInt32BE(Number(checksum), chunk.length - 4);
const source = Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33)]),
  sourcePath = join(root, 'raw');
writeFileSync(sourcePath, source);
const extracted = (f) =>
  execFileSync(python, [
    '-c',
    'import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);assert not z.testzip();assert len(z.namelist())==1;assert z.namelist()[0]=="artwork.png";sys.stdout.buffer.write(z.read("artwork.png"))',
    f,
  ]);
test('原图下载落地为无扩展名文件时按文件内容发现，只列图片', () => {
  writeFileSync(join(root, 'unrelated'), 'not an image');
  writeFileSync(join(root, '.private'), png);
  const matches = run('candidates', root).candidates;
  assert.deepEqual(
    matches.map((x) => x.file),
    [sourcePath],
  );
  assert.equal(matches[0].mediaType, 'image/png');
});
test('已知原图尺寸时拒绝错误比例或缩略图，避免先输出再报错', () => {
  for (const cmd of ['preserve', 'deliver']) {
    const out = 'invalid-' + cmd;
    assert.throws(
      () => run(cmd, sourcePath, '--expected-size', '1024x1536', '--zip', '--out', out),
      /100.*150.*1024.*1536/,
    );
    assert.ok(!existsSync(join(root, out)));
    assert.throws(() => run(cmd, sourcePath, '--expected-size', '300px'), /宽|尺寸/);
  }
});
test('原件、移动端 ZIP 备用下载与归档恢复逐字节一致，保留内嵌信息，不含其他文件', () => {
  const save = run('preserve', sourcePath, '--zip', '--expected-size', '100×150', '--title', '测试海报');
  const again = run('recover', save.project, '--zip');
  const sent = run('deliver', sourcePath, '--zip', '--expected-size', '100x150');
  for (const round of [save, again, sent]) {
    assert.ok(readFileSync(round.delivery.file).equals(source));
    assert.ok(extracted(round.zip).equals(source));
  }
  assert.ok(!run('deliver', sourcePath).zip);
  assert.ok(readFileSync(sourcePath).equals(source));
});
test('声明空路径的处理、授权范围和禁止把短效地址当成下载交付', () => {
  const spec = readFileSync(join(home, 'SKILL.md'), 'utf8');
  for (const item of ['savedPath', '分享页', '不主动创建', '尺寸', '临时签名', '--zip', '不重新生成'])
    assert.ok(spec.includes(item), item);
  const light = readFileSync('plugins/atelier-chat/skills/studio/SKILL.md', 'utf8');
  for (const item of ['分享页', '临时签名', '不主动创建']) assert.ok(light.includes(item), item);
});
