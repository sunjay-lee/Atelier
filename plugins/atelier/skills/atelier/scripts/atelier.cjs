#!/usr/bin/env node
'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  { parseArgs } = require('node:util');
const R = require('./render.cjs'),
  M = require('./mark.cjs'),
  O = require('./operations.cjs'),
  L = require('./language.cjs');
const { Atelier: A, Studio: S, Director: D } = globalThis;
const { ok } = S,
  version = '0.7.2',
  Catalog = require('./catalog.cjs'),
  Decision = require('./decision.cjs'),
  Archive = require('./archive.cjs'),
  C = require('./continuity.cjs');
const help = [
  'Atelier ' + version + ' · 在宿主对话中创作与修改图像',
  'node scripts/atelier.cjs doctor',
  'node scripts/atelier.cjs styles [关键词] [--exact] [--group art|practices|分类] [--compact]',
  'node scripts/atelier.cjs direct [INPUT] --say "本轮要求" [--intent delta.json] [--apply] [--out DIR]',
  'node scripts/atelier.cjs record INPUT --intent delta.json [--base referenceId] [--board 1]',
  'node scripts/atelier.cjs axes [关键词] [--axis color|composition|light|mood] [--compact]',
  'node scripts/atelier.cjs create scene.json [--asset id=local.png] [--out DIR]',
  'node scripts/atelier.cjs import INPUT [--board 1] [--sheet] [--out DIR]',
  'node scripts/atelier.cjs inspect INPUT',
  'node scripts/atelier.cjs brief INPUT [--board 1] [--to N] [--details]',
  'node scripts/atelier.cjs reference INPUT [--board 1] [--out DIR]',
  '在 preserve、create、import、edit、restore、add 时可分别用 --keep、--style、--color、--composition、--light、--mood 记录创作意图。省略沿用，空字符串解除该项。',
  '在 edit、restore、record、direct 中传 --base referenceId 核对当前画面与参考图是否仍匹配。',
  'direct 默认仅预演，--apply 只运行确定性操作。记录本轮意图可传 --intent 增量数组或 JSON 文件。',
  'node scripts/atelier.cjs select INPUT --mark marked.png [--frame x,y,w,h] [--out DIR]',
  'node scripts/atelier.cjs edit INPUT --say "要求" [--mark file | --selection file | --id id] [--scope object|mask]',
  'node scripts/atelier.cjs edit INPUT --plan plan.json | --image result.png [--space board|layer|crop] [--crop-bounds x,y,w,h] [--feather N]',
  'node scripts/atelier.cjs add INPUT --layers layers.json [--asset id=file]',
  'node scripts/atelier.cjs restore INPUT --id layerId --to 1 [--board 1]',
  'node scripts/atelier.cjs undo|redo INPUT [--board 1]',
  'node scripts/atelier.cjs export INPUT --format png,svg,pdf,json,layer,source,sheet [--id id]',
  'node scripts/atelier.cjs deliver FINAL_IMAGE [--format png] [--out DIR]',
  'node scripts/atelier.cjs preserve RAW_IMAGE [--title NAME] [--out DIR]',
  'node scripts/atelier.cjs recover PROJECT [--format source|png] [--board 1] [--id photo | --to N] [--out DIR]',
  'node scripts/atelier.cjs candidates GENERATED_IMAGES_DIR',
  'deliver、preserve 和 recover 可加 --expected-size 宽x高 校验尺寸，--zip 另附仅含本张图片的下载包。',
  'INPUT 可为工程目录、工程 JSON、旧版 Atelier HTML、PNG、JPEG 或 WebP。',
  '选区也支持 --box x,y,w,h，--ellipse cx,cy,rx,ry，--polygon "x,y x,y x,y" 或 --mask 二值图。',
  '所有坐标为原稿像素。画板与历史版本从 1 开始。未指定输出目录时自动创建。',
].join('\n');
const config = {};
config.zip = { type: 'boolean' };
config['expected-size'] = { type: 'string' };
config['crop-bounds'] = { type: 'string' };
config.feather = { type: 'string' };
config.pad = { type: 'string' };
for (const key of [
  'base',
  'intent',
  ...C.fields,
  'group',
  'axis',
  'out',
  'board',
  'mark',
  'frame',
  'selection',
  'box',
  'ellipse',
  'polygon',
  'mask',
  'scope',
  'say',
  'plan',
  'reason',
  'image',
  'space',
  'effect',
  'to',
  'format',
  'dpi',
  'unlock',
  'layers',
  'title',
  'region',
])
  config[key] = { type: 'string' };
for (const key of ['asset', 'font', 'id']) config[key] = { type: 'string', multiple: true };
for (const key of [
  'help',
  'apply',
  'details',
  'exact',
  'all',
  'compare',
  'sheet',
  'expand',
  'all-boards',
  'compact',
])
  config[key] = { type: 'boolean' };
const read = (file, limit = 192 * 1024 * 1024) => {
  const st = fs.statSync(file);
  ok(st.isFile() && st.size <= limit, '文件过大或不是文件');
  return fs.readFileSync(file);
};
const json = (src) => JSON.parse(/^[\[{]/.test(src.trim()) ? src : read(src).toString('utf8'));
const safe = (s) =>
  String(s)
    .replace(/[^\p{L}\p{N}_.-]/gu, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, 70) || '未命名';
function output(dir, base, files) {
  let dest;
  if (dir) {
    dest = path.resolve(dir);
    ok(!fs.existsSync(dest), '输出目录已存在，请选一个新目录。为保护版本，不会覆盖已有目录');
  } else {
    const root = path.resolve('Atelier');
    let i = 1;
    do {
      dest = path.join(root, safe(base) + '-' + String(i++).padStart(2, '0'));
    } while (fs.existsSync(dest));
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const staging = fs.mkdtempSync(path.join(path.dirname(dest), '.atelier-write-'));
  const locations = {};
  for (const [name, [filename, data]] of Object.entries(files)) {
    ok(path.basename(filename) === filename, '文件名无效');
    fs.writeFileSync(path.join(staging, filename), data, { flag: 'wx', mode: 0o600 });
    locations[name] = path.join(dest, filename);
    if (name === 'zip')
      ok(fs.readFileSync(path.join(staging, filename)).equals(data), 'ZIP 写入不完整，保留原图');
  }
  ok(!fs.existsSync(dest), '目标目录已经存在');
  fs.renameSync(staging, dest);
  return locations;
}
function readWork(input, title) {
  const p = fs.statSync(input).isDirectory() ? path.join(input, 'work.atelier.json') : input;
  const buf = read(p);
  if (buf[0] === 0x89 || buf[0] === 0xff || buf.toString('ascii', 0, 4) === 'RIFF')
    return O.fromImage(buf, title || path.parse(input).name);
  return S.load(buf.toString('utf8'));
}
function coordinates(s) {
  const list = s
    .trim()
    .split(/[，,\s]+/g)
    .map(Number);
  ok(list.every(Number.isFinite), '坐标要求用逗号或空格分开');
  return list;
}
function bindAssets(specs) {
  const assets = {};
  for (const spec of specs || []) {
    const m = spec.match(/^([a-zA-Z0-9_-]{1,80})=(.+)$/);
    ok(
      m && !['__proto__', 'prototype', 'constructor'].includes(m[1]) && !Object.hasOwn(assets, m[1]),
      '素材参数应为不重复的 key=本地文件',
    );
    const bytes = read(m[2]);
    R.decode(bytes);
    assets[m[1]] = R.dataUrl(bytes);
  }
  return assets;
}
function locate(work, o) {
  ok(
    ['mark', 'selection', 'box', 'ellipse', 'polygon', 'mask'].filter((x) => o[x] != null).length <= 1,
    '每次只传一种定位方式',
  );
  ok(!o.frame || o.mark, 'frame 仅用于批注图片');
  ok(!o.region || o.mark || o.selection, '区域编号只能配合批注或选区使用');
  if (o.region && o.mark) {
    const sel = locate(work, { ...o, region: undefined });
    const region = sel.regions[Number(o.region) - 1];
    ok(region, '没有此编号的区域');
    return M.selection(work, sel.board, [{ ...M.maskGeometry(region.runs), ink: region.ink }], {
      method: 'markup',
      sourceRegion: region.number,
    });
  }
  if (o.selection) {
    const src = fs.statSync(o.selection).isDirectory()
      ? path.join(o.selection, 'selection.json')
      : o.selection;
    const sel = M.validate(work, json(src));
    if (o.region != null) {
      const region = sel.regions[Number(o.region) - 1];
      ok(region, '没有此编号的区域');
      return M.selection(work, sel.board, [M.maskGeometry(region.runs)]);
    }
    // Recompute candidate ownership from the source. Never trust targets in an attached JSON.
    return M.selection(
      work,
      sel.board,
      sel.regions.map((g) => M.maskGeometry(g.runs)),
      { method: 'selection' },
    );
  }
  const n = o.board || work.index + 1;
  if (o.mark)
    return M.match(work, R.decode(read(o.mark)), {
      board: o.board,
      frame: o.frame ? coordinates(o.frame) : undefined,
    });
  if (o.box || o.ellipse)
    return M.region(work, n, o.box ? { box: coordinates(o.box) } : { ellipse: coordinates(o.ellipse) });
  if (o.polygon) {
    const pts = o.polygon.startsWith('[') ? JSON.parse(o.polygon) : o.polygon.split(/\s+/).map(coordinates);
    return M.region(work, n, { polygon: pts });
  }
  if (o.mask) {
    const d = M.boardOf(work, n),
      im = R.decode(read(o.mask));
    ok(d.width === im.w && d.height === im.h, '蒙版需和原作画幅一致，白色为要修改的区域');
    const runs = [];
    for (let y = 0; y < d.height; y++) {
      let l = -1;
      for (let x = 0; x <= d.width; x++) {
        const j = (y * d.width + x) * 4,
          on = x < d.width && im.data[j + 3] > 127 && im.data[j] + im.data[j + 1] + im.data[j + 2] > 381;
        if (on && l < 0) l = x;
        if (!on && l >= 0) {
          runs.push([y, l, x]);
          l = -1;
        }
      }
    }
    return M.selection(work, n, [M.maskGeometry(runs)], { method: 'mask' });
  }
}
function fromLanguage(work, o) {
  const { board, msg, box } = L.locate(work, o.say || '', o.board);
  const d = M.boardOf(work, board);
  if (box) return M.region(work, board, { box });
  const { ids } = L.resolve(d, null, o.ids, msg, { all: o.all, unlock: o.unlock });
  const img = R.render(d, { ids, forceVisible: true, fullOpacity: true }),
    runs = [];
  for (let y = 0; y < d.height; y++) {
    let l = -1;
    for (let x = 0; x <= d.width; x++) {
      const on = x < d.width && img.data[(d.width * y + x) * 4 + 3] > 0;
      if (on && l < 0) l = x;
      if (!on && l >= 0) {
        runs.push([y, l, x]);
        l = -1;
      }
    }
  }
  const selected = M.selection(work, board, [M.maskGeometry(runs)], { method: 'description' });
  selected.allowed = ids;
  selected.ambiguous = false;
  return selected;
}
function assetFile(d, id) {
  const l = S.pick(d, id);
  ok(l?.type === 'image', '原素材导出需要一个图片图层');
  const buf = R.readUrl(d.assets[l.asset]);
  return ['source.' + R.getSize(buf).mime, buf];
}
function saveSelection(work, sel, out, pad = 0) {
  ok(Number.isInteger(pad) && pad >= 0 && pad <= 16000, '留白需要指定有效像素值');
  const d = M.boardOf(work, sel.board),
    im = R.render(d),
    crop = O.extent(sel, d, pad);
  const files = {
    selection: ['selection.json', JSON.stringify(sel)],
    mask: ['mask.png', R.toPNG(M.maskImage(d, sel))],
    preview: ['marked-preview.png', R.toPNG(M.maskImage(d, sel, true))],
    reference: ['reference.png', R.toPNG(im)],
    crop: ['crop.png', R.toPNG(R.crop(im, crop))],
  };
  if (sel.allowed.length === 1 && S.pick(d, sel.allowed[0])?.type === 'image')
    files.source = assetFile(d, sel.allowed[0]);
  const paths = output(out, work.title + '-选区', files);
  return {
    ...paths,
    board: sel.board,
    revision: sel.revision,
    referenceId: sel.referenceId,
    allowed: sel.allowed,
    ambiguous: sel.ambiguous,
    method: sel.method,
    regions: sel.regions.map(({ runs, ...g }) => g),
    cropBounds: crop,
  };
}
// Prepare only the clean inputs needed for this request. The host performs
// visual grounding and generation; the returned prompt is not a receipt.
function direct(work, o) {
  const say = o.say?.trim();
  ok(say, '请提供本轮创作或修改要求');
  const allowed = [
    'say',
    'apply',
    'intent',
    'out',
    'board',
    'base',
    'mark',
    'selection',
    'frame',
    'box',
    'ellipse',
    'polygon',
    'mask',
    'pad',
    'region',
    'id',
    'ids',
    'all',
    'unlock',
    'font',
    ...C.fields,
  ];
  ok(
    Object.keys(o).every((k) => allowed.includes(k)),
    'direct 不接受该参数，请使用 edit 执行指定操作',
  );
  const marked = ['mark', 'selection', 'box', 'ellipse', 'polygon', 'mask'].some((k) => o[k] != null);
  if (!work) {
    ok(
      Object.keys(o).every((k) => ['say', 'intent', ...C.fields].includes(k)),
      '修订需要提供当前工程或图片',
    );
    return Decision.prepare(say, o);
  }
  const location = L.locate(work, say, o.board);
  const flags = { selection: marked, box: !!location.box };
  let board = location.board;
  let d = M.boardOf(work, board);
  let planned = Decision.prepare(say, o, d, flags);
  if (o.apply) ok(planned.route === 'deterministic', '只可直接执行明确的确定性修改，请先检查本轮范围');
  if (['options', 'consult', 'clarify', 'recover'].includes(planned.route)) return planned;
  // A previous selection can be stale by design when the user goes global.
  const global = planned.route === 'global';
  let sel = null;
  if (!global && planned.route !== 'record') {
    sel =
      locate(work, { ...o, board: o.board || (location.explicit ? board : undefined) }) ||
      (location.box ? M.region(work, board, { box: location.box }) : null);
    if (sel && board !== sel.board) {
      ok(!o.board && !location.explicit, '指定画板和选区不匹配，请核对范围');
      board = sel.board;
      d = M.boardOf(work, board);
      planned = Decision.prepare(say, o, d, flags);
      if (o.apply) ok(planned.route === 'deterministic', '选区所在画板需要重新确认操作方式');
    }
  }
  const { referenceId } = C.describe(d, board, M.digest(d));
  ok(o.base === undefined || o.base === referenceId, '参考图版本已变化，请重新定位');
  const next = { board, base: referenceId };
  const result = { ...planned, board, referenceId, next };
  if (planned.route === 'record') return { ...result, next: { ...next, action: 'record' } };
  const history = /^(?:请|帮我)?(撤销|重做|undo|redo)(?:上一步|上次修改)?[。！.!]?$/i.exec(say);
  if (history) {
    ok(
      !marked && !o.intent && !C.fields.some((k) => o[k] !== undefined),
      '撤销或重做使用该画板快照，不同时改变选区或意图',
    );
    next.action = /^(撤销|undo)$/i.test(history[1]) ? 'undo' : 'redo';
    if (o.apply)
      return {
        phase: planned.phase,
        route: planned.route,
        ...saveWork({ ...O.step(work, board, next.action === 'undo' ? -1 : 1), navigation: true }, o),
      };
    return result;
  }
  if (global) {
    next.action = d.layers.length === 1 && d.layers[0].type === 'image' ? 'edit' : 'layer-or-branch';
    next.scope = 'object';
    next.space = 'board';
    if (marked) result.ignoredSelection = true;
  } else {
    const local = planned.route === 'local';
    const action = Decision.actions(say);
    const flat = d.layers.length === 1 && d.layers[0].type === 'image';
    const areaTone =
      flat &&
      Decision.tone.test(action) &&
      (sel ||
        (!Decision.whole.test(action) &&
          (Decision.local.test(action) || /左侧|右侧|左边|右边|背景|前景|天空|人物/.test(action))));
    const strict = local || !!location.box || Decision.boundary.test(say) || areaTone;
    next.scope = strict ? 'mask' : 'object';
    next.action = strict && !sel ? 'locate' : 'edit';
    if (!sel && local) delete result.handoff;
    if (sel || !local) {
      try {
        const parts = Decision.clauses(location.msg);
        const compound =
          parts.length > 1 &&
          !o.ids &&
          !sel &&
          !strict &&
          !local &&
          parts.every((q) => /移|改|换|调|旋转|放大|缩小|隐藏|显示|设为/.test(q));
        const restore = !sel && !strict && !local && parts.length === 1 && /还原|恢复|退回/.test(parts[0]);
        const plan = compound || restore ? L.shortcut(d, parts, o) : undefined;
        if (plan) Object.assign(next, plan);
        else if (compound) next.action = 'plan';
        else next.ids = L.resolve(d, sel, o.ids, location.msg, { all: o.all, unlock: o.unlock }).ids;
      } catch (e) {
        if (/多个|不一致|不匹配|确认|锁定/.test(e.message))
          return {
            phase: 'revise',
            route: 'clarify',
            reason: e.message,
            board,
            referenceId,
            styles: planned.styles,
          };
        if (sel || o.ids) throw e;
        next.action = 'locate';
      }
    }
    if (local && sel) {
      next.space = 'crop';
      Decision.handoff(say, result, next.ids);
    }
  }
  if (o.apply) {
    ok(['edit', 'restore'].includes(next.action), '请先核对目标或由宿主给出完整的结构化方案');
    const edit = O.edit(work, {
      ...o,
      selection: sel,
      board,
      base: referenceId,
      scope: next.scope,
      proposal: next.proposal,
      restore: next.to,
      ...(next.to ? { ids: next.ids } : {}),
    });
    return { phase: planned.phase, route: planned.route, ...saveWork(edit, o) };
  }
  if (o.out) {
    if (sel) result.files = saveSelection(work, sel, o.out, Number(o.pad || 0));
    else {
      const bytes = R.toPNG(R.render(d));
      result.files = output(o.out, work.title + '-参考图', { reference: ['reference.png', bytes] });
      Archive.verified(result.files.reference, bytes);
    }
  }
  return result;
}
function summary(work) {
  return {
    name: work.title,
    boards: work.docs.length,
    layers: work.docs.reduce((n, d) => n + d.layers.length, 0),
    board: work.index + 1,
    version: work.docs[work.index].history.length + 1,
    revision: S.version(work.docs[work.index]),
  };
}
function inspect(work, compact) {
  return {
    ...summary(work),
    inspiration: work.inspiration,
    docs: work.docs.map((d, i) => ({
      ...C.describe(d, i + 1, M.digest(d)),
      name: d.name,
      width: d.width,
      height: d.height,
      redo: d.future.length,
      layers: d.layers.map(({ d: path, patches, ...l }) =>
        compact
          ? { id: l.id, type: l.type, name: l.name, text: l.text, locked: l.locked, visible: l.visible }
          : { ...l, retouches: patches?.length || 0 },
      ),
      notes: compact ? undefined : (d.notes || []).slice(0, d.history.length).slice(-12),
    })),
  };
}
// A local file is available for the host to attach. Only the host knows whether
// it was actually made downloadable or added to an image library.
const delivery = Archive.verified;
function deliver(input, o) {
  ok(
    Object.keys(o).every((k) => ['out', 'format', 'zip', 'expected-size'].includes(k)) &&
      (!o.format || o.format === 'png'),
    '补交仅支持原格式或 --format png，请提供已完成的图片',
  );
  const source = read(input);
  Archive.checkExpected(source, o['expected-size']);
  const { mime } = R.getSize(source),
    decoded = R.decode(source);
  const convert = o.format === 'png' && mime !== 'png';
  const data = convert ? R.toPNG(decoded) : source;
  const suffix = convert ? 'png' : mime;
  const matching =
    path.extname(input).toLowerCase() === '.' + suffix || (suffix === 'jpeg' && /\.jpg$/i.test(input));
  const files =
    o.out || convert || !matching || o.zip
      ? output(o.out, '原图下载', {
          artwork: ['artwork.' + suffix, data],
          ...(o.zip ? { zip: Archive.zipImage(data) } : {}),
        })
      : { artwork: path.resolve(input) };
  return { delivery: delivery(files.artwork, data), originalBytes: !convert, zip: files.zip };
}
function saveWork(result, o) {
  const { work, audit, before, after } = result;
  const d = work.docs[work.index],
    info = summary(work);
  if (
    !audit &&
    (d.history.length || d.future.length) &&
    (o.intent || C.fields.some((k) => o[k] !== undefined))
  )
    return saveWork(O.record(work, work.index + 1), o);
  C.update(d, o);
  if (C.snapshot(d).intent && !result.nativeOriginal && !result.imported && !result.navigation) {
    const failed = C.review(d).failed;
    ok(
      !failed.length,
      '硬约束未满足，未写入新成图。请核对 ' + failed.map((v) => v.target || v.field).join('、'),
    );
  }
  const proof = after || R.render(d);
  const files = {
    project: ['work.atelier.json', JSON.stringify(work)],
    proof: ['proof.png', R.toPNG(proof)],
  };
  if (result.auditMask) files.mask = ['mask.png', R.toPNG(M.maskImage(d, result.auditMask))];
  if (o.compare && before) files.comparison = ['comparison.png', R.toPNG(R.join([before, proof]))];
  if (o.sheet)
    files.sheet = ['sheet.png', R.toPNG(R.join(work.docs.map((a) => (a === d ? proof : R.render(a)))))];
  const saved = Archive.prepare(d, files, result.redraw);
  if (o.zip) files.zip = Archive.zipImage(files.original[1]);
  const report = {
    ...info,
    runtime: { version, node: process.versions.node },
    baseReferenceId: result.baseReferenceId ?? o.base,
    ...C.describe(d, info.board, M.digest(d)),
    audit,
    change: audit ? d.notes?.[d.history.length - 1] : undefined,
    saved,
  };
  files.report = ['report.json', JSON.stringify(report, null, 2)];
  const locations = output(o.out, work.title + '-V' + info.version, files);
  Archive.audit(locations, files, saved);
  const key = result.nativeOriginal ? 'original' : 'proof';
  return { ...report, ...locations, delivery: { ...saved[key], file: locations[key] } };
}
function exportWork(work, n, o) {
  const d = M.boardOf(work, n),
    files = {};
  let im;
  const current = () => (im ??= R.render(d));
  for (const format of (o.format || 'png,svg,json').split(',')) {
    if (format === 'png') files.png = ['artwork.png', R.toPNG(current())];
    else if (format === 'svg') files.svg = ['artwork.svg', A.svg(d)];
    else if (format === 'json') files.json = ['work.atelier.json', JSON.stringify(work)];
    else if (format === 'sheet')
      files.sheet = [
        'sheet.png',
        R.toPNG(R.join(work.docs.map((a) => (a === d ? current() : R.render(a))))),
      ];
    else if (format === 'pdf')
      files.pdf = [
        'proof.pdf',
        R.pdf(
          o['all-boards'] ? work.docs.map((a) => (a === d ? current() : R.render(a))) : [current()],
          Number(o.dpi || 150),
        ),
      ];
    else if (format === 'layer') {
      ok(o.ids?.length && o.ids.every((id) => S.pick(d, id)), '请指定要导出的图层');
      files.layer = ['layer.png', R.toPNG(R.render(d, { ids: o.ids, forceVisible: true }))];
    } else if (format === 'source') {
      ok(o.ids?.length === 1, '请指定原素材所在的图片层');
      files.source = assetFile(d, o.ids[0]);
    } else throw Error('不支持的导出格式 ' + format);
  }
  const locations = output(o.out, work.title + '-导出', files);
  return {
    board: n,
    files: locations,
    ...(locations.png ? { delivery: delivery(locations.png, files.png[1]) } : {}),
  };
}
async function run(argv) {
  const { values: o, positionals } = parseArgs({
    args: argv,
    options: config,
    allowPositionals: true,
    strict: true,
  });
  const [command, input, ...extra] = positionals;
  if (!command || o.help || command === 'help') return { help };
  if (o.base !== undefined)
    ok(['edit', 'restore', 'record', 'direct'].includes(command), '参考图校验只能用于修改或记录');
  if (o.intent !== undefined || C.fields.some((k) => o[k] !== undefined))
    ok(
      ['preserve', 'create', 'import', 'edit', 'restore', 'add', 'record', 'direct'].includes(command),
      '本操作不接受保留内容或视觉方向',
    );
  if (command === 'styles' || command === 'axes') return Catalog.lookup(command, positionals.slice(1), o);
  ok(o.group === undefined && o.axis === undefined, '--group 和 --axis 仅供查询');
  if (o.intent !== undefined) {
    o.intent = json(o.intent);
    ok(Array.isArray(o.intent) && o.intent.length, '需要意图变更数组');
  }
  if (o.apply) ok(command === 'direct' && input, '--apply 需要 direct 和当前工程');
  if (o.details) ok(command === 'brief', '--details 只用于查看意图');
  if (o.exact) ok(command === 'styles', '--exact 只用于风格查询');
  if (command === 'direct' && !input) return direct(null, o);
  await R.init();
  for (const p of o.font || []) R.addFont(p);
  if (command === 'doctor') {
    const w = O.scene({
      title: '测试',
      width: 240,
      height: 180,
      paper: 'none',
      layers: [{ type: 'text', id: 't', x: 120, y: 90, size: 58, text: '图像', family: 'serif' }],
    });
    const im = R.render(w.docs[0]);
    ok(
      im.data.some((v, i) => i % 4 === 3 && v > 80),
      '中文字体未加载',
    );
    const test = O.edit(w, { ids: ['t'], say: '向左移 10 像素' });
    ok(test.audit.changed > 0 && test.audit.outside === 0, '像素审计失败');
    const named = Catalog.lookup('styles', ['水墨 × 木刻'], { exact: true });
    ok(named.count === 2 && !named.unmatched.length, '精确名称索引不完整');
    return {
      skill: path.basename(path.resolve(__dirname, '..')) === 'atelier-local' ? 'atelier-local' : 'atelier',
      entry: fs.realpathSync(__filename),
      platform: process.platform,
      exactStyles: true,
      version,
      ok: true,
      node: process.versions.node,
      nodePath: process.execPath,
      render: 'offline',
      chinese: true,
      scopeAudit: true,
      imageGeneration: 'host',
      catalog: { ...Catalog.lookup('styles').counts, axes: Catalog.lookup('axes').counts },
    };
  }
  ok(input && !extra.length, '需要一个输入文件或工程目录。使用 help 查看命令');
  if (o.zip || o['expected-size'] !== undefined)
    ok(
      ['deliver', 'preserve', 'recover'].includes(command),
      '下载校验选项仅适用于 deliver、preserve 和 recover',
    );
  if (command === 'deliver') return deliver(input, o);
  if (command === 'candidates') return Archive.candidates(input, read);
  if (command === 'preserve') {
    ok(
      Object.keys(o).every((k) =>
        ['out', 'title', 'zip', 'expected-size', 'intent', ...C.fields].includes(k),
      ),
      '原件保存仅支持图片文件、名称和新目录及下载校验选项',
    );
    const data = read(input);
    Archive.checkExpected(data, o['expected-size']);
    const work = O.fromImage(data, o.title || path.parse(input).name);
    const result = saveWork({ work, nativeOriginal: true }, o);
    ok(read(result.original).equals(data), '副本与输入文件不一致');
    return result;
  }
  if (o.board != null) {
    o.board = Number(o.board);
    ok(Number.isInteger(o.board) && o.board > 0, '画板编号无效');
  }
  if (o.id)
    o.ids = o.id
      .flatMap((x) => x.split(','))
      .map((s) => s.trim())
      .filter(Boolean);
  if (command === 'recover') return Archive.recover(input, o, { read, readWork, output });
  if (o.scope) ok(['object', 'mask'].includes(o.scope), 'scope 仅支持 object 或 mask');
  if (o.space) ok(['layer', 'board', 'crop'].includes(o.space), 'space 仅支持 layer、board 或 crop');
  if (command === 'create') {
    const spec = json(input);
    const data =
      spec.format === 'atelier.work/1'
        ? S.load(spec)
        : spec.format === 'atelier.idea/1'
          ? D.compose(spec, spec.preferences)
          : O.scene(spec, bindAssets(o.asset));
    return saveWork({ work: data }, o);
  }
  const work = readWork(input, o.title),
    n = o.board || work.index + 1;
  M.boardOf(work, n);
  if (command === 'direct') return direct(work, o);
  if (command === 'inspect') return inspect(work, o.compact);
  if (command === 'brief') {
    ok(
      Object.keys(o).every((k) => ['board', 'to', 'details'].includes(k)),
      '只读创作记录只接受画板和版本',
    );
    const d = M.boardOf(work, n);
    const currentVersion = d.history.length + 1;
    const version = o.to === undefined ? currentVersion : Number(o.to);
    const state = C.snapshot(d, version);
    return {
      board: n,
      currentVersion,
      version,
      ...state,
      ...(o.details ? { intent: C.details(state) } : {}),
    };
  }
  if (command === 'reference') {
    ok(
      Object.keys(o).every((k) => ['board', 'out', 'font'].includes(k)),
      '参考图需使用无标注的完整画板',
    );
    const d = M.boardOf(work, n);
    const data = R.toPNG(R.render(d));
    const paths = output(o.out, work.title + '-参考图', { reference: ['reference.png', data] });
    return { ...C.describe(d, n, M.digest(d)), reference: Archive.verified(paths.reference, data) };
  }
  if (command === 'import') {
    work.index = n - 1;
    if (o.title) work.title = o.title;
    return saveWork({ work, imported: true }, o);
  }
  if (command === 'record') {
    ok(
      Object.keys(o).every((k) => ['board', 'out', 'intent', 'base', ...C.fields].includes(k)),
      '只记录创作意图，不接受图像操作',
    );
    ok(o.intent || C.fields.some((k) => o[k] !== undefined), '未提供意图变更');
    return saveWork(O.record(work, n, o.base), o);
  }
  if (command === 'export') return exportWork(work, n, o);
  if (command === 'select')
    return saveSelection(work, locate(work, o) || fromLanguage(work, o), o.out, Number(o.pad || 0));
  if (command === 'add') return saveWork(O.add(work, n, json(o.layers || '[]'), bindAssets(o.asset)), o);
  if (command === 'undo' || command === 'redo')
    return saveWork({ ...O.step(work, n, command === 'undo' ? -1 : 1), navigation: true }, o);
  if (command === 'edit' || command === 'restore') {
    const selection = locate(work, o);
    if (command === 'restore') ok(o.to != null, '还原需要 --to 目标版本，初版为 1');
    const methods = ['plan', 'image', 'effect', 'to'].filter((k) => o[k] != null);
    ok(methods.length <= 1, '请一次只选一种修改操作');
    ok(o.say || methods.length, '缺少改动说明、修改方案或新素材');
    ok(!o.expand || (o.image && selection), '扩展只用于明确选区内的图像重绘');
    const options = {
      ...o,
      selection,
      proposal: o.plan ? json(o.plan) : undefined,
      image: o.image ? read(o.image) : undefined,
      restore: o.to == null ? undefined : Number(o.to),
    };
    if (o['crop-bounds'] != null) options.cropBounds = coordinates(o['crop-bounds']);
    if (o.feather != null) options.feather = Number(o.feather);
    if (o.effect) {
      const [effect, value] = o.effect.split(':');
      options.paint = { effect, value: effect === 'tint' ? value : Number(value) };
    }
    return saveWork({ ...O.edit(work, options), redraw: options.image }, o);
  }
  throw Error('未知命令。使用 help 查看用法');
}
if (require.main === module)
  run(process.argv.slice(2))
    .then((value) => {
      console.log(JSON.stringify(value, null, 2));
    })
    .catch((e) => {
      const msg =
        e.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' ? '未知参数。' + e.message : e.message || String(e);
      console.error(JSON.stringify({ ok: false, error: msg }));
      process.exitCode = 1;
    });
module.exports = { run, readWork, version };
