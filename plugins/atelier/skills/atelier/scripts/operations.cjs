'use strict';
const R = require('./render.cjs'),
  M = require('./mark.cjs'),
  L = require('./language.cjs');
require('./director.cjs');
const C = require('./continuity.cjs');
const Decision = require('./decision.cjs');
const { Atelier: A, Studio: S, Director: D } = globalThis;
const { ok, clamp, round } = S;
function layer(a, idx, assets) {
  const L = {
    id: 'l' + (idx + 1),
    name: a.name || a.id || '元素 ' + (idx + 1),
    x: 0,
    y: 0,
    scale: 1,
    rotation: 0,
    visible: true,
    locked: false,
    opacity: 1,
    fill: '#202020',
    ...a,
  };
  if (L.type === 'text') {
    L.size = L.size ?? 64;
    L.weight = L.weight ?? 500;
    L.spacing = L.spacing ?? 0;
    if (!L.family || Object.hasOwn(S.family, L.family)) L.family = S.family[L.family || 'sans'];
  }
  if (L.type === 'image' && Object.hasOwn(assets, L.asset)) {
    const { w, h } = R.getSize(R.readUrl(assets[L.asset]));
    L.w = L.w ?? (L.h ? round((L.h * w) / h) : w);
    L.h = L.h ?? round((L.w * h) / w);
  }
  return L;
}
function scene(spec, assets = {}) {
  ok(spec && typeof spec === 'object' && !Array.isArray(spec), '创作方案应为对象');
  const docs = (spec.boards || [spec]).map((v, i) => {
    const width = v.width ?? spec.width ?? 1200,
      height = v.height ?? spec.height ?? 1600;
    R.dimensions(width, height);
    ok(Array.isArray(v.layers), '创作方案缺少 layers');
    const refs = {};
    for (const l of v.layers)
      if (l.type === 'image' && Object.hasOwn(assets, l.asset)) refs[l.asset] = assets[l.asset];
    const layers = v.layers.map((l, j) => layer(l, j, refs));
    const paper = v.paper ?? spec.paper ?? '#ffffff';
    if (paper !== 'none' && !layers.some((l) => l.id === 'paper'))
      layers.unshift(
        layer(
          {
            id: 'paper',
            type: 'rect',
            name: '背景',
            x: width / 2,
            y: height / 2,
            w: width,
            h: height,
            fill: paper,
            locked: true,
          },
          0,
          refs,
        ),
      );
    return A.check({
      format: 'atelier/1',
      name: v.name || v.title || spec.title || '画板 ' + (i + 1),
      width,
      height,
      layers,
      assets: refs,
      history: [],
      future: [],
      notes: [],
      ...(v.guidance || spec.guidance ? { guidance: C.clean({ ...spec.guidance, ...v.guidance }) } : {}),
      revision: 0,
    });
  });
  return S.load({
    format: 'atelier.work/1',
    title: spec.title || docs[0].name,
    docs,
    index: 0,
    inspiration: spec.inspiration,
  });
}
function fromImage(buffer, title = '图像') {
  const { w, h } = R.getSize(buffer);
  R.decode(buffer);
  return scene(
    {
      title,
      width: w,
      height: h,
      paper: 'none',
      layers: [{ id: 'photo', name: '原始图像', type: 'image', x: w / 2, y: h / 2, w, h, asset: 'base' }],
    },
    { base: R.dataUrl(buffer) },
  );
}
function changedIds(a, b) {
  const ids = new Set([...a.layers, ...b.layers].map((l) => l.id));
  return [...ids].filter((id) => JSON.stringify(S.pick(a, id)) !== JSON.stringify(S.pick(b, id)));
}
function audit(prev, next, ids, before, after, selection) {
  ok(before.w === after.w && before.h === after.h, '前后尺寸不一致');
  const size = before.w * before.h;
  const allowed = selection ? M.decodeMask(prev, selection) : new Uint8Array(size);
  if (!selection) {
    for (const d of [prev, next]) {
      const active = ids.filter((id) => S.pick(d, id));
      if (!active.length) continue;
      const im = R.render(d, { ids: active, fullOpacity: true, forceVisible: true });
      for (let i = 0; i < size; i++) if (im.data[4 * i + 3]) allowed[i] = 1;
      for (const i of im.residual || []) allowed[i] = 1;
    }
  }
  ok(
    changedIds(prev, next).every((id) => ids.includes(id)),
    '保护范围内的其他图层发生变化',
  );
  let changed = 0,
    outside = 0,
    area = 0;
  let x0 = before.w,
    y0 = before.h,
    x1 = -1,
    y1 = -1;
  const a = before.data,
    b = after.data;
  for (let i = 0, j = 0; i < size; i++, j += 4) {
    if (allowed[i]) area++;
    if (a[j] === b[j] && a[j + 1] === b[j + 1] && a[j + 2] === b[j + 2] && a[j + 3] === b[j + 3]) continue;
    if (!allowed[i]) outside++;
    changed++;
    const x = i % before.w,
      y = Math.floor(i / before.w);
    x0 = Math.min(x, x0);
    x1 = Math.max(x, x1);
    y0 = Math.min(y, y0);
    y1 = Math.max(y, y1);
  }
  ok(outside === 0, '未写入新版本，保护区有 ' + outside + ' 个越界像素');
  return {
    scope: selection ? 'mask' : 'object',
    ids,
    area,
    changed,
    outside,
    protected: size - area,
    bounds: changed ? [x0, y0, x1 - x0 + 1, y1 - y0 + 1] : null,
  };
}
function complete(work, board, next, ids, selection, note = {}, restore) {
  const prev = M.boardOf(work, board);
  const before = R.render(prev),
    after = R.render(next);
  const report = audit(prev, next, ids, before, after, selection);
  const result = {
    ...work,
    docs: work.docs.map((d, i) => (i === board - 1 ? next : d)),
    index: board - 1,
    sel: work.sel.map((s, i) => (i === board - 1 ? ids[0] || '' : s)),
  };
  if (next.history.length > prev.history.length && next.notes) {
    next.notes[next.history.length - 1] = {
      ...next.notes[next.history.length - 1],
      ...note,
      ids,
      ...C.inherit(prev, ids, restore),
    };
  }
  return { work: result, board, audit: report, before, after };
}
function add(work, board, items, assets = {}) {
  const d = M.boardOf(work, board);
  ok(Array.isArray(items) && items.length > 0 && items.length < 300, '请提供要添加的图层');
  ok(
    Object.keys(assets).every((id) => !Object.hasOwn(d.assets, id)),
    '请为新素材选用独立编号',
  );
  const refs = { ...d.assets, ...assets },
    layers = items.map((e, i) => layer(e, d.layers.length + i, refs));
  const next = A.apply(
    { ...d, assets: refs },
    layers.map((l) => ({ add: l })),
  );
  next.revision = S.version(d) + 1;
  next.notes = (d.notes || []).slice(0, d.history.length);
  return complete(
    work,
    board,
    next,
    layers.map((l) => l.id),
    null,
    { message: '添加元素', reply: '新增 ' + layers.length + ' 项', method: 'add' },
  );
}
function record(work, board, base) {
  const d = M.boardOf(work, board);
  if (base !== undefined)
    ok(C.describe(d, board, M.digest(d)).referenceId === base, '参考图已变化，请核对当前版本');
  const next = {
    ...d,
    history: [...d.history, d.layers],
    future: [],
    revision: S.version(d) + 1,
    notes: (d.notes || []).slice(0, d.history.length),
  };
  return complete(work, board, next, [], null, {
    method: 'intent',
    message: '只更新创作记录',
    reply: '画面未修改',
  });
}
function step(work, board, dir) {
  const prev = M.boardOf(work, board),
    next = S.navigate(prev, dir),
    ids = changedIds(prev, next);
  const before = R.render(prev),
    after = R.render(next);
  const result = { ...work, index: board - 1, docs: work.docs.map((d, i) => (i === board - 1 ? next : d)) };
  return { work: result, board, audit: audit(prev, next, ids, before, after, null), before, after };
}
function asLayer(d, a, buf) {
  const im = R.getSize(buf);
  ok(Math.abs(im.w / im.h / (a.w / a.h) - 1) < 0.06, '重绘图与原素材比例不符，请按原图比例重试');
  const rendered = R.render({
    ...d,
    layers: [{ ...a, asset: 'input', patches: [], visible: true, opacity: 1 }],
    assets: { input: R.dataUrl(buf) },
  });
  return rendered;
}
function extent(selection, d, pad = 0) {
  const b = selection.regions.map((g) => M.maskGeometry(g.runs).bounds);
  const x = Math.max(0, Math.min(...b.map((a) => a[0])) - pad),
    y = Math.max(0, Math.min(...b.map((a) => a[1])) - pad);
  return [
    x,
    y,
    Math.min(d.width, Math.max(...b.map((a) => a[0] + a[2])) + pad) - x,
    Math.min(d.height, Math.max(...b.map((a) => a[1] + a[3])) + pad) - y,
  ];
}
function alignedImage(d, a, bytes, sel, space, cropBounds) {
  if (space === 'layer') return asLayer(d, a, bytes);
  ok(space === 'board' || space === 'crop', '图像坐标系应为 board、layer 或 crop');
  const area = extent(sel, d);
  const im = R.decode(bytes),
    [x, y, w, h] = space === 'crop' ? cropBounds || area : [0, 0, d.width, d.height];
  if (cropBounds)
    ok(
      cropBounds.length === 4 &&
        cropBounds.every(Number.isInteger) &&
        x >= 0 &&
        y >= 0 &&
        x + w <= d.width &&
        y + h <= d.height &&
        x <= area[0] &&
        y <= area[1] &&
        x + w >= area[0] + area[2] &&
        y + h >= area[1] + area[3],
      '裁片范围需要在原画面内，且完整覆盖选区',
    );
  ok(
    Math.abs(im.w / im.h / (w / h) - 1) < 0.06,
    '回图与指定区域比例不符，请确认是整幅图、素材还是选区裁片',
  );
  const output = R.scale(im, w, h);
  if (space === 'board') return output;
  const canvas = R.blank(d.width, d.height);
  R.blit(canvas, output, x, y);
  return canvas;
}
// Distance inside the editable pixels. Feathering never dilates the user's mask.
function inset(mask, stride, [x, y, w, h], radius) {
  const a = new Float32Array(w * h);
  for (let v = 0; v < h; v++)
    for (let u = 0; u < w; u++) {
      const i = v * w + u;
      if (!mask[(v + y) * stride + x + u]) continue;
      a[i] =
        u && v
          ? Math.min(
              radius,
              a[i - 1] + 1,
              a[i - w] + 1,
              a[i - w - 1] + Math.SQRT2,
              u + 1 < w ? a[i - w + 1] + Math.SQRT2 : 1,
            )
          : 1;
    }
  for (let v = h - 1; v >= 0; v--)
    for (let u = w - 1; u >= 0; u--) {
      const i = v * w + u;
      if (a[i])
        a[i] =
          u + 1 < w && v + 1 < h
            ? Math.min(
                a[i],
                a[i + 1] + 1,
                a[i + w] + 1,
                a[i + w + 1] + Math.SQRT2,
                u ? a[i + w - 1] + Math.SQRT2 : 1,
              )
            : 1;
    }
  return a;
}
function blur(img, radius) {
  const r = clamp(Math.round(radius), 1, 34),
    { w, h } = img;
  let src = img.data;
  for (const axis of [0, 1]) {
    const dest = Buffer.alloc(src.length),
      step = axis === 0 ? 1 : w,
      len = axis === 0 ? w : h,
      count = axis === 0 ? h : w;
    for (let a = 0; a < count; a++) {
      const start = axis === 0 ? a * w : a;
      for (let c = 0; c < 4; c++) {
        let sum = 0;
        for (let k = -r; k < len; k++) {
          if (k + r < len) sum += src[(start + (k + r) * step) * 4 + c];
          if (k > r) sum -= src[(start + (k - r - 1) * step) * 4 + c];
          if (k >= 0)
            dest[(start + k * step) * 4 + c] = Math.round(
              sum / (Math.min(k + r, len - 1) - Math.max(k - r, 0) + 1),
            );
        }
      }
    }
    src = dest;
  }
  return { w, h, data: src };
}
function color(input, j, effect, value, a) {
  const luma = 0.2126 * input[j] + 0.7152 * input[j + 1] + 0.0722 * input[j + 2];
  const rgb = [];
  for (let k = 0; k < 3; k++) {
    const n = input[j + k];
    let v = n;
    if (effect === 'gray') v = luma;
    else if (effect === 'light') v = n + value * 2.55;
    else if (effect === 'contrast') v = (n - 128) * (1 + value / 100) + 128;
    else if (effect === 'saturation') v = luma + (n - luma) * (1 + value / 100);
    else if (effect === 'tint') {
      const tone = parseInt(value.slice(1 + k * 2, 3 + k * 2), 16);
      v = a.type === 'image' ? (luma / 200) * tone + Math.max(0, luma - 200) * 0.5 : tone;
    } else throw Error('不支持该局部操作');
    rgb.push(clamp(Math.round(v), 0, 255));
  }
  return rgb;
}
// Peel later edits from the selected pixels. Painting a rendered "old image" back
// would recomposite antialiased boundaries twice and cannot restore transparency.
function peel(d, a, prev, mask) {
  const first = prev.patches || [],
    all = a.patches || [];
  const base = (l) =>
    JSON.stringify(
      Object.entries(l).filter(
        ([key]) =>
          !['x', 'y', 'rotation', 'scale', 'opacity', 'patches', 'locked', 'visible'].includes(key),
      ),
    );
  if (
    first.length >= all.length ||
    base(prev) !== base(a) ||
    JSON.stringify(first) !== JSON.stringify(all.slice(0, first.length))
  )
    return null;
  const keep = [...first],
    assets = { ...d.assets };
  let changed = false;
  for (const p of all.slice(first.length)) {
    const raw = R.decode(R.readUrl(assets[p.asset]));
    const theta = (((a.rotation || 0) - p.angle) * Math.PI) / 180;
    const scale = (a.scale || 1) / p.zoom;
    const co = Math.cos(theta) * scale,
      si = Math.sin(theta) * scale;
    let erased = 0,
      survived = 0;
    for (let v = 0; v < raw.h; v++)
      for (let u = 0; u < raw.w; u++) {
        const j = (v * raw.w + u) * 4;
        if (!raw.data[j + 3]) continue;
        const x = p.x + ((u + 0.5) * p.w) / raw.w - p.ox,
          y = p.y + ((v + 0.5) * p.h) / raw.h - p.oy;
        const sx = Math.floor((a.x || 0) + x * co - y * si),
          sy = Math.floor((a.y || 0) + y * co + x * si);
        if (sx >= 0 && sy >= 0 && sx < d.width && sy < d.height && mask[sy * d.width + sx]) {
          raw.data.fill(0, j, j + 4);
          erased++;
        } else survived++;
      }
    if (!erased) {
      keep.push(p);
      continue;
    }
    changed = true;
    if (survived) {
      let key = 'cut_' + (S.version(d) + 1) + '_' + keep.length;
      while (Object.hasOwn(assets, key)) key += '_';
      assets[key] = R.dataUrl(R.toPNG(raw), 'png');
      keep.push({ ...p, asset: key });
    }
  }
  if (!changed) return null;
  const next = structuredClone(d);
  next.assets = assets;
  next.history.push(next.layers);
  next.layers = next.layers.map((l) => (l.id === a.id ? { ...l, patches: keep } : l));
  next.future = [];
  next.revision = S.version(d) + 1;
  next.notes = (d.notes || []).slice(0, d.history.length);
  return A.check(next);
}
function patch(d, r, sel, id, options, info) {
  const a = S.pick(d, id),
    from = R.render(d, { ids: [id], fullOpacity: true, forceVisible: true });
  const box = extent(sel, d),
    [x, y, w, h] = box;
  const out = R.blank(w, h),
    mask = M.decodeMask(d, sel);
  const { image, space, paint, restore, feather = 0, cropBounds } = options;
  ok(!cropBounds || (image && space === 'crop'), '指定裁片范围需使用 crop 模式回图');
  ok(
    Number.isInteger(feather) && feather >= 0 && feather <= 256 && (!feather || restore == null),
    '羽化半径应为 0 至 256 像素，局部恢复不支持羽化',
  );
  const ramp = feather ? inset(mask, d.width, box, feather) : null;
  let replacement;
  if (image)
    replacement = alignedImage(
      d,
      a,
      image,
      sel,
      space ?? (a.type === 'image' ? 'layer' : 'board'),
      cropBounds,
    );
  else if (restore != null) {
    const old = A.at(d, restore - 1),
      prev = S.pick(old, id);
    ok(prev, '所选版本不包含该项');
    const removed = peel(d, a, prev, mask);
    if (removed) return removed;
    // Restore the old content in today's position. Later moves must not be undone.
    const aligned = { ...prev, x: a.x, y: a.y, rotation: a.rotation, scale: a.scale };
    replacement = R.render({ ...old, layers: [aligned] }, { fullOpacity: true, forceVisible: true });
  } else if (paint?.effect === 'blur') replacement = blur(from, paint.value);
  else ok(paint, '圈内修改需要局部调色描述或重绘素材');
  let painted = 0;
  for (let v = 0; v < h; v++)
    for (let u = 0; u < w; u++) {
      const pos = (y + v) * d.width + x + u;
      if (!mask[pos]) continue;
      const j = pos * 4,
        k = (v * w + u) * 4,
        alpha = from.data[j + 3];
      if (alpha < 2 && !options.expand) continue;
      let rgb, opacity;
      if (replacement) {
        opacity = replacement.data[j + 3];
        if (!opacity) continue;
        rgb = replacement.data.subarray(j, j + 3);
      } else {
        rgb = color(from.data, j, paint.effect, paint.value, a);
        opacity = 255;
      }
      out.data[k] = rgb[0];
      out.data[k + 1] = rgb[1];
      out.data[k + 2] = rgb[2];
      const amount = options.expand ? opacity : Math.min(alpha, opacity);
      out.data[k + 3] = ramp ? Math.round(amount * Math.min(1, ramp[v * w + u] / feather)) : amount;
      painted++;
    }
  ok(painted, '圈内没有目标对象的可见像素');
  return S.material(
    d,
    r,
    id,
    R.dataUrl(R.toPNG(out), 'png'),
    { x, y, w, h, ox: a.x ?? 0, oy: a.y ?? 0, angle: a.rotation ?? 0, zoom: a.scale ?? 1 },
    info,
  );
}
function edit(work, options = {}) {
  const { selection, say = '', ids, proposal, unlock, image, restore } = options;
  if (selection) M.validate(work, selection);
  if (options.board && selection) ok(options.board === selection.board, '指定画板和选区不匹配');
  const { board, msg, box } = L.locate(work, say, selection?.board || options.board);
  const d = M.boardOf(work, board),
    sel = selection || (box ? M.region(work, board, { box }) : null);
  if (options.base !== undefined)
    ok(
      options.base === C.describe(d, board, M.digest(d)).referenceId,
      '参考图对应的画板、版本或保留内容已变化。请重新取得当前参考图',
    );
  if (image && C.snapshot(d).intent)
    ok(
      options.base !== undefined || !!selection?.referenceId,
      '工程已有结构化约束，回图需要当前参考图 --base 或与其绑定的选区',
    );
  const fromPlan = Array.isArray(proposal?.ops) ? proposal.ops.map((x) => x.id) : undefined;
  const target = L.resolve(d, sel, ids || fromPlan, msg, { all: options.all, unlock });
  const chosen = target.ids;
  const a = S.pick(d, chosen[0]);
  // Read scope from the unabridged request, before removing protected trailing clauses.
  const boundary =
    /只(?:修改|改|在|动|有)?(?:圈|框|选区|蒙版)(?:内|里)|(?:圈|框|选区|蒙版)(?:以)?外.{0,20}(?:不|别|保持|保留)|限于(?:圈|框|选区)内|只改这里|outside (?:the )?(?:mask|selection)/i.test(
      say,
    );
  const detail =
    /(?:头发|衬衫|衣服|衣袖|皮肤|袖子|天空|海面|地面|眼睛|脸部|五官|水面|鞋子|头部|前景|局部)/.test(
      target.command,
    );
  const insidePhoto =
    a.type === 'image' && (detail || (a.id === 'photo' && /(?:人物|舞者|人像|背景|剪影|主体)/.test(msg)));
  ok(!insidePhoto || sel, '需要宿主根据原图和口述定位局部，按区域或蒙版执行。未改动整张图片');
  if (
    image &&
    !sel &&
    a.id === 'photo' &&
    Decision.local.test(say) &&
    !Decision.whole.test(Decision.actions(say))
  )
    throw Error('局部回图需要先定位选区，未覆盖整幅图片');
  const exact = target.command.replace(/(?:顶部|上面|下面|左边|右边|中央|中间)的/g, '');
  const paintText = exact.replace(
    /(?:黑圆|红方块|方块|圆形|标题|纸张|背景|长条|头发|衬衫|衣服|衣袖|皮肤|袖子|天空|海面|地面|底色|的)/g,
    '',
  );
  const paint = options.paint || D.localPaint(paintText);
  const strict =
    options.scope === 'mask' ||
    !!box ||
    boundary ||
    insidePhoto ||
    !!(!options.scope && sel && (image || (a.type === 'image' && paint)));
  ok(!options.cropBounds || (strict && image && options.space === 'crop'), '请仅在蒙版裁片回图时指定范围');
  ok(options.feather == null || strict, '羽化只适用于局部边界');
  ok(!(strict && options.scope === 'object'), '整层修改与口述的局部范围冲突，请以选区边界为准');
  ok(!strict || sel, '需要圈内边界。也可从文字描述确定范围后用几何坐标定位');
  const r = { allowed: chosen, revision: S.version(d), scope: strict ? 'mask' : 'selection', unlock };
  S.active(d, r);
  let next,
    plan = proposal,
    info = {
      message: say || options.reason || '局部修改',
      reply: '更新 ' + chosen.length + ' 项',
      method: 'object',
      ids: chosen,
    };
  if (!image && !proposal && !strict && restore == null && !options.paint) plan = S.plan(d, r, exact);
  if (proposal) ok(proposal.revision === r.revision, '方案版本已过期');
  if (restore != null)
    ok(
      Number.isInteger(restore) && restore >= 1 && restore <= d.history.length + 1,
      '请指定已有版本，首版为 1',
    );
  const needPaint = !!(paint && (!plan || a.type === 'image' || strict || options.paint));
  let auditMask = null;
  if (strict || (!image && needPaint && restore == null)) {
    ok(chosen.length === 1, '局部调色和重绘一次只处理一个目标，请明确对象');
    const area = sel && strict ? sel : { regions: [M.geometry(d, { box: [0, 0, d.width, d.height] })] };
    if (paint && paint.effect === 'tint')
      ok(typeof paint.value === 'string' && /^#[a-f0-9]{6}$/i.test(paint.value), '颜色无效');
    else if (paint)
      ok(
        ['blur', 'light', 'saturation', 'contrast', 'gray'].includes(paint.effect) &&
          Number.isFinite(paint.value) &&
          Math.abs(paint.value) <= 100,
        '局部调整参数无效',
      );
    ok(!proposal, '圈内模式不接受整层修改，请使用局部操作');
    auditMask = strict ? area : null;
    info.method = image ? 'inpaint' : restore != null ? 'restore-region' : 'paint';
    info.reply = image
      ? '已合入重绘区域'
      : restore != null
        ? '局部恢复到第 ' + restore + ' 版'
        : '已调整指定区域';
    next = patch(d, r, area, chosen[0], { ...options, paint }, info);
  } else if (image) {
    ok(chosen.length === 1 && a.type === 'image', '整项替换需要指定一个图片对象');
    const decoded = R.decode(image);
    if (options.space === 'board') {
      ok(
        a.w === d.width &&
          a.h === d.height &&
          a.x === d.width / 2 &&
          a.y === d.height / 2 &&
          !(a.rotation || 0) &&
          (a.scale ?? 1) === 1,
        '整幅回图只适用于对齐画板的图像层。其他素材请使用 layer 坐标',
      );
      ok(
        decoded.w === d.width && decoded.h === d.height,
        '整幅回图尺寸与当前画板不同。请核对版本和尺寸，不要把缩略图当原图',
      );
    }
    ok(options.space !== 'crop', '裁片回图需要明确的局部选区');
    info.method = 'replace';
    info.reply = '已替换独立素材';
    next = S.material(d, r, a.id, R.dataUrl(image), null, info);
  } else if (restore != null) {
    info.method = 'restore';
    info.reply = '只恢复所选对象至第 ' + restore + ' 版';
    next = S.restore(d, r, restore - 1, info);
  } else {
    ok(plan, '需要宿主 AI 理解这句要求，提交结构化方案；涉及新内容时请使用宿主生图或重绘');
    info.method = plan.restore != null ? 'restore' : proposal ? 'plan' : 'instruction';
    if (proposal && options.reason) info.message = options.reason;
    next = S.apply(d, r, plan, info);
    info.reply = S.describe(d, plan) || '已按要求修改';
  }
  const affected = changedIds(d, next);
  ok(affected.length, '没有可见或结构变化');
  const restored = strict ? undefined : (restore ?? (plan?.restore != null ? plan.restore + 1 : undefined));
  const result = complete(work, board, next, affected, auditMask, info, restored);
  if (auditMask) result.auditMask = auditMask;
  result.baseReferenceId = C.describe(d, board, M.digest(d)).referenceId;
  if (image || needPaint || strict)
    ok(result.audit.changed, '圈内没有实际像素变化，请检查回图对齐和可见性');
  return result;
}
module.exports = { edit, record, step, audit, scene, fromImage, add, extent, changedIds, complete };
