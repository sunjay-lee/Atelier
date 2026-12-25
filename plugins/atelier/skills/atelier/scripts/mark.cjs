'use strict';
const { createHash } = require('node:crypto');
const R = require('./render.cjs');
const C = require('./continuity.cjs');
const { Studio: S } = globalThis,
  { ok, clamp, round } = S;
const digest = (d) =>
  createHash('sha256')
    .update(JSON.stringify([d.width, d.height, d.layers, d.assets]))
    .digest('hex');
function boardOf(work, n) {
  ok(Number.isInteger(n) && n >= 1 && n <= work.docs.length, '画板编号从 1 开始');
  return work.docs[n - 1];
}
function maskGeometry(runs) {
  ok(runs.length, '圈选没有落在画面上');
  let x0 = Infinity,
    x1 = 0,
    y0 = Infinity,
    y1 = 0,
    area = 0;
  for (const [y, l, r] of runs) {
    x0 = Math.min(x0, l);
    x1 = Math.max(x1, r);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y + 1);
    area += r - l;
  }
  return { bounds: [x0, y0, x1 - x0, y1 - y0], area, runs };
}
function geometry(d, { box, ellipse, polygon }) {
  const points = [];
  if (box || ellipse) {
    const input = box || ellipse;
    ok(
      input.length === 4 && input.every(Number.isFinite) && input[2] > 0 && input[3] > 0,
      '选区需四个数字，宽高或半径为正',
    );
    const [x, y, w, h] = input;
    if (box) points.push([x, y], [x + w, y], [x + w, y + h], [x, y + h]);
    else
      for (let i = 0; i < 256; i++) {
        const a = (2 * Math.PI * i) / 256;
        points.push([x + w * Math.cos(a), y + h * Math.sin(a)]);
      }
  } else {
    ok(
      Array.isArray(polygon) &&
        polygon.length >= 3 &&
        polygon.length <= 8192 &&
        polygon.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)),
      '选区需要至少三个坐标点',
    );
    points.push(...polygon);
  }
  const [, y0, , y1] = S.bounds(points),
    runs = [];
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(d.height, y1); y++) {
    const edges = S.scan(points, y + 0.5);
    for (let i = 0; i + 1 < edges.length; i += 2) {
      const a = Math.max(0, Math.ceil(edges[i] - 0.5)),
        b = Math.min(d.width, Math.ceil(edges[i + 1] - 0.5));
      if (a < b) runs.push([y, a, b]);
    }
  }
  return maskGeometry(runs);
}
function validate(work, sel) {
  ok(sel?.format === 'atelier.selection/1', '选区格式无效');
  const d = boardOf(work, sel.board);
  ok(
    S.version(d) === sel.revision &&
      digest(d) === sel.base &&
      (sel.referenceId === undefined
        ? !C.snapshot(d).intent
        : sel.referenceId === C.describe(d, sel.board, sel.base).referenceId),
    '当前画面或版本已经改变，请基于最新预览重新定位',
  );
  ok(Array.isArray(sel.regions) && sel.regions.length && sel.regions.length <= 48, '选区数量无效');
  for (const g of sel.regions) {
    ok(Array.isArray(g.runs) && g.runs.length && g.runs.length <= d.width * d.height, '蒙版无效');
    for (const row of g.runs) {
      ok(
        Array.isArray(row) &&
          row.length === 3 &&
          row.every(Number.isInteger) &&
          row[0] >= 0 &&
          row[0] < d.height &&
          row[1] >= 0 &&
          row[1] < row[2] &&
          row[2] <= d.width,
        '蒙版超出画面范围',
      );
    }
  }
  ok(Array.isArray(sel.allowed) && sel.allowed.every((id) => S.pick(d, id)), '选区对象无效');
  return sel;
}
function decodeMask(d, sel) {
  const data = new Uint8Array(d.width * d.height);
  for (const region of sel.regions)
    for (const [y, x, end] of region.runs) data.fill(1, y * d.width + x, y * d.width + end);
  return data;
}
function maskImage(d, sel, overlay) {
  const mask = decodeMask(d, sel),
    im = overlay ? R.render(d) : R.blank(d.width, d.height);
  const stroke = Math.max(2, Math.round(Math.min(d.width, d.height) / 270));
  for (let i = 0; i < mask.length; i++) {
    let j = i * 4;
    if (!overlay) {
      im.data[j] = im.data[j + 1] = im.data[j + 2] = mask[i] * 255;
      im.data[j + 3] = 255;
    } else if (mask[i]) {
      const x = i % d.width,
        y = (i / d.width) | 0;
      if (
        x < stroke ||
        x + stroke >= d.width ||
        y < stroke ||
        y + stroke >= d.height ||
        !mask[i - stroke] ||
        !mask[i + stroke] ||
        !mask[i - d.width * stroke] ||
        !mask[i + d.width * stroke]
      ) {
        const alpha = im.data[j + 3] / 255;
        const light =
          (0.213 * im.data[j] + 0.715 * im.data[j + 1] + 0.072 * im.data[j + 2]) * alpha +
          255 * (1 - alpha);
        im.data.set(light < 141 ? [249, 251, 118, 255] : [22, 20, 63, 255], j);
      }
    }
  }
  return im;
}
// Make a visible-area map from isolated layer alphas. Empty space in a PNG is not selectable.
function surface(d) {
  const w = Math.min(d.width, 800),
    h = Math.max(1, Math.round((d.height * w) / d.width));
  const pixels = new Uint16Array(w * h),
    totals = new Uint32Array(d.layers.length + 1);
  const layers = [null, ...d.layers];
  for (let k = layers.length - 1; k > 0; k--) {
    const l = layers[k];
    if (l.visible === false || l.opacity === 0) continue;
    if (
      l.id === 'paper' &&
      l.type === 'rect' &&
      l.w === d.width &&
      l.h === d.height &&
      l.x === d.width / 2 &&
      l.y === d.height / 2 &&
      !l.rotation &&
      l.scale === 1
    ) {
      for (let j = 0; j < pixels.length; j++)
        if (!pixels[j]) {
          pixels[j] = k;
          totals[k]++;
        }
      continue;
    }
    const im = R.render(d, { ids: [l.id], width: w, fullOpacity: true });
    for (let j = 0; j < pixels.length; j++)
      if (!pixels[j] && im.data[j * 4 + 3] > 22) {
        pixels[j] = k;
        totals[k]++;
      }
  }
  return { w, h, pixels, totals, layers };
}
function candidates(d, g, map) {
  const { w, h, pixels, totals, layers } = map;
  const counts = new Uint32Array(layers.length);
  for (const [y, l, r] of g.runs) {
    const row = Math.min(h - 1, Math.floor(((y + 0.5) * h) / d.height)) * w;
    for (let x = l; x < r; x++)
      counts[pixels[row + Math.min(w - 1, Math.floor(((x + 0.5) * w) / d.width))]]++;
  }
  const list = [];
  for (let i = 1; i < layers.length; i++) {
    if (!counts[i]) continue;
    const a = layers[i],
      share = counts[i] / g.area,
      coverage = Math.min(1, (counts[i] * w * h) / (d.width * d.height * totals[i]));
    if (share < 0.018 && coverage < 0.08) continue;
    list.push({
      id: a.id,
      name: a.name || a.id,
      type: a.type,
      locked: !!a.locked,
      share: round(share),
      coverage: round(coverage),
      score: round(0.55 * coverage + 0.45 * share),
    });
  }
  const q = list.some((a) => a.id !== 'paper') ? list.filter((a) => a.id !== 'paper') : list;
  return q.sort((a, b) => b.score - a.score || b.share - a.share);
}
function selection(work, n, geometries, extra = {}) {
  const d = boardOf(work, n),
    content = digest(d),
    map = surface(d),
    allowed = new Set();
  let ambiguous = false;
  for (const [i, g] of geometries.entries()) {
    g.number = i + 1;
    const hits = candidates(d, g, map);
    g.candidates = hits;
    const top = hits.filter(
      (c) => c.score >= hits[0].score * 0.76 || (c.coverage > 0.72 && hits[0].coverage > 0.72),
    );
    for (const e of top) allowed.add(e.id);
    if (top.length !== 1) ambiguous = true;
  }
  return {
    format: 'atelier.selection/1',
    board: n,
    revision: S.version(d),
    base: content,
    referenceId: C.describe(d, n, content).referenceId,
    allowed: [...allowed],
    ambiguous,
    regions: geometries,
    ...extra,
  };
}
// Screenshots often flatten a transparent PNG onto a viewer's solid background.
// Recover only a dominant matte, never infer a selection from the backdrop itself.
function matte(ref, input) {
  const freq = new Map();
  let samples = 0;
  for (let j = 0; j < ref.data.length; j += 16) {
    if (ref.data[j + 3] !== 0) continue;
    samples++;
    if (input.data[j + 3] !== 255) continue;
    const k = input.data.readUInt32LE(j);
    freq.set(k, (freq.get(k) || 0) + 1);
  }
  if (samples < 64) return;
  let best,
    n = 0;
  for (const [rgb, score] of freq)
    if (score > n) {
      n = score;
      best = rgb;
    }
  if (n / samples < 0.55) return;
  for (let j = 0; j < ref.data.length; j += 4) {
    const a = ref.data[j + 3] / 255;
    if (a === 1) continue;
    for (let c = 0; c < 3; c++)
      ref.data[j + c] = Math.round(a * ref.data[j + c] + (1 - a) * ((best >>> (8 * c)) & 255));
    ref.data[j + 3] = 255;
  }
}
function region(work, n, spec) {
  const d = boardOf(work, n),
    list = Array.isArray(spec) ? spec : [spec];
  return selection(
    work,
    n,
    list.map((x) => geometry(d, x)),
    { method: 'geometry' },
  );
}
function scorePair(a, b) {
  let total = 0,
    n = 0;
  const step = Math.max(1, Math.floor(Math.sqrt((a.w * a.h) / 65000)));
  for (let y = 0; y < a.h; y += step)
    for (let x = 0; x < a.w; x += step) {
      const i = (y * a.w + x) * 4;
      total += Math.min(
        100,
        (Math.abs(a.data[i] - b.data[i]) +
          Math.abs(a.data[i + 1] - b.data[i + 1]) +
          Math.abs(a.data[i + 2] - b.data[i + 2])) /
          3,
      );
      n++;
    }
  return total / Math.max(n, 1);
}
function choose(work, mark, board) {
  const candidates = [];
  const expected = mark.w / mark.h;
  const ratio = (w, h) => Math.abs(w / h / expected - 1) < 0.035;
  const nw = Math.max(1, Math.round(mark.w * Math.min(1, 1440 / Math.max(mark.w, mark.h))));
  const nh = Math.max(1, Math.round((mark.h * nw) / mark.w));
  const input = R.scale(mark, nw, nh);
  function add(img, layout) {
    const ref = R.scale(img, nw, nh);
    matte(ref, input);
    candidates.push({ layout, ref, loss: scorePair(input, ref), refW: img.w, refH: img.h });
  }
  const docs = work.docs;
  docs.forEach((d, i) => {
    if ((!board || board === i + 1) && ratio(d.width, d.height))
      add(R.render(d), [{ x: 0, n: i + 1, w: d.width, h: d.height }]);
  });
  if (docs.length > 1) {
    const height = Math.max(...docs.map((d) => d.height)),
      width = docs.reduce((s, d) => s + d.width, 0) + 32 * (docs.length - 1);
    if (ratio(width, height)) {
      let x = 0;
      const layout = docs.map((d, i) => {
        const b = { x, n: i + 1, w: d.width, h: d.height };
        x += d.width + 32;
        return b;
      });
      add(R.join(docs.map((d) => R.render(d))), layout);
    }
  }
  candidates.sort((a, b) => a.loss - b.loss);
  const best = candidates[0];
  ok(best && best.loss < 22, '无法将批注图与当前原图匹配。请截取原图范围，或根据画面用坐标定位');
  ok(candidates.length === 1 || candidates[1].loss - best.loss > 0.55, '多幅画面过于相似，请指定对应画板');
  return { ...best, input };
}
function differences(a, b, strong, weak) {
  const { w, h } = a,
    out = new Uint8Array(w * h);
  const original = b.data,
    now = a.data;
  const dist = (i, j) =>
    Math.max(
      Math.abs(now[i] - original[j]),
      Math.abs(now[i + 1] - original[j + 1]),
      Math.abs(now[i + 2] - original[j + 2]),
      Math.abs(now[i + 3] - original[j + 3]),
    );
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (dist(i, i) < strong) continue;
      let nearest = 255;
      for (let v = Math.max(y - 1, 0); v <= Math.min(y + 1, h - 1); v++)
        for (let u = Math.max(x - 1, 0); u <= Math.min(x + 1, w - 1); u++)
          nearest = Math.min(nearest, dist(i, (v * w + u) * 4));
      if (nearest < weak) continue;
      if (strong < 43) {
        // Compression halos change sign near existing edges. Ink has a coherent local residual.
        let channel = 0;
        for (let c = 1; c < 4; c++)
          if (Math.abs(now[i + c] - original[i + c]) > Math.abs(now[i + channel] - original[i + channel]))
            channel = c;
        const sign = Math.sign(now[i + channel] - original[i + channel]);
        let support = 0,
          total = 0;
        for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++)
          for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
            const a = (yy * w + xx) * 4 + channel;
            total++;
            if ((now[a] - original[a]) * sign >= weak * 0.76) support++;
          }
        if (support < total * 0.54) continue;
      }
      out[i >> 2] = 1;
    }
  return out;
}
function dilate(p, w, h, r) {
  if (!r) return p;
  const tmp = new Uint8Array(p.length),
    result = new Uint8Array(p.length);
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x < w; x++) {
      if (x + r < w) s += p[y * w + x + r];
      if (x - r > 0) s -= p[y * w + x - r - 1];
      if (x >= 0) tmp[y * w + x] = Number(s > 0);
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y < h; y++) {
      if (y + r < h) s += tmp[(y + r) * w + x];
      if (y - r > 0) s -= tmp[(y - r - 1) * w + x];
      if (y >= 0) result[y * w + x] = Number(s > 0);
    }
  }
  return result;
}
// A pen stroke encloses unchanged source pixels. Close small pen gaps and keep the enclosed interior.
function loops(p, w, h, r) {
  const state = dilate(p, w, h, r).slice(),
    queue = new Int32Array(state.length),
    loops = [];
  const minimum = Math.max(26, Math.round(w * h * 0.00014));
  for (let seed = 0; seed < state.length; seed++) {
    if (state[seed]) continue;
    let tail = 0,
      front = 0,
      edge = false,
      x0 = w,
      y0 = h,
      x1 = 0,
      y1 = 0;
    state[seed] = 2;
    queue[tail++] = seed;
    const put = (i) => {
      if (!state[i]) {
        state[i] = 2;
        queue[tail++] = i;
      }
    };
    while (front < tail) {
      const i = queue[front++],
        x = i % w,
        y = (i / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
      if (x > 0) put(i - 1);
      if (x < w - 1) put(i + 1);
      if (y > 0) put(i - w);
      if (y < h - 1) put(i + w);
    }
    if (
      edge ||
      tail < minimum ||
      x1 - x0 < 5 ||
      y1 - y0 < 5 ||
      tail / ((x1 - x0 + 1) * (y1 - y0 + 1)) < 0.15
    )
      continue;
    const mask = new Uint8Array(state.length);
    for (let i = 0; i < tail; i++) mask[queue[i]] = 1;
    loops.push({ mask, area: tail, box: [x0, y0, x1, y1] });
    ok(loops.length <= 48, '检测到过多小区域，请核对预览与批注是否是同一版本');
  }
  return loops.sort((a, b) => b.area - a.area);
}
// Report the observed stroke nearest each boundary. It may be translucent or multi-colored.
function strokeColor(input, part, ink, radius) {
  const { w, h } = input,
    [x0, y0, x1, y1] = part.box;
  const buckets = new Map();
  function observe(i) {
    if (!ink[i]) return;
    const j = 4 * i,
      r = input.data[j],
      g = input.data[j + 1],
      b = input.data[j + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const stats = buckets.get(key) || [0, 0, 0, 0];
    stats[0]++;
    stats[1] += r;
    stats[2] += g;
    stats[3] += b;
    buckets.set(key, stats);
  }
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const i = y * w + x;
      if (!part.mask[i]) continue;
      for (const step of [-1, 1, -w, w])
        if (!part.mask[i + step]) {
          for (let off = 1; off <= radius + 3; off++) {
            if (
              x + (Math.abs(step) === 1 ? step * off : 0) < 0 ||
              x + (Math.abs(step) === 1 ? step * off : 0) >= w ||
              i + off * step < 0 ||
              i + off * step >= w * h
            )
              break;
            observe(i + off * step);
          }
        }
    }
  const top = [...buckets.values()].sort((a, b) => b[0] - a[0])[0];
  return top
    ? '#' +
        top
          .slice(1)
          .map((v) =>
            Math.round(v / top[0])
              .toString(16)
              .padStart(2, '0'),
          )
          .join('')
    : null;
}
function match(work, mark, { board, frame } = {}) {
  if (frame) mark = R.crop(mark, frame);
  const { input, ref, layout, loss, refW, refH } = choose(work, mark, board);
  const { w, h } = input;
  // Estimate noise independently of pen hue. A flat PNG may contain only a few levels of contrast.
  const hist = new Uint32Array(256);
  for (let j = 0; j < input.data.length; j += 4) {
    const e = Math.max(...[0, 1, 2, 3].map((k) => Math.abs(input.data[j + k] - ref.data[j + k])));
    hist[e]++;
  }
  let noise = 0,
    sum = 0;
  while (noise < 255 && (sum += hist[noise]) < w * h * 0.86) noise++;
  const adaptive = noise === 0 ? 3 : Math.min(36, noise * 4 + 18);
  let found = [],
    radius = 0,
    threshold = 0,
    strokes;
  for (const [strong, weak] of [
    [43, 32],
    [adaptive, Math.max(3, Math.round(0.85 * adaptive))],
  ]) {
    const ink = differences(input, ref, strong, weak);
    const count = ink.reduce((s, p) => s + p, 0);
    if (count < 16 || count > w * h * 0.23) continue;
    for (const r of new Set([0, 1, 2, 4, 7, Math.max(8, Math.round(Math.min(w, h) * 0.026))])) {
      const group = loops(ink, w, h, r);
      if (group.length) {
        found = group;
        radius = r;
        threshold = strong;
        strokes = ink;
        break;
      }
    }
    if (found.length) break;
  }
  ok(found.length, '没有找到可靠的闭合圈。保留原图，可用方框、椭圆或多边形重新定位');
  const sx = w / refW,
    sy = h / refH;
  const selections = [];
  for (const part of found) {
    const [x0, y0, x1, y1] = part.box,
      cx = (x0 + x1 + 1) / 2 / sx,
      cy = (y0 + y1 + 1) / 2 / sy;
    const slot = layout.find((t) => cx >= t.x && cx < t.x + t.w && cy < t.h);
    if (!slot || (board && slot.n !== board)) continue;
    const runs = [];
    const start = Math.max(0, Math.floor(x0 / sx - slot.x - 1)),
      end = Math.min(slot.w, Math.ceil((x1 + 1) / sx - slot.x + 1));
    for (let y = Math.max(0, Math.floor(y0 / sy)); y < Math.min(slot.h, Math.ceil((y1 + 1) / sy)); y++) {
      const row = Math.floor((y + 0.5) * sy) * w;
      let from = -1;
      for (let x = start; x <= end; x++) {
        const on = x < end && part.mask[row + Math.floor((x + slot.x + 0.5) * sx)] === 1;
        if (on && from < 0) from = x;
        if (!on && from >= 0) {
          runs.push([y, from, x]);
          from = -1;
        }
      }
    }
    if (runs.length)
      selections.push({
        board: slot.n,
        g: { ...maskGeometry(runs), ink: strokeColor(input, part, strokes, radius) },
      });
  }
  ok(selections.length, '圈选未落在指定的画板内');
  const n = selections[0].board;
  ok(
    selections.every((v) => v.board === n),
    '批注跨越了多幅画板。请按画板编号分别定位',
  );
  return selection(
    work,
    n,
    selections.map((v) => v.g),
    { method: 'markup', alignmentError: round(loss), gapRadius: radius, threshold },
  );
}
module.exports = {
  geometry,
  selection,
  match,
  region,
  decodeMask,
  maskImage,
  validate,
  boardOf,
  digest,
  surface,
  candidates,
  maskGeometry,
};
