import { fixture } from './support.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const R = require('../plugins/atelier/skills/atelier/scripts/render.cjs'),
  M = require('../plugins/atelier/skills/atelier/scripts/mark.cjs'),
  O = require('../plugins/atelier/skills/atelier/scripts/operations.cjs');
const { Studio: S } = globalThis;
await R.init();
const image = O.scene({
  width: 200,
  height: 120,
  title: '天光',
  paper: '#218655',
  layers: [{ type: 'circle', x: 103, y: 72, r: 30, fill: '#bb4422', id: 'orb' }],
});
const flat = O.fromImage(R.toPNG(R.render(image.docs[0])));
const selection = M.region(flat, 1, { ellipse: [110, 60, 25, 15] });
test('口述局部不能误改整张底片，命令未包含落点时由宿主视觉定位后执行', () => {
  for (const say of [
    '把天空改成深蓝色',
    '把头发变成灰色',
    '衬衫提亮20%',
    '把袖子改成黑色',
    '把海面调成蓝色',
    '把地面变成灰色',
    '只把人物的皮肤提亮10%',
  ]) {
    assert.throws(() => O.edit(flat, { say }), /定位|范围|蒙版|区域|宿主|局部/, say);
  }
  const res = O.edit(flat, { say: '整张图片提亮10%' });
  assert.equal(res.audit.changed, 200 * 120);
  const a = O.edit(flat, { selection, say: '把天空改成深蓝色' });
  assert.equal(a.audit.scope, 'mask');
  assert.equal(a.audit.changed, a.audit.area);
  assert.equal(a.audit.outside, 0);
});
test('口述硬边界不会被删除，不能用整层移动或整层替换绕过', () => {
  const circle = M.region(image, 1, { box: [85, 54, 22, 39] });
  const a = O.edit(image, { selection: circle, say: '改成深蓝色，圈外不动' });
  assert.equal(a.audit.scope, 'mask');
  assert.equal(a.audit.outside, 0);
  assert.ok(a.audit.changed <= 22 * 39);
  assert.throws(
    () => O.edit(image, { selection: circle, say: '向右移动30像素，圈外不动' }),
    /圈内|边界|范围|局部/,
  );
  assert.throws(
    () => O.edit(image, { selection: circle, scope: 'object', say: '向右移动30像素，圈外一像素都不许改' }),
    /圈内|边界|范围|局部/,
  );
  assert.throws(() => O.edit(flat, { say: '只改圈内，提亮10%' }), /圈内|边界|范围|局部/);
});
test('选中扁平素材一角后调光必须自动裁合，只有明确指定对象级才会全图调整', () => {
  for (const options of [{ say: '提亮 15%' }, { paint: { effect: 'light', value: 15 } }]) {
    const res = O.edit(flat, { selection, ...options });
    assert.equal(res.audit.scope, 'mask');
    assert.equal(res.audit.outside, 0);
    assert.ok(res.audit.area < 1600);
  }
  const whole = O.edit(flat, { selection, scope: 'object', paint: { effect: 'light', value: 10 } });
  assert.equal(whole.audit.changed, 200 * 120);
});
test('跨画板或圈内候选不匹配时停止，选取几何区域后以语句明确对象', () => {
  const work = S.load(readFileSync(fixture('input/seed.json'), 'utf8'));
  const marked = M.region(work, 3, { ellipse: [874, 220, 110, 110] });
  assert.throws(() => O.edit(work, { selection: marked, say: '左图黑圆往下20' }), /不一致|不同|范围/);
  assert.throws(() => O.edit(work, { selection: marked, say: '把标题改为「飞」' }), /不一致|范围/);
  const x = O.edit(work, { selection: marked, say: '把这个逆时针转15度' });
  assert.equal(x.audit.scope, 'object');
  assert.deepEqual(x.audit.ids, ['tile6']);
});
test('只读单个命名的图片图层可整层微调，无需用户重新圈选', () => {
  const a = flat.docs[0].layers[0];
  a.name = '天空';
  try {
    const res = O.edit(flat, { say: '把天空提亮10%' });
    assert.equal(res.audit.scope, 'object');
    assert.equal(res.audit.changed, 200 * 120);
  } finally {
    a.name = '原始图像';
  }
});

test('裁片允许保留光影上下文，只有指定的内层区域合回，羽化从边界向内', () => {
  const overlay = R.blank(100, 60, 255);
  const opts = {
    image: R.toPNG(overlay),
    space: 'crop',
    scope: 'mask',
    selection,
    cropBounds: [60, 30, 100, 60],
    feather: 6,
  };
  const res = O.edit(flat, opts);
  assert.equal(res.audit.outside, 0);
  const pix = (im, x, y) => im.data[4 * (y * im.w + x)];
  assert.equal(pix(res.after, 110, 60), 255);
  assert.ok(pix(res.after, 85, 60) > pix(res.before, 85, 60));
  assert.ok(pix(res.after, 85, 60) < 240);
  assert.equal(pix(res.after, 84, 60), pix(res.before, 84, 60));
  assert.throws(() => O.edit(flat, { ...opts, cropBounds: [70, 31, 50, 30] }), /范围|覆盖|选区|外接/);
  assert.throws(() => O.edit(flat, { ...opts, feather: -2 }), /羽化/);
});
test('带留白回图能正确对齐原画布，源裁片范围与硬蒙版分开', () => {
  const im = R.blank(100, 60, 255);
  for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) im.data[(y * im.w + x) * 4] = x;
  const res = O.edit(flat, { image: R.toPNG(im), space: 'crop', selection, cropBounds: [60, 30, 100, 60] });
  const get = (x, y) => res.after.data[(y * 200 + x) * 4];
  assert.equal(get(100, 60), 40);
  assert.equal(get(127, 60), 67);
  assert.equal(res.audit.outside, 0);
});
