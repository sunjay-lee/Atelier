import { fixture } from './support.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require('../plugins/atelier/skills/atelier/scripts/core.cjs');
require('../plugins/atelier/skills/atelier/scripts/studio.cjs');
const { Atelier: A, Studio: S } = globalThis;
const m = S.load(readFileSync(fixture('input/seed.json'), 'utf8'));
const R = existsSync('plugins/atelier/skills/atelier/scripts/render.cjs')
  ? require('../plugins/atelier/skills/atelier/scripts/render.cjs')
  : null;
test('原稿矢量可独立渲染、透明层保留 Alpha、纸张颜色和中文可见', async () => {
  assert.ok(R, '无离线渲染器');
  await R.init();
  const d = m.docs[0];
  const raster = R.render(d);
  assert.equal(raster.w, 1024);
  assert.equal(raster.h, 2048);
  assert.deepEqual([...raster.data.slice(0, 4)], [246, 236, 219, 255]);
  assert.deepEqual(
    [...raster.data.slice((578 * 1024 + 566) * 4, (578 * 1024 + 566) * 4 + 4)],
    [29, 26, 25, 255],
  );
  const title = R.render(d, { ids: ['title'] });
  assert.equal(title.data[3], 0);
  assert.ok(title.data.filter((v, i) => i % 4 === 3 && v > 30).length > 2200);
  const small = R.render(d, { width: 256 });
  assert.equal(small.w, 256);
  assert.equal(small.h, 512);
});
test('原版透明素材和新导入的光栅画板可见，PNG 往返像素稳定', async () => {
  assert.ok(R);
  await R.init();
  const d = m.docs[1],
    im = R.render(d, { ids: ['figure'] });
  assert.equal(im.data[3], 0);
  assert.ok(im.data[(571 * 1024 + 737) * 4 + 3] > 215);
  const plain = R.render(d);
  const png = R.toPNG(plain);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(png.length > 400000);
  const img = R.decode(png);
  assert.deepEqual([img.w, img.h], [1024, 2048]);
  assert.equal(Buffer.compare(Buffer.from(plain.data), Buffer.from(img.data)), 0);
  const trip = R.join(m.docs.map((d) => R.render(d)));
  assert.equal(trip.w, 3136);
  assert.equal(trip.h, 2048);
  const pdf = R.pdf([trip]);
  assert.ok(pdf.subarray(0, 5).equals(Buffer.from('%PDF-')));
  assert.match(pdf.toString('latin1').slice(-100), /%%EOF/);
});
test('处理 JPEG、WebP、坏输入与透明像素', async () => {
  assert.ok(R);
  await R.init();
  const rgba = Buffer.from([100, 120, 180, 255, 0, 0, 0, 0, 240, 180, 160, 255, 4, 2, 1, 255]);
  const jpg = require('jpeg-js').encode({ width: 2, height: 2, data: rgba }, 98).data;
  assert.equal(R.decode(jpg).w, 2);
  const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
  assert.equal(R.decode(webp).h, 1);
  assert.throws(() => R.decode(Buffer.from('not_an_image')));
  assert.throws(() => R.decode(Buffer.from('iVBORw0KGgoAAAANSUhEUgAA//8AAP//', 'base64')));
});
test('重排后的图层坐标可以正确合入，压缩文件可重新导入', async () => {
  assert.ok(R);
  await R.init();
  const d = m.docs[2],
    a = R.render(d, { ids: ['tile6'] });
  const crop = R.crop(a, [799, 155, 20, 30]);
  assert.equal(crop.w, 20);
  assert.equal(crop.h, 30);
  const base = R.blank(10, 10);
  R.blit(base, crop, 3, 3);
  assert.equal(base.data[3], 0);
  assert.ok(base.data[(9 * 10 + 9) * 4 + 3] > 0);
});
test('透明 PNG 导出不会把半透明边缘再次乘以透明度', async () => {
  await R.init();
  const d = {
    format: 'atelier/1',
    width: 32,
    height: 32,
    assets: {},
    layers: [{ id: 'ink', type: 'rect', x: 16, y: 16, w: 26, h: 26, fill: '#fe7840', opacity: 0.5 }],
    history: [],
    future: [],
    name: '半透明',
  };
  const a = R.render(d),
    b = R.decode(R.toPNG(a)),
    i = 4 * (16 * 32 + 16);
  assert.ok(a.data[i] >= 252 && b.data[i] >= 252);
  assert.equal(a.data[i + 3], 128);
  assert.equal(b.data[i + 3], 128);
});

test('独立透明 PNG 导入再严格局部改图，蒙版外所有 RGBA 通道和源数据完全一致', async () => {
  await R.init();
  const O = require('../plugins/atelier/skills/atelier/scripts/operations.cjs'),
    M = require('../plugins/atelier/skills/atelier/scripts/mark.cjs');
  const im = R.blank(128, 96);
  for (let i = 0; i < im.data.length; i += 4) im.data.set([223, 71, 144, (i / 4) % 256], i);
  const raw = R.toPNG(im),
    decoded = R.decode(raw);
  assert.ok(im.data.equals(decoded.data), '半透明和全透明处保留未预乘的 RGB');
  const flat = O.fromImage(raw),
    sel = M.region(flat, 1, { box: [29, 32, 56, 12] });
  assert.ok(R.render(flat.docs[0]).data.equals(im.data));
  const res = O.edit(flat, { selection: sel, scope: 'mask', say: '提亮15%' });
  const binary = M.decodeMask(flat.docs[0], sel),
    actual = R.decode(R.toPNG(res.after));
  for (let i = 0; i < binary.length; i++) {
    if (!binary[i])
      assert.equal(actual.data.readUInt32LE(i * 4), im.data.readUInt32LE(i * 4), '原稿颜色失真 ' + i);
  }
  assert.ok(res.audit.changed > 0);
  assert.equal(res.audit.outside, 0);
});

test('在透明原稿上再新增图层，图层覆盖之外的 RGBA 数据仍按原值保留', async () => {
  await R.init();
  const O = require('../plugins/atelier/skills/atelier/scripts/operations.cjs');
  const im = R.blank(128, 96);
  for (let i = 0; i < im.data.length; i += 4) im.data.set([223, 71, 144, (i / 4) % 256], i);
  const flat = O.fromImage(R.toPNG(im));
  const res = O.add(flat, 1, [{ id: 'dot', type: 'circle', r: 8, x: 30, y: 40, fill: '#222222' }]);
  assert.equal(res.audit.outside, 0);
  assert.ok(res.audit.changed > 80);
  const back = O.step(res.work, 1, -1);
  assert.ok(back.after.data.equals(im.data));
});
