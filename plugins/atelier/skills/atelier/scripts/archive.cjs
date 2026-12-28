'use strict';
// Only look at a directory the host selected for this job. File names taken
// from a receipt must match a fixed allowlist before any file is opened.
const fs = require('node:fs'),
  path = require('node:path'),
  { createHash } = require('node:crypto');
const R = require('./render.cjs');
const { ok } = globalThis.Studio;
const hash = (buf) => createHash('sha256').update(buf).digest('hex');
const regular = (file) => fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() === true;
function describe(file, buf) {
  const { w, h, mime } = R.getSize(buf);
  return { file, width: w, height: h, mediaType: 'image/' + mime, bytes: buf.length, sha256: hash(buf) };
}
function verified(file, buf) {
  ok(
    regular(file) && fs.readFileSync(file).equals(buf),
    '写入的文件和原始数据不一致。请检查存储空间并保留原件',
  );
  return describe(file, buf);
}
function checkExpected(data, expected) {
  if (expected === undefined) return;
  const m = expected.trim().match(/^(\d{1,6})\s*[xX×]\s*(\d{1,6})$/);
  ok(m && Number(m[1]) > 0 && Number(m[2]) > 0, '请按 宽x高 提供已知原图尺寸');
  const { w, h } = R.getSize(data);
  ok(
    w === Number(m[1]) && h === Number(m[2]),
    '实际图片为 ' + w + ' × ' + h + '，与记录的 ' + m[1] + ' × ' + m[2] + ' 不一致。请检查是否取得了缩略图',
  );
}
// ZIP32, one stored entry. Fixed ASCII name, no paths, unrelated files, or
// project metadata. The compressed image is preserved without re-encoding.
function zipImage(data) {
  const name = Buffer.from('artwork.' + R.getSize(data).mime, 'ascii');
  const local = Buffer.alloc(30),
    directory = Buffer.alloc(46),
    end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  const now = new Date();
  local.writeUInt16LE(now.getHours() * 2048 + now.getMinutes() * 32 + Math.floor(now.getSeconds() / 2), 10);
  local.writeUInt16LE(
    Math.max(0, Math.min(127, now.getFullYear() - 1980)) * 512 + (now.getMonth() + 1) * 32 + now.getDate(),
    12,
  );
  local.writeUInt32LE(R.crc32(data), 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  directory.writeUInt32LE(0x02014b50, 0);
  directory.writeUInt16LE(20, 4);
  local.copy(directory, 6, 4);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(directory.length + name.length, 12);
  end.writeUInt32LE(local.length + name.length + data.length, 16);
  return ['artwork.zip', Buffer.concat([local, name, data, directory, name, end])];
}
function firstSource(d, id) {
  const layers = d.history[0] || d.layers;
  const layer = id
    ? layers.find((l) => l.id === id)
    : layers.length === 1 && layers[0].id === 'photo'
      ? layers[0]
      : undefined;
  if (layer?.type !== 'image' || !Object.hasOwn(d.assets, layer.asset)) return;
  const data = R.readUrl(d.assets[layer.asset]);
  R.getSize(data);
  return data;
}
function prepare(d, files, redraw) {
  const original = firstSource(d);
  if (original) files.original = ['original.' + R.getSize(original).mime, original];
  if (redraw) files.redraw = ['redraw.' + R.getSize(redraw).mime, redraw];
  const saved = {};
  for (const key of ['original', 'proof', 'redraw', 'mask'])
    if (files[key]) saved[key] = describe(...files[key]);
  return saved;
}
function audit(locations, files, saved) {
  for (const key of Object.keys(saved)) verified(locations[key], files[key][1]);
  ok(fs.readFileSync(locations.project, 'utf8') === files.project[1], '工程写入不完整，请保留原始图片');
  ok(fs.readFileSync(locations.report, 'utf8') === files.report[1], '保存记录写入不完整');
}
function candidates(dir, read) {
  const base = path.resolve(dir);
  ok(fs.lstatSync(base).isDirectory(), '请指定本次创作的图片目录');
  const entries = fs
    .readdirSync(base, { withFileTypes: true })
    .filter(
      (v) =>
        v.isFile() &&
        !v.name.startsWith('.') &&
        (/\.(png|webp|jpe?g)$/i.test(v.name) || !path.extname(v.name)),
    );
  const candidates = [];
  let rejected = 0;
  for (const e of entries.slice(0, 256)) {
    try {
      const file = path.join(base, e.name);
      if (!path.extname(e.name)) {
        const header = Buffer.alloc(12),
          fd = fs.openSync(file, 'r');
        try {
          fs.readSync(fd, header, 0, 12, 0);
        } finally {
          fs.closeSync(fd);
        }
        if (
          header.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' &&
          header.readUInt16BE(0) !== 0xffd8 &&
          header.toString('ascii', 8) !== 'WEBP'
        )
          continue;
      }
      const bytes = read(file);
      R.decode(bytes);
      candidates.push({ ...describe(file, bytes), modifiedAt: fs.statSync(file).mtime.toISOString() });
    } catch {
      rejected++;
    }
  }
  return { candidates, rejected, truncated: entries.length > 256 };
}
function recover(input, o, { read, readWork, output }) {
  ok(
    Object.keys(o).every((k) =>
      ['out', 'format', 'ids', 'id', 'board', 'to', 'zip', 'expected-size'].includes(k),
    ) &&
      (!o.ids || o.ids.length === 1),
    '只支持恢复一幅画面或一个原始图片图层',
  );
  const full = o.format === 'png',
    role = full ? 'proof' : 'original';
  ok(!o.format || full || o.format === 'source', '仅支持 source 原始素材或 png 成图');
  ok(!full || !o.ids, '成图不指定单个图层');
  const version = o.to === undefined ? null : Number(o.to);
  ok(
    version === null || (full && Number.isSafeInteger(version) && version > 0),
    '指定画板版本时请使用 --format png 并给出有效版本号',
  );
  const src = path.resolve(input),
    isDir = fs.lstatSync(src).isDirectory();
  const receipt = path.join(src, 'report.json');
  let record, found, source;
  if (isDir && regular(receipt)) {
    const info = JSON.parse(read(receipt, 1024 * 1024).toString('utf8'));
    if (
      (!o.board || Number(o.board) === info.board) &&
      (!o.ids || o.ids[0] === 'photo') &&
      (!version || version === info.version)
    ) {
      record = info.saved?.[role];
      if (record != null) {
        ok(
          typeof record.file === 'string' &&
            (full ? record.file === 'proof.png' : /^original\.(png|jpeg|webp)$/.test(record.file)) &&
            /^[a-f0-9]{64}$/.test(record.sha256),
          '保存记录的文件名或校验值无效',
        );
        const candidate = path.join(src, record.file);
        if (regular(candidate)) {
          const buf = read(candidate);
          if (hash(buf) === record.sha256) {
            found = buf;
            source = 'copy';
          }
        }
      }
    }
  }
  if (!found) {
    const project = isDir ? path.join(src, 'work.atelier.json') : src;
    ok(regular(project), '未找到可用原件或工程。当前无法访问不等于文件已删除');
    if (!isDir) {
      const first = read(project).subarray(0, 16);
      ok(
        first[0] !== 0x89 && first[0] !== 0xff && first.toString('ascii', 0, 4) !== 'RIFF',
        '恢复原件需指定工程。独立图片请检查来源后直接补发',
      );
    }
    const work = readWork(project);
    const d = work.docs[(o.board || work.index + 1) - 1];
    ok(d, '画板编号无效');
    if (full) {
      const layers = version
        ? [...d.history, d.layers, ...d.future.slice().reverse()][version - 1]
        : d.layers;
      ok(layers, '工程里没有这个版本');
      found = R.toPNG(R.render({ ...d, layers }));
      source = 'rendered';
    } else {
      found = firstSource(d, o.ids?.[0]);
      source = 'embedded';
      ok(found, '未找到唯一的原始图像。多图层工程请指定画板和初版图片素材的图层 ID');
    }
  }
  checkExpected(found, o['expected-size']);
  R.decode(found);
  ok(
    !record || record.sha256 === hash(found),
    '恢复文件与保存记录的校验值不匹配。未将预览图或不符的版本当作原件交付',
  );
  const name = full ? 'artwork.png' : 'original.' + R.getSize(found).mime;
  const result = output(o.out, '找回-' + role, {
    recovered: [name, found],
    ...(o.zip ? { zip: zipImage(found) } : {}),
  });
  return {
    role,
    source,
    matched: record ? true : null,
    delivery: verified(result.recovered, found),
    zip: result.zip,
  };
}
module.exports = { verified, prepare, audit, candidates, recover, zipImage, checkExpected };
