import { fixture } from './support.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
const source = readFileSync(fixture('input/legacy.html'), 'utf8');
const seed = JSON.parse(source.match(/<script type="application\/json" id="seed">(.+?)<\/script>/s)[1]);
if (existsSync('plugins/atelier/skills/atelier/scripts/core.cjs'))
  await import('../plugins/atelier/skills/atelier/scripts/core.cjs');
if (existsSync('plugins/atelier/skills/atelier/scripts/studio.cjs'))
  await import('../plugins/atelier/skills/atelier/scripts/studio.cjs');
const doc = () => structuredClone(seed.docs[2]);
const item = (d, id) => d.layers.find((l) => l.id === id);
const { Atelier: A, Studio: S } = globalThis;
const scope = (d, ids = ['tile6']) => ({ revision: d.revision ?? 0, allowed: ids, scope: 'selection' });
test('读取合成的旧格式容器，保留三幅画、图层、尺寸、原始透明素材', () => {
  assert.ok(S, '未安装作品加载器');
  const m = S.load(source);
  assert.deepEqual(
    m.docs.map((d) => [d.name, d.width, d.height, d.layers.length]),
    [
      ['甲板', 1024, 2048, 6],
      ['乙板', 1024, 2048, 9],
      ['丙板', 1024, 2048, 10],
    ],
  );
  assert.ok(
    Buffer.from(m.docs[1].assets.figure01.split(',')[1], 'base64').equals(
      readFileSync(fixture('input/tile.png')),
    ),
  );
  assert.deepEqual(m.docs[2].layers, seed.docs[2].layers);
  assert.equal(S.load(JSON.stringify(m)).index, 2);
});
test('不能执行工程中夹带的代码或加载外部资源', () => {
  assert.ok(S);
  const m = structuredClone(seed);
  m.docs[1].assets.figure01 = 'https://example.com/1.png';
  assert.throws(() => S.load(JSON.stringify(m)), /素材/);
  assert.throws(() => S.load('<script>globalThis.pwned=1</script>'));
  assert.equal(globalThis.pwned, undefined);
  const d = doc();
  item(d, 'title').text = '</text><script>alert(1)</script>';
  assert.doesNotMatch(A.svg(d), /<script>/);
});
test('连续 10 次只转同一项，每次有独立历史，输入与其余图层不变', () => {
  assert.ok(S);
  let d = doc();
  const original = doc();
  for (let i = 0; i < 10; i++) {
    const r = scope(d),
      plan = S.plan(d, r, '顺时针旋转 15 度');
    d = S.apply(d, r, plan);
    assert.equal(item(d, 'tile6').rotation, 35 + 15 * (i + 1));
  }
  assert.deepEqual(d.layers.slice(0, -1), original.layers.slice(0, -1));
  assert.equal(d.history.length, 10);
  assert.deepEqual(d.history[0], original.layers);
  let u = S.navigate(d, -1);
  assert.equal(item(u, 'tile6').rotation, 170);
  assert.equal(item(S.navigate(u, 1), 'tile6').rotation, 185);
});
test('组合位移旋转颜色只提交一次，准确解析逆时针和中文数值', () => {
  assert.ok(S);
  const d = doc(),
    r = scope(d);
  const p = S.plan(d, r, '把这块逆时针转十五度，往右移 20 像素，改成深蓝色');
  const x = S.apply(d, r, p);
  const l = item(x, 'tile6');
  assert.equal(l.x, 894);
  assert.equal(l.y, 220);
  assert.equal(l.rotation, 20);
  assert.equal(l.fill, '#17365d');
  assert.equal(x.history.length, 1);
});
test('只退回第一版的红方块，保留新标题和其他修改', () => {
  assert.ok(S);
  let d = doc();
  const run = (id, text) => {
    const r = scope(d, [id]);
    d = S.apply(d, r, S.plan(d, r, text));
  };
  run('tile5', '改成蓝色，向左移动 32 像素');
  run('title', '把标题改成「甲板」，字号放大 20%');
  assert.equal(item(d, 'title').size, 208.8);
  assert.equal(item(d, 'title').text, '甲板');
  run('tile5', '只恢复第一版的颜色');
  assert.equal(item(d, 'tile5').x, 676);
  assert.equal(item(d, 'tile5').fill, '#e0381d');
  run('tile5', '恢复到初版');
  assert.equal(item(d, 'tile5').x, 708);
  assert.equal(item(d, 'title').text, '甲板');
});
test('拒绝越界、过时、锁定、无效字段、重复操作和部分提交', () => {
  assert.ok(S);
  const d = doc(),
    r = scope(d);
  const op = { id: 'tile6', set: { x: 880 } };
  for (const p of [
    { revision: 5, ops: [op] },
    { revision: 0, ops: [op, { id: 'title', set: { size: 3 } }] },
    { revision: 0, ops: [op, op] },
    { revision: 0, ops: [{ id: 'tile6', set: { asset: 'x' } }] },
    { revision: 0, ops: [{ id: 'tile6', set: { x: -12000 } }] },
    { revision: 0, ops: [{ id: 'tile6', set: { locked: true } }] },
  ])
    assert.throws(() => S.apply(d, r, p));
  assert.throws(() =>
    S.apply(d, scope(d, ['paper']), { revision: 0, ops: [{ id: 'paper', set: { fill: '#ffffff' } }] }),
  );
  assert.deepEqual(d, doc());
  let x = S.apply(d, r, { revision: 0, ops: [op] });
  x = S.navigate(x, -1);
  assert.throws(() => S.apply(x, r, { revision: 0, ops: [op] }), /版本/);
});
test('只改圈内的任务不允许整层变换，模糊指令不假装执行', () => {
  assert.ok(S);
  const d = doc(),
    r = scope(d);
  assert.throws(() =>
    S.apply(d, { ...r, scope: 'mask' }, { revision: 0, ops: [{ id: 'tile6', set: { fill: '#ffffff' } }] }),
  );
  for (const t of [
    '别改成红色',
    '变成飞鸟，其他不动',
    '不要旋转',
    '改成一只蓝色的小鸟',
    '向左20像素，再做一朵云',
    '给它一点诗意',
    '锁住，删除全部图层',
  ])
    assert.ok(!S.plan(d, r, t)?.ops, t);
});
test('明确指代同类目标，无关对象和遮挡层不参与', () => {
  assert.ok(S);
  const d = doc();
  assert.deepEqual(S.targets(d, [], '把最上面的红方块向左移10像素'), ['tile6']);
  assert.deepEqual(S.targets(d, [], '标题改为「丙板」'), ['title']);
  assert.deepEqual(S.targets(d, [], '把所有红方块改成蓝色'), [
    'tile1',
    'tile2',
    'tile3',
    'tile4',
    'tile5',
    'tile6',
  ]);
  assert.deepEqual(S.targets(d, ['tile1'], '改成红色'), ['tile1']);
  assert.deepEqual(S.targets(d, ['tile1'], '把标题改成「你好」'), []);
});
test('命中按实际可见像素计算，手势坐标与自交区域按奇偶规则判断', () => {
  assert.ok(S);
  const polygon = [
    [0, 0],
    [6, 0],
    [6, 6],
    [3, 3],
    [0, 6],
  ];
  assert.equal(S.inside(polygon, 3, 4), false);
  assert.equal(S.inside(polygon, 3, 2), true);
  const square = [
      [0, 0],
      [4, 0],
      [4, 4],
      [0, 4],
    ],
    map = { w: 6, h: 6, width: 6, height: 6, ids: ['paper', 'a', 'b'], pixels: new Uint16Array(36) };
  for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) map.pixels[y * 6 + x] = x < 4 && y < 4 ? 1 : 2;
  assert.deepEqual(
    S.hits(map, square).map((v) => v.id),
    ['a'],
  );
  assert.deepEqual(
    S.hits(map, [[5, 5]]).map((v) => v.id),
    ['b'],
  );
});
test('“一点”要按小幅度处理，不按一个像素处理', () => {
  const d = doc(),
    r = scope(d);
  const n = S.apply(d, r, S.plan(d, r, '再缩小一点，往左移一点'));
  assert.equal(item(n, 'tile6').scale, 0.9);
  assert.equal(item(n, 'tile6').x, 850);
});
test('给图层加独立蒙版补片，恢复不会损毁底下的原始素材', () => {
  const d = doc(),
    r = { ...scope(d), scope: 'mask' };
  const url =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  const out = S.material(d, r, 'tile6', url, {
    x: 840,
    y: 200,
    w: 6,
    h: 5,
    ox: 874,
    oy: 220,
    angle: 35,
    zoom: 1,
  });
  assert.ok(A.svg(out).includes(url));
  assert.equal(item(out, 'tile6').patches.length, 1);
  const moved = S.apply(out, scope(out), { revision: 1, ops: [{ id: 'tile6', set: { x: 990 } }] });
  assert.deepEqual(item(moved, 'tile6').patches, item(out, 'tile6').patches);
  const restored = S.restore(moved, scope(moved), 0);
  assert.deepEqual(restored.layers, d.layers);
  assert.ok(!A.svg(restored).includes(url));
  assert.throws(() =>
    S.material(d, r, 'tile6', url, {
      x: 1,
      y: 2,
      w: 3,
      h: 5,
      ox: 874,
      oy: 220,
      angle: 0,
      zoom: '1)"><script>',
    }),
  );
});
test('颜色和旋转命令不覆盖明确的新造型或整句否定', () => {
  const d = doc(),
    r = scope(d);
  for (const s of [
    '改成蓝色圆形',
    '添加一条红色斜线',
    '改成一片蓝色的天空',
    '不要变小，换个方向',
    '这张图的标题改为「不要转」',
  ])
    assert.ok(!S.plan(d, r, s)?.ops, s);
});
