'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  zlib = require('node:zlib');
const resvg = require('./vendor/resvg.cjs');
require('./core.cjs');
require('./studio.cjs');
const { Atelier: A, Studio: S } = globalThis;
const { ok, clamp } = S;
const files = new Map();
const asset = (name) => {
  const p = path.join(__dirname, name);
  if (!files.has(p)) files.set(p, fs.readFileSync(p));
  return files.get(p);
};
let ready, webp;
async function init() {
  if (!ready)
    ready = (async () => {
      await resvg.initWasm(asset('vendor/index_bg.wasm'));
      const decoder = (await import('./vendor/webp.mjs')).default;
      webp = await decoder({ wasmBinary: asset('vendor/webp_dec.wasm') });
    })();
  return ready;
}
function dimensions(w, h, limit = 40000000) {
  ok(
    [w, h].every((n) => Number.isInteger(n) && n > 0 && n <= 32768) && w * h <= limit,
    '图片尺寸无效或超过安全渲染范围',
  );
}
function blank(w, h, base = 0) {
  dimensions(w, h, 80000000);
  return { w, h, data: Buffer.alloc(w * h * 4, base) };
}
function crop(img, [x, y, w, h]) {
  ok(
    Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x + w <= img.w && y + h <= img.h,
    '裁切区域超出画面',
  );
  const out = blank(w, h);
  for (let r = 0; r < h; r++) {
    const start = ((y + r) * img.w + x) * 4;
    out.data.set(img.data.subarray(start, start + 4 * w), 4 * r * w);
  }
  return out;
}
function blit(target, im, x, y) {
  const l = Math.max(0, -x),
    r = Math.min(im.w, target.w - x);
  if (l >= r) return;
  for (let i = Math.max(0, -y); i < Math.min(im.h, target.h - y); i++) {
    const p = (i * im.w + l) * 4;
    target.data.set(im.data.subarray(p, p + 4 * (r - l)), ((i + y) * target.w + x + l) * 4);
  }
}
function join(list, gap = 32) {
  ok(list.length > 0, '没有要拼合的画板');
  const out = blank(
    list.reduce((n, a) => n + a.w, 0) + gap * (list.length - 1),
    Math.max(...list.map((i) => i.h)),
    255,
  );
  let x = 0;
  for (const i of list) {
    blit(out, i, x, 0);
    x += i.w + gap;
  }
  return out;
}
function run(svg, options = {}) {
  ok(ready, '渲染器未初始化');
  const renderer = new resvg.Resvg(svg, options);
  let image;
  try {
    image = renderer.render();
    // tiny-skia exposes premultiplied pixels. Keep the sub-byte antialiasing
    // footprint for auditing and pass straight alpha to PNG and sampling code.
    const data = Buffer.from(image.pixels);
    let residual;
    for (let j = 0; j < data.length; j += 4) {
      const a = data[j + 3];
      if (!a) {
        if (data[j] || data[j + 1] || data[j + 2]) {
          (residual ??= []).push(j / 4);
          data[j] = data[j + 1] = data[j + 2] = 0;
        }
      } else if (a !== 255)
        for (let k = j; k < j + 3; k++) data[k] = Math.min(255, Math.round((data[k] * 255) / a));
    }
    return { w: image.width, h: image.height, data, residual };
  } finally {
    image?.free();
    renderer.free();
  }
}
function getSize(buf) {
  ok(
    Buffer.isBuffer(buf) && buf.length > 16 && buf.length < 128 * 1024 * 1024,
    '请使用有效的 PNG、JPEG 或 WebP 文件',
  );
  let w,
    h,
    mime = '';
  if (buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' && buf.length >= 24) {
    w = buf.readUInt32BE(16);
    h = buf.readUInt32BE(20);
    mime = 'png';
  } else if (buf.readUInt16BE(0) === 0xffd8) {
    let p = 2;
    while (p + 8 < buf.length) {
      if (buf[p++] !== 255) continue;
      while (buf[p] === 255) p++;
      const code = buf[p++];
      if (code === 0xda || code === 0xd9) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(code)) {
        h = buf.readUInt16BE(p + 3);
        w = buf.readUInt16BE(p + 5);
        mime = 'jpeg';
        break;
      }
      const n = buf.readUInt16BE(p);
      if (n < 2) break;
      p += n;
    }
  } else if (
    buf.length >= 25 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    mime = 'webp';
    const type = buf.toString('ascii', 12, 16);
    if (type === 'VP8X' && buf.length >= 30) {
      w = 1 + buf.readUIntLE(24, 3);
      h = 1 + buf.readUIntLE(27, 3);
    }
    if (type === 'VP8 ' && buf.length >= 30) {
      w = buf.readUInt16LE(26) & 16383;
      h = buf.readUInt16LE(28) & 16383;
    }
    if (type === 'VP8L') {
      const a = buf.readUInt32LE(21);
      w = (a & 16383) + 1;
      h = ((a >>> 14) & 16383) + 1;
    }
  }
  ok(mime, '图片格式无效，支持 PNG、JPEG 和 WebP');
  dimensions(w, h);
  return { w, h, mime };
}
const svgWrap = (w, h, content) =>
  '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' +
  w +
  '" height="' +
  h +
  '" viewBox="0 0 ' +
  w +
  ' ' +
  h +
  '">' +
  content +
  '</svg>';
function dataUrl(buf, mime = getSize(buf).mime) {
  return 'data:image/' + mime + ';base64,' + buf.toString('base64');
}
function readUrl(s) {
  return Buffer.from(s.slice(s.indexOf(',') + 1), 'base64');
}
// A round trip through a premultiplied canvas changes RGB values under translucent pixels.
// Read straight RGBA8 directly for the native-size PNG workflow. Other PNG variants use resvg.
function decodeRGBA(buf, w, h) {
  const parts = [];
  let complete = false;
  for (let off = 8; off <= buf.length - 12;) {
    const n = buf.readUInt32BE(off),
      end = off + 8 + n;
    ok(end + 4 <= buf.length, 'PNG 数据不完整');
    const name = buf.toString('ascii', off + 4, off + 8);
    let crc = 0xffffffff;
    for (let i = off + 4; i < end; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 255];
    ok((crc ^ 0xffffffff) >>> 0 === buf.readUInt32BE(end), 'PNG 数据校验失败');
    if (off === 8) ok(name === 'IHDR' && n === 13, 'PNG 文件头无效');
    if (name === 'IDAT') parts.push(buf.subarray(off + 8, end));
    if (name === 'IEND') {
      complete = true;
      break;
    }
    off = end + 4;
  }
  ok(complete && parts.length, 'PNG 内容不完整');
  const stride = w * 4;
  const rows = zlib.inflateSync(Buffer.concat(parts), { maxOutputLength: h * (stride + 1) });
  ok(rows.length === h * (stride + 1), 'PNG 行长度无效');
  const img = blank(w, h),
    out = img.data;
  for (let y = 0; y < h; y++) {
    const row = (stride + 1) * y,
      t = rows[row];
    ok(t <= 4, '无效 PNG 过滤器');
    if (!t) {
      out.set(rows.subarray(row + 1, row + 1 + stride), y * stride);
      continue;
    }
    for (let x = 0; x < stride; x++) {
      const k = y * stride + x,
        a = x >= 4 ? out[k - 4] : 0,
        b = y ? out[k - stride] : 0;
      let predict;
      if (t === 1) predict = a;
      else if (t === 2) predict = b;
      else if (t === 3) predict = (a + b) >> 1;
      else {
        const c = y && x >= 4 ? out[k - stride - 4] : 0;
        const da = Math.abs(b - c),
          db = Math.abs(a - c),
          dc = Math.abs(a + b - 2 * c);
        predict = da <= db && da <= dc ? a : db <= dc ? b : c;
      }
      out[k] = rows[row + 1 + x] + predict;
    }
  }
  return img;
}
function decode(buf) {
  const { w, h, mime } = getSize(buf);
  if (mime === 'webp') {
    const m = webp.decode(buf);
    ok(m && m.width === w && m.height === h, '无法解码 WebP');
    return { w, h, data: Buffer.from(m.data) };
  }
  if (mime === 'png') {
    ok(buf.includes(Buffer.from('IDAT')) && buf.includes(Buffer.from('IEND')), 'PNG 内容不完整');
    if (buf[24] === 8 && buf[25] === 6 && !buf[26] && !buf[27] && !buf[28]) return decodeRGBA(buf, w, h);
  }
  const svg = svgWrap(
    w,
    h,
    '<image x="0" y="0" width="' + w + '" height="' + h + '" xlink:href="' + dataUrl(buf, mime) + '"/>',
  );
  return run(svg);
}
function normalizeUrl(url) {
  if (url.startsWith('data:image/webp;')) return dataUrl(toPNG(decode(readUrl(url))), 'png');
  return url;
}
function group(doc, ids) {
  const selected = ids ? new Set(ids) : null;
  const layers = doc.layers.filter((a) => !selected || selected.has(a.id));
  const assets = {};
  for (const l of layers)
    for (const key of [l.asset, ...(l.patches || []).map((p) => p.asset)])
      if (key) {
        const raw = doc.assets[key];
        ok(raw, '缺少素材 ' + key);
        getSize(readUrl(raw));
        assets[key] = normalizeUrl(raw);
      }
  return { ...doc, layers, assets, history: [], future: [] };
}
const customFonts = [];
function addFont(file) {
  const raw = fs.readFileSync(file);
  ok(
    raw.length < 100000000 &&
      ['00010000', '4f54544f', '74746366', '74727565'].includes(raw.subarray(0, 4).toString('hex')),
    '字体文件须为 OTF、TTF 或 TTC',
  );
  customFonts.push(raw);
}
function fontInfo(layers) {
  const list = layers.filter((l) => l.type === 'text' && l.visible !== false);
  const usesSerif = (a) => /(?:^|,)\s*serif\b|Serif|SimSun|Songti|KaiTi|宋体|楷体/i.test(a.family || '');
  const fonts = new Set();
  const chars = new Set(asset('../assets/coverage.txt').toString());
  let missing = false;
  for (const a of list) {
    fonts.add(usesSerif(a) ? 'Serif-Regular' : a.weight >= 600 ? 'Sans-Bold' : 'Sans-Regular');
    if ([...a.text].some((c) => !chars.has(c) && !/\s/.test(c))) missing = true;
  }
  const names = [];
  if (missing && !customFonts.length) {
    const win = process.env.WINDIR || 'C:\\Windows';
    const match = [
      '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
      '/System/Library/Fonts/PingFang.ttc',
      path.join(win, 'Fonts', 'msyh.ttc'),
      '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    ].find((f) => fs.existsSync(f));
    if (match) names.push(assetAbsolute(match));
  }
  const fontBuffers = [
    ...customFonts,
    ...[...fonts].map((n) => asset('../assets/Atelier' + n + '.otf')),
    ...names,
  ];
  return {
    fontBuffers,
    defaultFontFamily: 'Atelier Sans',
    serifFamily: 'Atelier Serif',
    sansSerifFamily: 'Atelier Sans',
    monospaceFamily: 'Atelier Sans',
  };
}
function assetAbsolute(p) {
  if (!files.has(p)) files.set(p, fs.readFileSync(p));
  return files.get(p);
}
function over(image, patch, x0 = 0, y0 = 0) {
  const dst = image.data,
    src = patch.data;
  for (let y = 0; y < patch.h; y++)
    for (let x = 0; x < patch.w; x++) {
      const i = (y * patch.w + x) * 4,
        alpha = src[i + 3] / 255;
      if (!alpha) continue;
      const j = ((y0 + y) * image.w + x0 + x) * 4,
        k = ((1 - alpha) * dst[j + 3]) / 255,
        opacity = alpha + k;
      for (let c = 0; c < 3; c++) dst[j + c] = Math.round((src[i + c] * alpha + dst[j + c] * k) / opacity);
      dst[j + 3] = Math.round(255 * opacity);
    }
  return image;
}
function nativeImage(d, width) {
  const [l] = d.layers;
  if (
    l?.type !== 'image' ||
    (width && width !== d.width) ||
    l.visible === false ||
    l.opacity !== 1 ||
    l.rotation ||
    l.scale !== 1 ||
    l.w !== d.width ||
    l.h !== d.height ||
    l.x !== d.width / 2 ||
    l.y !== d.height / 2
  )
    return;
  const original = readUrl(d.assets[l.asset]),
    { w, h } = getSize(original);
  if (w !== d.width || h !== d.height) return;
  const patches = l.patches || [];
  if (
    !patches.every(
      (p) =>
        p.ox === l.x &&
        p.oy === l.y &&
        p.angle === 0 &&
        p.zoom === 1 &&
        Number.isInteger(p.x) &&
        Number.isInteger(p.y) &&
        p.x >= 0 &&
        p.y >= 0 &&
        p.x + p.w <= w &&
        p.y + p.h <= h,
    )
  )
    return;
  const image = decode(original);
  for (const p of patches) {
    const patch = decode(readUrl(d.assets[p.asset]));
    if (patch.w !== p.w || patch.h !== p.h) return;
    over(image, patch, p.x, p.y);
  }
  return image;
}
function render(doc, { ids, width, forceVisible = false, fullOpacity = false } = {}) {
  const d = group(doc, ids);
  if (width != null) dimensions(width, Math.max(1, Math.round((d.height * width) / d.width)));
  d.layers = d.layers.map((a) => {
    const l = { ...a };
    if (forceVisible) l.visible = true;
    if (fullOpacity) l.opacity = 1;
    if (a.type === 'text') {
      const ff = a.family || 'sans-serif',
        serif = /(?:^|,)\s*serif\b|Serif|SimSun|Songti|KaiTi|宋体|楷体/i.test(ff);
      l.family = (customFonts.length ? ff + ', ' : '') + (serif ? 'Atelier Serif' : 'Atelier Sans');
    }
    return l;
  });
  const raw = nativeImage(d, width);
  if (raw && d.layers.length === 1) return raw;
  if (raw) d.layers = d.layers.slice(1);
  const font = fontInfo(d.layers);
  const top = run(A.svg(d), {
    font,
    languages: ['zh-CN', 'en'],
    ...(width ? { fitTo: { mode: 'width', value: width } } : {}),
  });
  return raw ? over(raw, top) : top;
}
function scale(im, w, h) {
  dimensions(w, h);
  if (im.w === w && im.h === h) return im;
  const d = blank(w, h);
  for (let y = 0; y < h; y++) {
    const fy = clamp(((y + 0.5) * im.h) / h - 0.5, 0, im.h - 1),
      y0 = Math.floor(fy),
      y1 = Math.min(y0 + 1, im.h - 1),
      ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = clamp(((x + 0.5) * im.w) / w - 0.5, 0, im.w - 1),
        x0 = Math.floor(fx),
        x1 = Math.min(x0 + 1, im.w - 1),
        tx = fx - x0;
      const i = (y0 * im.w + x0) * 4,
        j = (y0 * im.w + x1) * 4,
        k = (y1 * im.w + x0) * 4,
        l = (y1 * im.w + x1) * 4;
      for (let c = 0; c < 4; c++)
        d.data[4 * (y * w + x) + c] = Math.round(
          (im.data[i + c] * (1 - tx) + im.data[j + c] * tx) * (1 - ty) +
            (im.data[k + c] * (1 - tx) + im.data[l + c] * tx) * ty,
        );
    }
  }
  return d;
}
const table = Uint32Array.from({ length: 256 }, (_, n) => {
  let v = n;
  for (let b = 0; b < 8; b++) v = v & 1 ? 0xedb88320 ^ (v >>> 1) : v >>> 1;
  return v >>> 0;
});
function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, buf) {
  const container = Buffer.allocUnsafe(12 + buf.length);
  container.writeUInt32BE(buf.length, 0);
  container.write(type, 4, 'ascii');
  buf.copy(container, 8);
  container.writeUInt32BE(crc32(container.subarray(4, -4)), container.length - 4);
  return container;
}
function toPNG(im) {
  const { w, h, data } = im,
    header = Buffer.alloc(13);
  header.writeUInt32BE(w);
  header.writeUInt32BE(h, 4);
  header[8] = 8;
  header[9] = 6;
  const stride = w * 4,
    raw = Buffer.allocUnsafe(h * (stride + 1));
  for (let y = 0; y < h; y++) {
    const offset = y * (stride + 1);
    raw[offset] = 1;
    const src = y * stride;
    for (let x = 0; x < stride; x++) raw[offset + 1 + x] = data[src + x] - (x >= 4 ? data[src + x - 4] : 0);
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw, { level: 5 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
// A lossless raster proof per page. Editable text is retained in SVG and project outputs.
function pdf(images, dpi = 150) {
  ok(images.length && Number.isFinite(dpi) && dpi > 1 && dpi < 2401, 'PDF 页数或 DPI 无效');
  const chunks = [Buffer.from('%PDF-1.4\n%\xF0\xF1\xF2\xF3\n', 'latin1')],
    offsets = [0];
  let size = chunks[0].length;
  function add(...parts) {
    for (const part of parts) {
      const b = Buffer.isBuffer(part) ? part : Buffer.from(part);
      size += b.length;
      chunks.push(b);
    }
  }
  function obj(id, ...parts) {
    offsets[id] = size;
    add(id + ' 0 obj\n', ...parts, '\nendobj\n');
  }
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(
    2,
    '<< /Type /Pages /Count ' +
      images.length +
      ' /Kids [' +
      images.map((_, i) => 3 + i * 3 + ' 0 R').join(' ') +
      '] >>',
  );
  images.forEach(({ w, h, data }, i) => {
    const id = 3 + i * 3,
      pw = +((w * 72) / dpi).toFixed(4),
      ph = +((h * 72) / dpi).toFixed(4);
    obj(
      id,
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' +
        pw +
        ' ' +
        ph +
        '] /Resources << /XObject << /Im ' +
        (id + 1) +
        ' 0 R >> >> /Contents ' +
        (id + 2) +
        ' 0 R >>',
    );
    const rgb = Buffer.allocUnsafe(w * h * 3);
    for (let s = 0, t = 0; s < data.length; s += 4) {
      const a = data[s + 3] / 255;
      for (let c = 0; c < 3; c++) rgb[t++] = Math.round(data[s + c] * a + 255 * (1 - a));
    }
    const stream = zlib.deflateSync(rgb, { level: 6 });
    obj(
      id + 1,
      '<< /Type /XObject /Subtype /Image /Width ' +
        w +
        ' /Height ' +
        h +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ' +
        stream.length +
        ' >>\nstream\n',
      stream,
      '\nendstream',
    );
    const draw = 'q ' + pw + ' 0 0 ' + ph + ' 0 0 cm /Im Do Q\n';
    obj(id + 2, '<< /Length ' + draw.length + ' >>\nstream\n', draw, 'endstream');
  });
  const start = size;
  add('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n');
  for (let n = 1; n < offsets.length; n++) add(String(offsets[n]).padStart(10, '0') + ' 00000 n \n');
  add('trailer\n<< /Root 1 0 R /Size ' + offsets.length + ' >>\nstartxref\n' + start + '\n%%EOF\n');
  return Buffer.concat(chunks);
}
module.exports = {
  init,
  render,
  decode,
  getSize,
  group,
  blank,
  crop,
  blit,
  join,
  scale,
  pdf,
  toPNG,
  readUrl,
  dataUrl,
  addFont,
  dimensions,
  crc32,
};
