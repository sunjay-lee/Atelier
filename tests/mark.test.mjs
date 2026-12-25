import { fixture } from './support.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const R = require('../plugins/atelier/skills/atelier/scripts/render.cjs');
const M = existsSync('plugins/atelier/skills/atelier/scripts/mark.cjs')
  ? require('../plugins/atelier/skills/atelier/scripts/mark.cjs')
  : null;
const { Studio: S } = globalThis;
const m = S.load(readFileSync(fixture('input/seed.json'), 'utf8'));
const donor = () => structuredClone(m);
await R.init();
const samples = m.docs.map((d) => R.render(d));
function circle(img, fx, fy, rx, ry, rgb, pen = 3, gap = 0) {
  const out = { w: img.w, h: img.h, data: Buffer.from(img.data) };
  const limit = Math.min(rx, ry);
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++) {
      const a = (x + 0.5 - fx) / rx,
        b = (y + 0.5 - fy) / ry,
        theta = Math.atan2(b, a);
      const deviation =
        Math.abs(Math.sqrt(a * a + b * b) - 1 - 0.032 * Math.sin(5 * theta) - 0.019 * Math.cos(8 * theta)) *
        limit;
      if (deviation <= pen / 2 && !(a > 0 && Math.abs(theta) < gap))
        out.data.set([...rgb, 255], (y * img.w + x) * 4);
    }
  return out;
}
function jpeg(im) {
  return R.decode(require('jpeg-js').encode({ width: im.w, height: im.h, data: im.data }, 82).data);
}
test('只给缩放的三联批注图，自动识别丙板和右上方块，批注线不进入原稿', () => {
  assert.ok(M, '未安装批注定位工具');
  const base = R.scale(R.join(samples), 1176, 768);
  const marked = circle(
    base,
    (2 * 1056 + 874) * 0.375,
    220 * 0.375,
    141 * 0.375,
    147 * 0.375,
    [26, 86, 255],
    4,
  );
  writeFileSync(fixture('logs/marked.png'), R.toPNG(marked));
  const w = donor(),
    selected = M.match(w, marked);
  assert.equal(selected.board, 3);
  assert.deepEqual(selected.allowed, ['tile6']);
  assert.equal(selected.ambiguous, false);
  assert.equal(selected.regions.length, 1);
  const mask = M.decodeMask(w.docs[2], selected);
  assert.equal(mask[220 * 1024 + 874], 1);
  assert.equal(mask[496 * 1024 + 708], 0);
  assert.deepEqual(w, m);
});
test('JPEG 红线有小缺口，识别低清单板批注；黑线也能找出方块', () => {
  assert.ok(M);
  const base = R.scale(samples[2], 384, 768);
  for (const color of [
    [255, 20, 45],
    [5, 5, 5],
  ]) {
    const mark = jpeg(circle(base, 708 * 0.375, 496 * 0.375, 121 * 0.375, 121 * 0.375, color, 4, 0.056));
    const sel = M.match(m, mark);
    assert.equal(sel.board, 3);
    assert.deepEqual(sel.allowed, ['tile5']);
  }
});
test('同图双圈独立定位；没有标注、错误素材、歧义目标不自动改', () => {
  assert.ok(M);
  const clean = R.scale(samples[2], 512, 1024);
  const marked = circle(
    circle(clean, 437, 110, 69, 75, [2, 132, 194], 4),
    276,
    358,
    63,
    64,
    [25, 171, 62],
    4,
  );
  const sel = M.match(m, marked);
  assert.deepEqual(sel.allowed.sort(), ['tile4', 'tile6']);
  assert.equal(sel.regions.length, 2);
  assert.throws(() => M.match(m, clean), /圈|批注/);
  assert.throws(() => M.match(m, R.blank(512, 1024, 120)), /匹配|原图|对应/);
  const tie = M.region(m, 3, { box: [150, 933, 225, 209] });
  assert.ok(tie.ambiguous);
  assert.deepEqual(tie.allowed.sort(), ['tile1', 'tile2']);
});
test('按可见 Alpha 区分人物与背后黑圆；有画面外边框时也能定位', () => {
  assert.ok(M);
  const fg = M.region(m, 2, { ellipse: [737, 571, 60, 50] });
  assert.deepEqual(fg.allowed, ['figure']);
  const hole = M.region(m, 2, { ellipse: [301, 591, 29, 22] });
  assert.deepEqual(hole.allowed, ['orbit']);
  const border = R.blank(480, 827, 255);
  R.blit(border, circle(R.scale(samples[0], 360, 720), 199, 203, 94, 89, [58, 157, 244], 5), 60, 45);
  const mark = M.match(m, border, { frame: [60, 45, 360, 720] });
  assert.equal(mark.board, 1);
  assert.deepEqual(mark.allowed, ['moon']);
});
test('选区与原图版本绑定，拒绝套用旧选区和畸形蒙版', () => {
  assert.ok(M);
  const sel = M.region(m, 3, { ellipse: [874, 220, 132, 137] });
  const n = donor();
  n.docs[2].layers.at(-1).rotation += 5;
  assert.throws(() => M.validate(n, sel), /版本|画面/);
  const bad = { ...sel, regions: [{ runs: [[0, -1, 4096]] }] };
  assert.throws(() => M.validate(m, bad), /选区|范围|蒙版/);
});
function sketch(base, points, paint, width = 4, opacity = 1) {
  const im = { w: base.w, h: base.h, data: Buffer.from(base.data) };
  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i],
      [xx, yy] = points[(i + 1) % points.length],
      distance = Math.hypot(xx - x, yy - y);
    const ink = Array.isArray(paint[0]) ? paint[i % paint.length] : paint;
    for (let t = 0; t <= distance; t += 0.5) {
      const cx = Math.round(x + ((xx - x) * t) / distance),
        cy = Math.round(y + ((yy - y) * t) / distance);
      for (let u = -width; u <= width; u++)
        for (let v = -width; v <= width; v++) {
          if (u * u + v * v > width * width || cx + u < 0 || cx + u >= im.w || cy + v < 0 || cy + v >= im.h)
            continue;
          const k = ((cy + v) * im.w + cx + u) * 4;
          for (let c = 0; c < 3; c++)
            im.data[k + c] = Math.round(base.data[k + c] * (1 - opacity) + ink[c] * opacity);
        }
    }
  }
  return im;
}
test('矩形、倾斜多边形、凹轮廓和不同颜色的画笔不依赖红色阈值', () => {
  const base = R.scale(samples[2], 512, 1024);
  for (const [name, poly, color, opacity] of [
    [
      'box',
      [
        [367, 35],
        [508, 35],
        [508, 187],
        [367, 187],
      ],
      [0, 0, 0],
      1,
    ],
    [
      'free',
      [
        [389, 71],
        [432, 31],
        [493, 62],
        [509, 121],
        [478, 175],
        [399, 180],
        [370, 157],
        [381, 110],
        [368, 105],
      ],
      [8, 182, 117],
      0.6,
    ],
    [
      'multiple',
      [
        [365, 46],
        [502, 45],
        [506, 190],
        [376, 176],
      ],
      [
        [0, 140, 209],
        [103, 11, 209],
        [255, 63, 50],
      ],
      0.75,
    ],
    [
      'white',
      [
        [365, 38],
        [508, 38],
        [508, 190],
        [365, 190],
      ],
      [255, 255, 255],
      1,
    ],
    [
      'nearbeige',
      [
        [365, 38],
        [508, 38],
        [508, 190],
        [365, 190],
      ],
      [238, 230, 210],
      1,
    ],
  ]) {
    const im = sketch(base, poly, color, 2, opacity);
    writeFileSync(fixture('logs/mark-') + name + '.png', R.toPNG(im));
    const v = M.match(m, im, { board: 3 });
    assert.deepEqual(v.allowed, ['tile6'], name);
    assert.equal(v.ambiguous, false);
  }
});
test('纯 JPEG 重压缩、几乎无差异的标记均不得凭空造出圈选', () => {
  const base = R.scale(samples[2], 512, 1024);
  assert.throws(() => M.match(m, jpeg(base), { board: 3 }), /圈|批注|匹配/);
  const invisible = sketch(
    base,
    [
      [365, 38],
      [508, 38],
      [508, 190],
      [365, 190],
    ],
    [246, 236, 219],
    2,
    1,
  );
  assert.throws(() => M.match(m, invisible, { board: 3 }), /圈|批注|匹配/);
});
test('黑底深灰线和红底橙线也能识别，染色不能改变标记邻近背景', () => {
  const d = m.docs[1],
    base = R.scale(samples[1], 512, 1024);
  const near = sketch(
    base,
    [
      [100, 260],
      [174, 260],
      [174, 305],
      [100, 305],
    ],
    [43, 38, 37],
    2,
    1,
  );
  const selected = M.match(m, near, { board: 2 });
  assert.deepEqual(selected.allowed, ['orbit']);
  const red = sketch(
    base,
    [
      [411, 12],
      [495, 12],
      [495, 77],
      [411, 77],
    ],
    [242, 64, 38],
    2,
    1,
  );
  const bg = M.match(m, red, { board: 2 });
  assert.deepEqual(bg.allowed, ['paper']);
});

test('双圈的实际笔色和区域编号分别跟随轮廓，编号可由宿主区分不同改法', () => {
  const base = R.scale(samples[2], 512, 1024);
  const pair = circle(circle(base, 437, 110, 69, 75, [2, 132, 194], 4), 276, 358, 63, 64, [25, 171, 62], 4);
  const sel = M.match(m, pair);
  assert.deepEqual(
    sel.regions.map((g) => g.number),
    [1, 2],
  );
  const inks = Object.fromEntries(sel.regions.map((g) => [g.candidates[0].id, g.ink]));
  assert.deepEqual(inks, { tile4: '#19ab3e', tile6: '#0284c2' });
  writeFileSync(fixture('logs/marked-pair.png'), R.toPNG(pair));
});
test('透明插画被设备铺上纯色底后，仍能用截图的手绘框定位', () => {
  const O = require('../plugins/atelier/skills/atelier/scripts/operations.cjs');
  const art = O.scene({
    title: '夜里的鸟',
    width: 450,
    height: 300,
    paper: 'none',
    layers: [{ id: 'body', type: 'circle', x: 123, y: 142, r: 55, fill: '#325699' }],
  });
  for (const matte of [
    [252, 249, 247],
    [8, 8, 9],
    [104, 156, 102],
  ]) {
    const bg = R.render(art.docs[0]);
    for (let i = 0; i < bg.data.length; i += 4) {
      const a = bg.data[i + 3] / 255;
      for (let c = 0; c < 3; c++) bg.data[i + c] = Math.round(a * bg.data[i + c] + (1 - a) * matte[c]);
      bg.data[i + 3] = 255;
    }
    const selected = M.match(
      art,
      sketch(
        bg,
        [
          [47, 56],
          [206, 56],
          [206, 216],
          [47, 216],
        ],
        [240, 31, 111],
        3,
      ),
    );
    assert.deepEqual(selected.allowed, ['body']);
    assert.equal(selected.regions[0].ink, '#f01f6f');
    assert.throws(() => M.match(art, bg));
  }
});
test('边界预览在蓝色、深色、浅色底都清晰，二值蒙版和原工程不带笔色', () => {
  const O = require('../plugins/atelier/skills/atelier/scripts/operations.cjs');
  for (const [paper, low] of [
    ['#FFFFFF', false],
    ['#081419', true],
    ['#167aff', true],
  ]) {
    const work = O.scene({ width: 100, height: 140, paper, layers: [] }),
      d = work.docs[0],
      s = M.region(work, 1, { box: [10, 10, 80, 100] });
    const proof = M.maskImage(d, s, true),
      mask = M.maskImage(d, s),
      original = R.render(d);
    const pos = (20 * 100 + 10) * 4;
    const score = (img) => 0.213 * img.data[pos] + 0.715 * img.data[pos + 1] + 0.072 * img.data[pos + 2];
    assert.ok(Math.abs(score(proof) - score(original)) > 95, paper);
    assert.ok(low ? score(proof) > score(original) : score(proof) < score(original));
    assert.equal(mask.data[pos], 255);
    assert.equal(mask.data[0], 0);
  }
});

test('透明底素材上只有手画圈不透明时，避免把画笔颜色看成底色', () => {
  const O = require('../plugins/atelier/skills/atelier/scripts/operations.cjs');
  const art = O.scene({
    width: 480,
    height: 320,
    paper: 'none',
    layers: [{ id: 'leaf', type: 'circle', x: 173, y: 142, r: 55, fill: '#339922' }],
  });
  const raw = R.render(art.docs[0]);
  const sel = M.match(art, circle(raw, 173, 142, 89, 85, [126, 34, 204], 5));
  assert.deepEqual(sel.allowed, ['leaf']);
  assert.equal(sel.regions[0].ink, '#7e22cc');
});
