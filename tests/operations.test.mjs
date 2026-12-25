import { fixture } from './support.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const R = require('../plugins/atelier/skills/atelier/scripts/render.cjs'),
  M = require('../plugins/atelier/skills/atelier/scripts/mark.cjs');
const O = existsSync('plugins/atelier/skills/atelier/scripts/operations.cjs')
  ? require('../plugins/atelier/skills/atelier/scripts/operations.cjs')
  : null;
const { Studio: S } = globalThis;
const m = S.load(readFileSync(fixture('input/seed.json'), 'utf8'));
await R.init();
test('圈选后一句话完成转动和换色，校验目标足迹以外没有像素变化', () => {
  assert.ok(O, '尚未安装自动执行器');
  const sel = M.region(m, 3, { ellipse: [874, 220, 140, 145] });
  const result = O.edit(m, { selection: sel, say: '逆时针转15度，改成深蓝色，其他不变' });
  const l = result.work.docs[2].layers.at(-1);
  assert.equal(l.rotation, 20);
  assert.equal(l.fill, '#17365d');
  assert.ok(result.audit.changed > 10000);
  assert.equal(result.audit.outside, 0);
  assert.deepEqual(result.audit.ids, ['tile6']);
  assert.equal(m.docs[2].layers.at(-1).rotation, 35);
  assert.throws(() => O.edit(m, { selection: sel, ids: ['title'], say: '改成蓝色' }), /目标|选区|圈/);
});
test('歧义时只报告候选；红方块群有明确指示时一次完成', () => {
  assert.ok(O);
  const selection = M.region(m, 3, { box: [150, 933, 225, 209] });
  assert.throws(() => O.edit(m, { selection, say: '转15度' }), /多个|歧义|确认/);
  const out = O.edit(m, { selection, say: '一起转15度' });
  assert.deepEqual(out.audit.ids.sort(), ['tile1', 'tile2']);
  assert.equal(out.work.docs[2].history.length, 1);
  assert.throws(() => O.edit(m, { ids: ['tile1'], say: '改成一只有羽毛的鸟' }), /重绘|理解|方案/);
  assert.throws(() => O.edit(m, { ids: ['paper'], say: '改成蓝色' }), /锁定/);
  const bg = O.edit(m, { ids: ['paper'], unlock: 'paper', say: '改成蓝色' });
  assert.equal(bg.work.docs[2].layers[0].locked, true);
  assert.equal(bg.work.docs[2].layers[0].fill, '#2558ba');
});
test('圈内调色只落在所选图层，边界逐像素校验，能局部恢复', () => {
  assert.ok(O);
  const selection = M.region(m, 2, { ellipse: [737, 571, 100, 95] });
  const res = O.edit(m, { selection, scope: 'mask', say: '只改圈内，提亮 15%' });
  assert.equal(res.audit.outside, 0);
  assert.ok(res.audit.changed > 16000);
  const mask = M.decodeMask(m.docs[1], selection);
  for (let i = 0; i < mask.length; i++) {
    const p = i * 4;
    if (!mask[i] && res.before.data.readUInt32LE(p) !== res.after.data.readUInt32LE(p))
      assert.fail('圈外像素发生变化');
  }
  const back = M.region(res.work, 2, { ellipse: [737, 571, 100, 95] });
  const restored = O.edit(res.work, { selection: back, scope: 'mask', restore: 1 });
  assert.equal(Buffer.compare(res.before.data, restored.after.data), 0);
  assert.throws(() => O.edit(m, { selection, scope: 'mask', say: '只转10度' }), /圈内|重绘/);
});
test('多轮修改后恢复人物图层，保留新标题并还原最初素材', () => {
  assert.ok(O);
  const img = R.toPNG(R.render(m.docs[0], { width: 162 }));
  const v2 = O.edit(m, { board: 2, ids: ['figure'], image: img });
  assert.notEqual(v2.work.docs[1].layers.at(-2).asset, 'figure01');
  const v3 = O.edit(v2.work, { board: 2, ids: ['title'], say: '标题改成「浮力」' });
  const v4 = O.edit(v3.work, { board: 2, ids: ['figure'], restore: 1 });
  assert.deepEqual(v4.work.docs[1].layers.at(-2), m.docs[1].layers.at(-2));
  assert.equal(v4.work.docs[1].layers.at(-1).text, '浮力');
  assert.equal(v4.audit.outside, 0);
  const undo = O.step(v4.work, 2, -1);
  const redo = O.step(undo.work, 2, 1);
  assert.equal(Buffer.compare(undo.after.data, v3.after.data), 0);
  assert.equal(Buffer.compare(redo.after.data, v4.after.data), 0);
});
test('非法重绘不落盘，校验能发现伪装的越界改动', () => {
  assert.ok(O);
  const sel = M.region(m, 3, { ellipse: [874, 220, 100, 99] });
  const before = R.render(m.docs[2]);
  const after = R.render(m.docs[2]);
  after.data[0] = 0;
  assert.throws(() => O.audit(m.docs[2], m.docs[2], ['tile6'], before, after, sel), /越界|圈外|保护|选区/);
  assert.throws(
    () => O.edit(m, { selection: sel, scope: 'mask', image: Buffer.from('not-a-png') }),
    /图片|文件/,
  );
});
test('新作场景支持分层中英文、独立图像和路径，新增元素与锁定项受保护', () => {
  assert.ok(O);
  const scene = {
    title: '南风',
    width: 900,
    height: 1200,
    paper: '#fcf5e7',
    layers: [
      { id: 'ink', type: 'path', d: 'M10 10L430 780L540 40Z', fill: '#2533b2' },
      { id: 'word', type: 'text', text: '南风', x: 300, y: 960, size: 120, weight: 700, fill: '#262626' },
    ],
  };
  const f = O.scene(scene);
  const next = O.add(f, 1, [{ id: 'dot', type: 'circle', r: 48, x: 700, y: 320, fill: '#d42b1b' }]);
  assert.equal(next.work.docs[0].layers.length, 4);
  assert.equal(next.audit.outside, 0);
  assert.equal(next.audit.ids[0], 'dot');
  assert.throws(() =>
    O.add(f, 1, [{ type: 'image', id: 'test', asset: 'https://external', x: 1, y: 1, w: 100, h: 100 }]),
  );
});
test('完全用对话找范围，支持左中右、分组、排除语和具体题名', () => {
  assert.ok(O);
  for (const [say, b, ids, k, value] of [
    ['把右边海报最上面的红方块转正，下面几个不动', 3, ['tile6'], 'rotation', 0],
    ['把左边那张的黑圆向上移动 20 像素', 1, ['moon'], 'y', 558],
    ['中间的人物往左挪一点，其他都别动', 2, ['figure'], 'x', 486],
    ['左图的标题改为「静止」', 1, ['title'], 'text', '静止'],
    ['第二张标题改成“飞行”，不要动人物', 2, ['title'], 'text', '飞行'],
    [
      '丙板那幅的所有红方块都逆时针转 10 度',
      3,
      ['tile1', 'tile2', 'tile3', 'tile4', 'tile5', 'tile6'],
      'rotation',
      -46,
    ],
    ['右图最上方的两个红色方块缩小20%', 3, ['tile5', 'tile6'], 'scale', 0.8],
    ['把「甲板」里的朱红长条换成钴蓝色', 1, ['bar'], 'fill', '#204bc4'],
  ]) {
    const result = O.edit(m, { say });
    assert.equal(result.board, b, say);
    assert.deepEqual(result.audit.ids.sort(), ids, say);
    assert.equal(S.pick(result.work.docs[b - 1], ids[0])[k], value, say);
    assert.equal(result.audit.outside, 0);
  }
  assert.throws(() => O.edit(m, { say: '右图的红方块转正' }), /多个|确认/);
  assert.throws(() => O.edit(m, { say: '不要把右图的红方块转正' }));
});
test('文字也能限定严格区域，圈选并非必需', () => {
  assert.ok(O);
  const result = O.edit(m, { say: '只把左图上半部分的黑圆调成蓝色' });
  assert.deepEqual(result.audit.ids, ['moon']);
  assert.equal(result.audit.outside, 0);
  assert.equal(result.audit.scope, 'mask');
});
test('局部还原与其他区域的补绘相互独立，后一次还原保留另一块颜色', () => {
  const base = O.scene({
    width: 400,
    height: 250,
    title: '风景',
    paper: '#f0ebe5',
    layers: [{ type: 'rect', id: 'lake', x: 200, y: 125, w: 400, h: 250, fill: '#3160a1' }],
  });
  const select = (data, x, y) => M.region(data, 1, { ellipse: [x, y, 40, 46] });
  const a = O.edit(base, { selection: select(base, 260, 94), scope: 'mask', say: '换成红色' });
  const b = O.edit(a.work, { selection: select(a.work, 110, 130), scope: 'mask', say: '换成绿色' });
  const c = O.edit(b.work, { selection: select(b.work, 260, 94), scope: 'mask', restore: 1 });
  const g = O.edit(base, { selection: select(base, 110, 130), scope: 'mask', say: '换成绿色' });
  assert.equal(Buffer.compare(c.after.data, g.after.data), 0);
  assert.equal(c.audit.outside, 0);
  assert.equal(S.pick(c.work.docs[0], 'lake').patches.length, 1);
});
