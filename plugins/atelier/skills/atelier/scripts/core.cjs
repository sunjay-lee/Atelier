/* Atelier scene graph · no dependencies. Coordinates are canvas pixels, rotation in degrees. */
(() => {
  'use strict';
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const obj = (o) =>
    !!o &&
    typeof o === 'object' &&
    !Array.isArray(o) &&
    (Object.getPrototypeOf(o) === Object.prototype || Object.getPrototypeOf(o) === null);
  function assert(ok, msg) {
    if (!ok) throw new Error(msg);
  }
  const fields = (o, names) => obj(o) && Object.keys(o).every((k) => names.includes(k));
  const num = (n, min = -1e7, max = 1e7) => Number.isFinite(n) && n >= min && n <= max;
  const str = (s) =>
    typeof s === 'string' && !/[\x00-\x08\x0b\x0c\x0e-\x1f\uFFFE\uFFFF\uD800-\uDFFF]/u.test(s);
  const key = (s) =>
    typeof s === 'string' &&
    /^[\p{L}\p{N}_-][\p{L}\p{N}_.-]{0,127}$/u.test(s) &&
    !['__proto__', 'constructor', 'prototype'].includes(s);
  const esc = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c],
    );
  const copy = (x) =>
    typeof structuredClone === 'function' ? structuredClone(x) : JSON.parse(JSON.stringify(x));
  const common =
    'id name type x y rotation scale opacity locked visible fill w h r d text family size weight spacing dy asset patches'.split(
      ' ',
    );
  const nums = {
    x: [],
    y: [],
    rotation: [],
    scale: [0.00001, 10000],
    opacity: [0, 1],
    w: [0.00001],
    h: [0.00001],
    r: [0.00001],
    size: [0.00001],
    spacing: [],
    dy: [-10, 10],
    weight: [1, 1000],
  };
  // Keep images self-contained. Never forward a file path, remote URL, or active SVG.
  function raster(uri) {
    if (typeof uri !== 'string' || uri.length > 134217728) return false;
    const p = /^data:image\/(png|jpeg|webp);base64,/.exec(uri);
    if (!p) return false;
    const s = uri.slice(p[0].length);
    if (s.length < 16 || s.length % 4 || /[^a-zA-Z0-9+/]/.test(s.replace(/={1,2}$/, ''))) return false;
    return p[1] === 'png'
      ? s.startsWith('iVBORw0KGgo')
      : p[1] === 'jpeg'
        ? s.startsWith('/9j/')
        : s.startsWith('UklGR') && s.slice(12, 16) === 'RUJQ';
  }
  function checkLayers(list, assets) {
    assert(Array.isArray(list), '图层列表无效');
    const ids = new Set();
    for (const a of list) {
      assert(fields(a, common) && key(a.id) && !ids.has(a.id), '图层字段、编号无效或重复');
      ids.add(a.id);
      const fail = (detail) => '图层 ' + a.id + ' 的' + detail + '无效';
      assert(['rect', 'circle', 'path', 'text', 'image'].includes(a.type), fail('类型'));
      if (own(a, 'name')) assert(str(a.name), fail('名称'));
      for (const k of ['visible', 'locked']) if (own(a, k)) assert(typeof a[k] === 'boolean', fail(k));
      for (const k in nums) if (own(a, k)) assert(num(a[k], ...nums[k]), fail(k));
      if (own(a, 'patches')) {
        assert(Array.isArray(a.patches) && a.patches.length <= 256, fail('蒙版数量'));
        for (const p of a.patches) {
          assert(
            fields(p, ['asset', 'x', 'y', 'w', 'h', 'ox', 'oy', 'angle', 'zoom']) &&
              key(p.asset) &&
              own(assets, p.asset) &&
              ['x', 'y', 'ox', 'oy', 'angle'].every((k) => num(p[k])) &&
              num(p.w, 1, 16000) &&
              num(p.h, 1, 16000) &&
              num(p.zoom, 0.00001, 10000),
            fail('蒙版范围或素材'),
          );
        }
      }
      if ('fill' in a)
        assert(
          typeof a.fill === 'string' &&
            /^(?:#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})|none|transparent|black|white)$/i.test(a.fill),
          fail('颜色'),
        );
      if ('family' in a)
        assert(str(a.family) && /^[\p{L}\p{M}\p{N} ,._'"-]+$/u.test(a.family), fail('字体'));
      if ('text' in a) assert(str(a.text), fail('文字'));
      if ('asset' in a) assert(key(a.asset) && own(assets, a.asset), fail('素材引用'));
      if ('d' in a)
        assert(
          typeof a.d === 'string' && /^\s*[Mm](?=[\s,0-9.+-])[\sMmZzLlHhVvCcSsQqTtAaEe0-9.,+-]+$/.test(a.d),
          fail('路径'),
        );
      if (a.type === 'rect' || a.type === 'image') assert(a.w && a.h, fail('宽高'));
      if (a.type === 'circle') assert(a.r, fail('半径'));
      if (a.type === 'text') assert(a.size && own(a, 'text'), fail('文字或字号'));
      if (a.type === 'path') assert(a.d, fail('路径'));
      if (a.type === 'image') assert(a.asset, fail('素材'));
    }
  }
  function check(d) {
    assert(obj(d) && d.format === 'atelier/1' && str(d.name), '工程格式或名称无效');
    assert(
      [d.width, d.height].every((n) => Number.isInteger(n) && num(n, 1, 65536)),
      '画布尺寸无效',
    );
    assert(obj(d.assets) && Array.isArray(d.history) && Array.isArray(d.future), '素材库或版本结构无效');
    for (const [id, uri] of Object.entries(d.assets))
      assert(key(id) && raster(uri), '仅允许内嵌 PNG、JPEG 或 WebP 素材');
    checkLayers(d.layers, d.assets);
    for (const list of [...d.history, ...d.future]) checkLayers(list, d.assets);
    return d;
  }

  function shape(a, assets) {
    const { w, h } = a;
    const box = () => 'x="' + -w / 2 + '" y="' + -h / 2 + '" width="' + w + '" height="' + h + '"';
    switch (a.type) {
      case 'rect':
        return '<rect ' + box() + '/>';
      case 'circle':
        return '<circle r="' + a.r + '"/>';
      case 'path':
        return '<path d="' + esc(a.d) + '"/>';
      case 'image':
        return (
          '<image ' + box() + ' preserveAspectRatio="xMidYMid meet" xlink:href="' + assets[a.asset] + '"/>'
        );
      case 'text':
        return (
          '<text x="' +
          (a.spacing ?? 0) / 2 +
          '" y="' +
          (a.dy ?? 0.35) * a.size +
          '" text-anchor="middle" xml:space="preserve" font-family="' +
          esc(a.family || 'sans-serif') +
          '" font-size="' +
          a.size +
          '" font-weight="' +
          (a.weight ?? 400) +
          '" letter-spacing="' +
          (a.spacing ?? 0) +
          '">' +
          esc(a.text) +
          '</text>'
        );
    }
  }
  function svg(d) {
    check(d);
    const dims = d.width + ' ' + d.height;
    const groups = d.layers.map((a) => {
      const tr =
        'translate(' +
        (a.x ?? 0) +
        ' ' +
        (a.y ?? 0) +
        ') rotate(' +
        (a.rotation ?? 0) +
        ') scale(' +
        (a.scale ?? 1) +
        ')';
      // Store only edited pixels. The inverse transform makes each patch travel with its parent.
      const patches = (a.patches || [])
        .map((p) => {
          const undo =
            'scale(' + 1 / p.zoom + ') rotate(' + -p.angle + ') translate(' + -p.ox + ' ' + -p.oy + ')';
          return (
            '<image transform="' +
            undo +
            '" x="' +
            p.x +
            '" y="' +
            p.y +
            '" width="' +
            p.w +
            '" height="' +
            p.h +
            '" preserveAspectRatio="none" xlink:href="' +
            d.assets[p.asset] +
            '"/>'
          );
        })
        .join('');
      return (
        '<g id="' +
        a.id +
        '" data-id="' +
        a.id +
        '" data-locked="' +
        !!a.locked +
        '"' +
        (a.visible === false ? ' display="none"' : '') +
        ' transform="' +
        tr +
        '" opacity="' +
        (a.opacity ?? 1) +
        '" fill="' +
        (a.fill ?? '#000000') +
        '"><title>' +
        esc(a.name || a.id) +
        '</title>' +
        shape(a, d.assets) +
        patches +
        '</g>'
      );
    });
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ' +
      'width="' +
      d.width +
      '" height="' +
      d.height +
      '" viewBox="0 0 ' +
      dims +
      '">\n<title>' +
      esc(d.name) +
      '</title>\n' +
      groups.join('\n') +
      '\n</svg>'
    );
  }

  // History stores independent layer snapshots. Asset keys are immutable across versions.
  function commit(d, layers) {
    if (JSON.stringify(d.layers) === JSON.stringify(layers)) return d;
    d.history.push(d.layers);
    d.layers = layers;
    d.future = [];
    return check(d);
  }
  function apply(doc, ops) {
    const d = copy(check(doc)),
      layers = copy(d.layers);
    assert(Array.isArray(ops), '操作必须为数组');
    for (const op of ops) {
      assert(obj(op), '操作无效');
      if (own(op, 'add')) {
        assert(fields(op, ['add']), '添加图层只能指定 add');
        layers.push(copy(op.add));
      } else {
        assert(key(op.id) && Object.keys(op).length === 2, '每次操作需指定 id 和一种修改');
        const i = layers.findIndex((a) => a.id === op.id);
        assert(i >= 0, '未找到图层 ' + op.id);
        const a = layers[i];
        assert(
          !a.locked || (fields(op.set, ['locked']) && op.set.locked === false),
          '请先解锁图层 ' + op.id,
        );
        if (own(op, 'set')) {
          assert(
            fields(op.set, common) && !own(op.set, 'id') && !own(op.set, 'type'),
            '不能修改编号、类型或未知属性',
          );
          layers[i] = { ...a, ...op.set };
        } else if (op.remove === true) {
          layers.splice(i, 1);
        } else {
          assert(Number.isInteger(op.index) && num(op.index, 0, layers.length - 1), '目标层序无效');
          layers.splice(i, 1);
          layers.splice(op.index, 0, a);
        }
      }
      checkLayers(layers, d.assets);
    }
    return commit(d, layers);
  }
  function at(doc, version) {
    const d = copy(check(doc));
    const all = [...d.history, d.layers, ...d.future.reverse()];
    assert(Number.isInteger(version) && num(version, 0, all.length - 1), '版本号无效');
    d.layers = all[version];
    d.history = all.slice(0, version);
    d.future = all.slice(version + 1).reverse();
    return d;
  }
  const undo = (d) => at(d, Math.max(0, d.history.length - 1));
  const redo = (d) => at(d, d.history.length + (d.future.length ? 1 : 0));
  function restore(doc, id, version) {
    const prior = at(doc, version).layers;
    const from = prior.findIndex((a) => a.id === id);
    assert(from >= 0, '所选版本没有此图层');
    const d = copy(doc),
      layers = copy(d.layers),
      to = layers.findIndex((a) => a.id === id);
    if (to < 0) layers.splice(Math.min(from, layers.length), 0, prior[from]);
    else {
      assert(!layers[to].locked, '请先解锁图层 ' + id);
      layers[to] = prior[from];
    }
    return commit(d, layers);
  }

  const api = Object.freeze({ svg, check, apply, at, undo, redo, restore });
  globalThis.Atelier = api;
})();
