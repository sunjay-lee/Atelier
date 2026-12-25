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
  version = '0.4.0',
  Archive = require('./archive.cjs'),
  C = require('./continuity.cjs');
const help = [
  'Atelier ' + version + ' · 在宿主对话中创作与修改图像',
  'node scripts/atelier.cjs doctor',
  'node scripts/atelier.cjs styles [关键词]',
  'node scripts/atelier.cjs create scene.json [--asset id=local.png] [--out DIR]',
  'node scripts/atelier.cjs import INPUT [--board 1] [--sheet] [--out DIR]',
  'node scripts/atelier.cjs inspect INPUT',
  'node scripts/atelier.cjs reference INPUT [--board 1] [--out DIR]',
  '在 preserve、create、import、edit、restore、add 时可用 --keep 和 --style 记录需要延续的内容和视觉方向。',
  '在 edit、restore 中传 --base referenceId 核对当前画面与参考图是否仍匹配。',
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
  'style',
  'keep',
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
for (const key of ['help', 'all', 'compare', 'sheet', 'expand', 'all-boards', 'compact'])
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
    allowed: sel.allowed,
    ambiguous: sel.ambiguous,
    method: sel.method,
    regions: sel.regions.map(({ runs, ...g }) => g),
    cropBounds: crop,
  };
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
  C.update(d, o);
  const proof = after || R.render(d);
  const files = {
    project: ['work.atelier.json', JSON.stringify(work)],
    proof: ['proof.png', R.toPNG(proof)],
  };
  if (o.compare && before) files.comparison = ['comparison.png', R.toPNG(R.join([before, proof]))];
  if (o.sheet)
    files.sheet = ['sheet.png', R.toPNG(R.join(work.docs.map((a) => (a === d ? proof : R.render(a)))))];
  const saved = Archive.prepare(d, files, result.redraw);
  if (o.zip) files.zip = Archive.zipImage(files.original[1]);
  const report = {
    ...info,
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
  if (o.base !== undefined) ok(['edit', 'restore'].includes(command), '参考图校验只能用于 edit 或 restore');
  if (o.keep !== undefined || o.style !== undefined)
    ok(
      ['preserve', 'create', 'import', 'edit', 'restore', 'add'].includes(command),
      '本操作不接受保留内容或视觉方向',
    );
  if (command === 'styles') {
    const groups = ['movements', 'practices'];
    const data = groups.flatMap((group) =>
      json(path.join(__dirname, '..', 'references', group + '.json')).map((x) => ({ ...x, group })),
    );
    const terms = [
      ...new Set(
        positionals
          .slice(1)
          .join(' ')
          .trim()
          .split(/[,，、+×]/)
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ];
    const matches = (x, t) =>
      [x.zh, x.en, x.tags, x.note, x.era, x.study, x.kind, x.work]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(t.toLowerCase());
    const results = data.filter((x) => !terms.length || terms.some((t) => matches(x, t)));
    const unmatched = terms.filter((t) => !data.some((x) => matches(x, t)));
    const counts = Object.fromEntries(groups.map((g) => [g, results.filter((x) => x.group === g).length]));
    return {
      count: results.length,
      counts,
      unmatched,
      matches:
        terms.length && !o.compact
          ? results
          : results.map(({ zh, en, note, kind, era, group }) => ({
              zh,
              en,
              note,
              kind: kind || era,
              group,
            })),
    };
  }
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
    return {
      skill: 'atelier',
      version,
      ok: true,
      node: process.versions.node,
      render: 'offline',
      chinese: true,
      scopeAudit: true,
      imageGeneration: 'host',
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
      Object.keys(o).every((k) => ['out', 'title', 'zip', 'expected-size', 'keep', 'style'].includes(k)),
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
  if (command === 'inspect') return inspect(work, o.compact);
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
    return saveWork({ work }, o);
  }
  if (command === 'export') return exportWork(work, n, o);
  if (command === 'select')
    return saveSelection(work, locate(work, o) || fromLanguage(work, o), o.out, Number(o.pad || 0));
  if (command === 'add') return saveWork(O.add(work, n, json(o.layers || '[]'), bindAssets(o.asset)), o);
  if (command === 'undo' || command === 'redo')
    return saveWork(O.step(work, n, command === 'undo' ? -1 : 1), o);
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
module.exports = { run, readWork };
