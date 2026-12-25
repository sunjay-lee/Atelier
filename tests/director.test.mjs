import { fixture } from './support.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import '../plugins/atelier/skills/atelier/scripts/core.cjs';
import '../plugins/atelier/skills/atelier/scripts/studio.cjs';
if (existsSync('plugins/atelier/skills/atelier/scripts/director.cjs'))
  await import('../plugins/atelier/skills/atelier/scripts/director.cjs');
const { Atelier: A, Studio: S, Director: D } = globalThis;
const m = S.load(readFileSync(fixture('input/seed.json'), 'utf8')),
  d = m.docs[2],
  r = { scope: 'selection', allowed: ['tile6'], revision: 0 };
test('模型只能返回限定属性和选区内的对象，旧版本和新造型分流', () => {
  assert.ok(D, '没有模型结果解释器');
  const p = D.interpret(d, r, {
    kind: 'edit',
    changes: ['tile6 turn -15', 'tile6 dx -12', 'tile6 zoom 0.8', 'tile6 fill #042548'],
    note: '收敛一点',
  });
  const l = S.apply(d, r, p).layers.at(-1);
  assert.equal(l.x, 862);
  assert.equal(l.rotation, 20);
  assert.equal(l.scale, 0.8);
  assert.equal(l.fill, '#042548');
  for (const v of [
    'title dx 4',
    'tile6 locked false',
    'tile6 dx Infinity',
    'tile6 fill url(https://bad)',
    'tile6 turn 15;alert',
    'tile6 zoom 0',
    'tile6 dx 12004',
    'tile6 text test',
  ])
    assert.throws(() => S.apply(d, r, D.interpret(d, r, { kind: 'edit', changes: [v] })));
  const p2 = D.interpret(d, r, { kind: 'redraw', changes: [], note: '需要重画' });
  assert.equal(p2.kind, 'redraw');
  assert.ok(!p2.ops);
});
test('模型只接收经过筛选的文本与坐标，嵌入图片、历史素材、未选层不外发', () => {
  assert.ok(D);
  const data = D.context(m.docs[1], { ...r, allowed: ['figure'] }, '动作再轻一点', m.inspiration, []);
  assert.ok(JSON.stringify(data).length < 1600);
  assert.doesNotMatch(JSON.stringify(data), /data:image|base64|label|<svg/);
  assert.equal(data.layers.length, 1);
  assert.equal(data.layers[0].id, 'figure');
});
test('严格圈内只接受颜色、明暗等像素操作，整项移动不能穿过', () => {
  assert.ok(D);
  const mask = {
    ...r,
    scope: 'mask',
    polygon: [
      [1, 1],
      [50, 1],
      [50, 50],
      [1, 50],
    ],
  };
  assert.throws(() => D.interpret(d, mask, { kind: 'edit', changes: ['tile6 dx 8'] }));
  assert.deepEqual(D.localPaint('只把圈里改成靛蓝色'), { effect: 'tint', value: '#283f85' });
  assert.equal(D.localPaint('改成一只蓝色的小鸟'), null);
  assert.equal(D.localPaint('把头发改成白色，人物的眼睛变大一点'), null);
  assert.equal(D.localPaint('亮一点').effect, 'light');
  assert.equal(D.localPaint('改成绿色，但不要动原来的颜色'), null);
  assert.equal(D.localPaint('只改圈内，提亮 15%').value, 15);
});
test('创作计划产生原创分层可编辑画板，配色、作品名和比例可以自由指定', () => {
  assert.ok(D);
  const idea = {
    title: '雾港',
    idea: '风经过水面',
    paper: '#e2e7e9',
    ink: '#0a1214',
    accent: '#0084ab',
    extra: '#165829',
    objects: [
      'ring 30 15 39 20 0 ink',
      'wave 30 64 64 20 -15 accent',
      'block 80 50 15 50 27 extra',
      'disc 80 32 12 14 0 paper',
    ],
    caption: '12 82 10 0 serif ink',
  };
  const work = D.compose(idea, {
    title: '回声',
    ratio: '3:4',
    brief: '保留呼吸的节奏',
    picked: [1, 2],
    style: '手绘',
  });
  const doc = S.load(work).docs[0];
  assert.equal(doc.width / doc.height, 0.75);
  assert.equal(S.pick(doc, 'paper').fill, '#e2e7e9');
  assert.equal(S.pick(doc, 'title').text, '回声');
  assert.equal(S.pick(doc, 'title').family, S.family.serif);
  assert.ok(doc.layers.length >= 6);
  assert.ok(doc.layers.some((a) => a.fill === '#0084ab'));
  assert.match(A.svg(doc), /<path/);
  assert.equal(work.inspiration.style, '手绘');
  assert.doesNotThrow(() =>
    D.compose(
      {
        ...idea,
        objects: [
          'bad',
          'wave NaN 90 80 73 90 extra',
          'block 50 50 60 60 90 ink',
          'ring 48 70 61 80 -31 extra',
        ],
      },
      { ratio: '1:1' },
    ),
  );
  assert.throws(() => D.compose({ ...idea, objects: ['bad'] }, {}));
});
test('基础组的 15 个方向均有作品出处、研究问题和可检索的别名', () => {
  const list = JSON.parse(readFileSync('plugins/atelier/skills/atelier/references/movements.json'));
  assert.equal(list.length, 15);
  assert.equal(new Set(list.map((x) => x.url)).size, 15);
  for (const style of list)
    assert.ok(
      style.en && style.zh && style.question && style.note && style.work && /^https:\/\//.test(style.url),
      style.zh,
    );
});
test('模型返回 #accent 等色名也使用正确颜色，远离不合理的标题字号', () => {
  const idea = {
    paper: '#0a1a2f',
    ink: '#ffffff',
    accent: '#80c8b0',
    extra: '#a0d0c0',
    objects: ['ripple 50 30 40 20 15 #accent', 'wave 20 60 30 15 -30 #extra', 'line 70 40 10 10 0 #ink'],
    caption: '50 40 80 0 sans ink',
  };
  const doc = D.compose(idea, { title: '潮汐', ratio: '3:4' }).docs[0];
  assert.deepEqual(
    doc.layers.slice(1, 4).map((l) => l.fill),
    ['#80c8b0', '#a0d0c0', '#ffffff'],
  );
  assert.ok(S.pick(doc, 'title').size < 300);
});
test('整项矢量调色转回可编辑填色，避免给矢量压入位图', () => {
  const p = D.interpret(d, r, { kind: 'edit', changes: ['tile6 tint #e67e22'] });
  assert.deepEqual(p.ops, [{ id: 'tile6', set: { fill: '#e67e22' } }]);
});

test('创作标题只作为工程名，未要求排字时几何作品也不默认印标题', () => {
  const idea = { title: '深夜', objects: ['disc 34 32 12 14 0 paper', 'block 72 50 14 75 40 ink'] };
  const doc = D.compose(idea, {}).docs[0];
  assert.equal(doc.name, '深夜');
  assert.equal(doc.layers.filter((l) => l.type === 'text').length, 0);
});
