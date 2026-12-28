/* Shared document and operation contract. No DOM or network. */
(() => {
  'use strict';
  const A = globalThis.Atelier;
  const C = require('./continuity.cjs');
  const ok = (x, msg) => {
    if (!x) throw Error(msg);
  };
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const obj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const pick = (d, id) => d.layers.find((l) => l.id === id);
  const round = (n) => Math.round(n * 1e4) / 1e4;
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const version = (d) => d.revision ?? d.history.length;
  const textOnly = (s, n = 900) => (typeof s === 'string' ? s.slice(0, n) : '');
  const validIds = (v) =>
    Array.isArray(v) &&
    v.length > 0 &&
    v.every((x) => typeof x === 'string') &&
    v.length === new Set(v).size;
  const family = {
    sans: 'Noto Sans CJK SC, PingFang SC, Microsoft YaHei, sans-serif',
    serif: 'Noto Serif CJK SC, Songti SC, SimSun, serif',
    mono: 'SFMono-Regular, Consolas, monospace',
  };
  function load(source) {
    let value = source;
    if (typeof source === 'string') {
      const s = source.trim();
      if (s.startsWith('<')) {
        const m = s.match(
          /<script\b(?=[^>]*\bid=["']seed["'])(?=[^>]*\btype=["']application\/json["'])[^>]*>([\s\S]*?)<\/script\s*>/i,
        );
        ok(m, '文件中未找到 Atelier 工程数据');
        value = JSON.parse(m[1]);
      } else value = JSON.parse(s);
    }
    if (value?.format === 'atelier.request/1') value = value.work;
    ok(
      value?.format === 'atelier.work/1' &&
        Array.isArray(value.docs) &&
        value.docs.length > 0 &&
        value.docs.length <= 40,
      '请打开 Atelier 工程、可编辑 HTML 或图片',
    );
    const m = {
      format: 'atelier.work/1',
      title: textOnly(value.title, 80) || '未命名',
      index: clamp(Number.isInteger(value.index) ? value.index : 0, 0, value.docs.length - 1),
    };
    m.docs = value.docs.map((d) => {
      A.check(d);
      ok(
        d.width * d.height <= 40000000 && Math.max(d.width, d.height) <= 16000 && d.layers.length <= 320,
        '作品尺寸或图层数过大',
      );
      const rev = Number.isSafeInteger(d.revision) && d.revision >= 0 ? d.revision : d.history.length;
      const log = Array.isArray(d.notes)
        ? d.notes.map((x) => ({
            message: textOnly(x?.message),
            reply: textOnly(x?.reply),
            method: textOnly(x?.method, 60),
            ...(x?.guidance != null ? { guidance: C.clean(x.guidance) } : {}),
            ...(x?.intent != null ? { intent: C.readIntent(x.intent) } : {}),
            ids: Array.isArray(x?.ids) ? x.ids.filter((k) => typeof k === 'string') : [],
          }))
        : [];
      return {
        format: 'atelier/1',
        name: d.name.slice(0, 80),
        width: d.width,
        height: d.height,
        layers: d.layers,
        assets: d.assets,
        history: d.history,
        future: d.future,
        revision: rev,
        notes: log,
        ...(d.guidance != null ? { guidance: C.clean(d.guidance) } : {}),
        ...(d.intent != null ? { intent: C.readIntent(d.intent) } : {}),
      };
    });
    m.sel = m.docs.map((d, i) => pick(d, value.sel?.[i])?.id || '');
    // Numeric picks belong to the original fifteen-entry format. New directions use text.
    m.inspiration = {
      picked: (Array.isArray(value.inspiration?.picked)
        ? [...new Set(value.inspiration.picked)]
        : []
      ).filter((i) => Number.isInteger(i) && i >= 0 && i < 15),
      style: textOnly(value.inspiration?.style, 480),
      brief: textOnly(value.inspiration?.brief, 900),
    };
    return m;
  }
  function active(d, r) {
    ok(r && r.revision === version(d), '版本已变化，请在当前版本重新提交');
    ok(
      ['selection', 'board', 'mask'].includes(r.scope) && validIds(r.allowed),
      '请结合描述或标注定位要修改的内容',
    );
    return r.allowed.map((id) => {
      const a = pick(d, id);
      ok(a, '选中的对象已经不存在');
      ok(!a.locked || r.unlock === id, '这项已锁定，需先解除保护');
      return a;
    });
  }
  function finish(prev, next, info = {}) {
    ok(next.history.length === prev.history.length + 1, '当前效果已经符合要求，未产生改动');
    next.revision = version(prev) + 1;
    next.notes = (prev.notes || []).slice(0, prev.history.length);
    next.notes[prev.history.length] = {
      message: textOnly(info.message) || '修改画面',
      reply: textOnly(info.reply) || '已更新',
      method: textOnly(info.method, 60),
      ids: info.ids || [],
    };
    return next;
  }
  function navigate(d, dir) {
    ok(
      dir === -1 ? d.history.length : dir === 1 && d.future.length,
      dir === -1 ? '已是最初一版' : '没有可重做的记录',
    );
    const next = dir === -1 ? A.undo(d) : A.redo(d);
    next.revision = version(d) + 1;
    return next;
  }
  function validateSet(d, a, set) {
    ok(obj(set) && Object.keys(set).length, '修改内容为空');
    const numbers = {
      w: [1, d.width * 2],
      h: [1, d.height * 2],
      r: [1, Math.max(d.width, d.height)],
      x: [0, d.width],
      y: [0, d.height],
      scale: [0.01, 8],
      rotation: [-360000, 360000],
      opacity: [0, 1],
      size: [1, Math.max(d.width, d.height) * 2],
      spacing: [-500, 1000],
      weight: [1, 1000],
    };
    for (const [k, v] of Object.entries(set)) {
      ok(
        [
          'x',
          'y',
          'w',
          'h',
          'r',
          'scale',
          'rotation',
          'opacity',
          'visible',
          'fill',
          'text',
          'size',
          'spacing',
          'family',
          'weight',
        ].includes(k),
        '不支持修改 ' + k,
      );
      if (['text', 'size', 'spacing', 'family', 'weight'].includes(k))
        ok(a.type === 'text', '只有文字可使用该操作');
      if (['w', 'h', 'r'].includes(k)) {
        ok(a.type === (k === 'r' ? 'circle' : 'rect'), '宽高只适用于矩形，半径只适用于圆形');
        ok(!a.patches?.length, '局部修饰已固定在图层上，请按比例缩放');
      }
      if (k === 'fill') ok(a.type !== 'image', '请使用圈内着色修改图片');
      if (k === 'text') ok(typeof v === 'string' && v.trim().length && v.length <= 1500, '请提供有效文字');
      if (own(numbers, k))
        ok(
          Number.isFinite(v) && v >= numbers[k][0] && v <= numbers[k][1],
          '调整幅度超过画板范围，请缩小一点',
        );
    }
    return set;
  }
  function guardedApply(d, r, ops) {
    const pre = [],
      post = [];
    if (r.unlock && r.allowed.includes(r.unlock) && pick(d, r.unlock)?.locked) {
      pre.push({ id: r.unlock, set: { locked: false } });
      post.push({ id: r.unlock, set: { locked: true } });
    }
    return A.apply(d, [...pre, ...ops, ...post]);
  }
  function apply(d, r, p, info = {}) {
    const layers = active(d, r);
    ok(r.scope !== 'mask', '仅圈内模式不能改动整个对象');
    ok(p?.revision === version(d), '方案来自旧版本，请重新提交');
    if (Number.isInteger(p.restore)) return restore(d, r, p.restore, info);
    ok(Array.isArray(p.ops) && p.ops.length && p.ops.length <= layers.length, '没有可执行的修改');
    const ids = new Set();
    const ops = p.ops.map((op) => {
      ok(
        obj(op) &&
          Object.keys(op).every((k) => ['id', 'set'].includes(k)) &&
          r.allowed.includes(op.id) &&
          !ids.has(op.id),
        '超出选区或重复修改同一项',
      );
      ids.add(op.id);
      return { id: op.id, set: validateSet(d, pick(d, op.id), op.set) };
    });
    return finish(d, guardedApply(d, r, ops), { ...info, ids: [...ids] });
  }
  function restore(d, r, index, info = {}) {
    active(d, r);
    ok(r.scope !== 'mask', '先切换到整项，再还原对象');
    ok(Number.isInteger(index) && index >= 0 && index <= d.history.length, '找不到该版');
    const older = A.at(d, index);
    const next = structuredClone(d),
      layers = structuredClone(d.layers);
    for (const id of r.allowed) {
      const from = pick(older, id);
      ok(from, '所选版本没有该对象');
      const i = layers.findIndex((l) => l.id === id);
      layers[i] = { ...from, locked: layers[i].locked };
    }
    ok(JSON.stringify(layers) !== JSON.stringify(d.layers), '所选内容和该版本相同');
    next.history.push(next.layers);
    next.layers = layers;
    next.future = [];
    return finish(d, A.check(next), { ...info, ids: r.allowed });
  }
  function material(d, r, id, data, patch, info = {}) {
    const a = active(d, r).find((l) => l.id === id);
    ok(a, '素材不在圈选范围内');
    ok(patch || r.scope !== 'mask', '圈内重绘需要蒙版');
    ok(patch || a.type === 'image', '请选择图片素材');
    const next = { ...d, assets: { ...d.assets } };
    let key = 'asset_' + (version(d) + 1);
    while (own(next.assets, key)) key += '_';
    next.assets[key] = data;
    const set = patch
      ? { patches: [...(a.patches || []), { ...patch, asset: key }] }
      : { asset: key, patches: [] };
    return finish(d, guardedApply(next, r, [{ id, set }]), { ...info, ids: [id] });
  }
  // Even-odd rule is shared by hit detection, mask compositing and the on-screen lasso.
  function inside(poly, x, y) {
    let odd = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[i],
        [bx, by] = poly[j];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
    }
    return odd;
  }
  function bounds(poly) {
    return poly.reduce(
      (b, [x, y]) => [Math.min(x, b[0]), Math.min(y, b[1]), Math.max(x, b[2]), Math.max(y, b[3])],
      [Infinity, Infinity, -Infinity, -Infinity],
    );
  }
  function scan(poly, y) {
    const crosses = [];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[i],
        [bx, by] = poly[j];
      if (ay > y !== by > y) crosses.push(((bx - ax) * (y - ay)) / (by - ay) + ax);
    }
    return crosses.sort((a, b) => a - b);
  }
  function hits(map, poly, tolerance = 0) {
    const { w, h, width, height, ids, pixels } = map;
    if (!poly?.length) return [];
    const scaled = poly.map(([x, y]) => [(x * w) / width, (y * h) / height]);
    const [left, top, right, bottom] = bounds(scaled);
    const totals = map.totals || new Uint32Array(ids.length);
    if (!map.totals) for (const e of pixels) totals[e]++;
    if (poly.length < 3 || right - left < 2 || bottom - top < 2) {
      const cx = clamp(Math.floor(scaled[0][0]), 0, w - 1),
        cy = clamp(Math.floor(scaled[0][1]), 0, h - 1);
      let key = pixels[cy * w + cx],
        nearest = Infinity;
      if (tolerance && (key === 0 || ids[key] === 'paper')) {
        const t = Math.ceil((tolerance * w) / width);
        for (let y = Math.max(cy - t, 0); y <= Math.min(cy + t, h - 1); y++)
          for (let x = Math.max(cx - t, 0); x <= Math.min(cx + t, w - 1); x++) {
            const index = pixels[y * w + x],
              dist = (x - cx) ** 2 + (y - cy) ** 2;
            if (index && ids[index] !== 'paper' && dist < nearest && dist <= t * t) {
              nearest = dist;
              key = index;
            }
          }
      }
      return ids[key] ? [{ id: ids[key], score: 1, coverage: 0, share: 1 }] : [];
    }
    const area = new Uint32Array(ids.length);
    let count = 0;
    for (let y = Math.max(0, Math.floor(top)); y < Math.min(h, Math.ceil(bottom)); y++) {
      const edges = scan(scaled, y + 0.5);
      for (let i = 0; i + 1 < edges.length; i += 2) {
        const end = Math.min(w, Math.ceil(edges[i + 1] - 0.5));
        for (let x = Math.max(0, Math.ceil(edges[i] - 0.5)); x < end; x++) {
          area[pixels[y * w + x]]++;
          count++;
        }
      }
    }
    if (!count) return [];
    const list = [];
    for (let i = 0; i < ids.length; i++) {
      if (!ids[i] || area[i] === 0) continue;
      const coverage = area[i] / Math.max(totals[i], 1),
        share = area[i] / count;
      if (coverage < 0.075 && share < 0.028) continue;
      const score = 0.55 * coverage + 0.45 * share;
      list.push({ id: ids[i], coverage, share, score });
    }
    list.sort((a, b) => b.score - a.score);
    return list.some((a) => a.id !== 'paper') ? list.filter((a) => a.id !== 'paper') : list;
  }
  const colors = {
    深蓝: '#17365d',
    雾蓝: '#809cb5',
    藏蓝: '#203557',
    天蓝: '#5eb6ea',
    浅蓝: '#91c4e8',
    钴蓝: '#204bc4',
    靛蓝: '#283f85',
    群青: '#2846bb',
    宝蓝: '#2352c0',
    墨绿: '#185448',
    橄榄绿: '#767c39',
    深绿: '#164c36',
    浅绿: '#a7d8ac',
    青绿: '#169983',
    灰绿: '#81958b',
    蓝灰: '#657b91',
    灰蓝: '#71889f',
    酒红: '#891834',
    暗红: '#9f2a21',
    朱红: '#e0381d',
    砖红: '#b44933',
    深红: '#9e1e1e',
    粉红: '#ed96ac',
    淡粉: '#f4c6d0',
    玫红: '#d32d6c',
    明黄: '#f9cb38',
    浅黄: '#ffe3a0',
    金黄: '#eab400',
    深灰: '#444444',
    浅灰: '#cccccc',
    灰白: '#eeeae4',
    乳白: '#fff9ee',
    米白: '#f6ecdb',
    纯白: '#ffffff',
    纯黑: '#000000',
    橘红: '#ff4c25',
    橙红: '#f45521',
    紫罗兰: '#7250bb',
    淡紫: '#c4a6e1',
    深紫: '#491a68',
    珊瑚: '#ef7668',
    蓝: '#2558ba',
    黑: '#1d1a19',
    白: '#ffffff',
    红: '#e0381d',
    绿: '#259460',
    黄: '#f0ca22',
    紫: '#8351b9',
    灰: '#898989',
    橙: '#ef792c',
    橘: '#fa8424',
    粉: '#ec8ba4',
    青: '#13abae',
    金: '#c79844',
    棕: '#7f4c34',
    red: '#e0381d',
    blue: '#2558ba',
    black: '#000000',
    white: '#ffffff',
    green: '#259460',
    orange: '#ef792c',
    yellow: '#f0ca22',
    purple: '#8351b9',
  };
  const colorWords = Object.keys(colors)
    .sort((a, b) => b.length - a.length)
    .join('|');
  function colorOf(text) {
    const t = text.trim().toLowerCase().replace(/色$/, '');
    if (/^#[a-f0-9]{6}$/.test(t)) return t;
    if (/^#[a-f0-9]{3}$/.test(t))
      return (
        '#' +
        t
          .slice(1)
          .split('')
          .map((v) => v + v)
          .join('')
      );
    return colors[t] || null;
  }
  function numeric(text) {
    const digits = '零一二三四五六七八九';
    return text
      .replace(/百分之([一二三四五六七八九十百零两\d.]+)/g, '$1%')
      .replace(/[零一二三四五六七八九十百两]+/g, (v) => {
        let n = 0,
          sum = 0;
        for (const c of v) {
          if (c === '十' || c === '百') {
            sum += (n || 1) * (c === '十' ? 10 : 100);
            n = 0;
          } else n = 10 * n + (c === '两' ? 2 : digits.indexOf(c));
        }
        return String(sum + n);
      });
  }
  // Only a color immediately qualifying the source noun narrows a target.
  // Generic names accept neighboring shades. Specific swatches remain exact.
  const shapeColor = new RegExp(
    '(' +
      colorWords +
      ')色?的?(色块|小方块|方块|方形|长条|色条|长方形|圆形|圆点|圆盘|圆圈|圆球|圆环|圆|横条|标题|文字|文案|题名)',
  );
  function sourceColor(text) {
    const match = text.match(shapeColor);
    if (
      !match ||
      /(?:改成|改为|变成|变为|换为|换成|转为|添加|新增|成为|画成)\s*$/.test(text.slice(0, match.index))
    )
      return null;
    return match[1];
  }
  function colorMatch(fill, word) {
    const v = String(fill || '').toLowerCase();
    const hex =
      v === 'black' ? '#000000' : v === 'white' ? '#ffffff' : v.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3');
    if (hex === colorOf(word)) return true;
    if (!/^#[a-f0-9]{6}$/.test(hex) || word.length !== 1) return false;
    const [r, g, b] = hex
      .slice(1)
      .match(/../g)
      .map((x) => parseInt(x, 16));
    const hi = Math.max(r, g, b),
      lo = Math.min(r, g, b),
      delta = hi - lo;
    if (delta < 26) return word === (hi < 62 ? '黑' : lo > 200 ? '白' : '灰');
    const hue =
      ((hi === r ? (g - b) / delta : hi === g ? (b - r) / delta + 2 : (r - g) / delta + 4) * 60 + 360) %
      360;
    const ranges = {
      红: [346, 15],
      橙: [15, 43],
      橘: [15, 43],
      黄: [43, 68],
      绿: [78, 164],
      青: [164, 195],
      蓝: [195, 254],
      紫: [254, 306],
      粉: [315, 346],
    };
    const bounds = ranges[word];
    if (!bounds) return false;
    const [a, bound] = bounds;
    return a < bound ? hue >= a && hue < bound : hue >= a || hue < bound;
  }
  function targets(d, selected, text) {
    const s = text
      .replace(/[「“『《"'][^」”』》"']*[」”』》"']/g, '')
      .replace(/[，,、]?(?:其余|别的|其他|其它|剩下的).*(?:不变|不动|保持|保留|别动)/g, '');
    let list = d.layers.filter((l) => l.visible !== false || /显示|恢复|还原/.test(s));
    let explicit = true;
    if (/标题|题名|主标|文字|字距|字间距|字号|字体|文案|title/i.test(s))
      list = list.filter((l) => l.type === 'text');
    else if (/舞者|人物|人像|衣袖|衬衫|衣服|头发|剪影|舞步|dancer|照片/.test(s))
      list = list.filter((l) => l.type === 'image');
    else if (/背景|底色|纸张|底纸/.test(s)) list = list.filter((l) => l.id === 'paper');
    else if (/色块/.test(s)) list = list.filter((l) => l.type === 'rect' && l.id !== 'paper');
    else if (/方块|方形|小方|square/i.test(s))
      list = list.filter((l) => l.type === 'rect' && l.w === l.h && l.id !== 'paper');
    else if (
      /黑圆|圆形|圆圈|圆点|圆盘|圆球|圆心|圆环|大圆|circle/i.test(s) ||
      (sourceColor(s) && /圆/.test(s))
    )
      list = list.filter((l) => l.type === 'circle');
    else if (/横条|色条|长条|红条|斜杠|红杠|长方形/.test(s))
      list = list.filter(
        (l) => l.type === 'rect' && l.w !== l.h && l.id !== 'paper' && Math.min(l.w, l.h) > 6,
      );
    else if (/引线|细线|斜线/.test(s))
      list = list.filter((l) => ['thread', 'line'].includes(l.id) || /线/.test(l.name || ''));
    else if (/斜轨|轨道/.test(s)) list = list.filter((l) => l.id === 'wedge');
    else if (/射线|长楔|字带/.test(s))
      list = list.filter((l) => l.name?.includes(s.match(/射线|长楔|字带/)[0]));
    else if (/红色部分|所有红色|全部红色|所有红的/.test(s))
      list = list.filter((l) => colorMatch(l.fill, '红'));
    else if (/全图|整幅|整个画面|整体|所有元素/.test(s)) list = list.filter((l) => !l.locked);
    else explicit = false;
    const qualifier = sourceColor(s);
    if (qualifier && explicit) list = list.filter((l) => colorMatch(l.fill, qualifier));
    if (selected.length) list = list.filter((l) => selected.includes(l.id));
    else if (!explicit) return [];
    if (list.length > 1 && /最上|上面那|顶部|最高|最下|底部|最低|最左|最右|最大|最小/.test(s)) {
      const k = /最左|最右/.test(s) ? 'x' : /最大|最小/.test(s) ? 'w' : 'y';
      const sign = /最右|最大|最下|底部|最低/.test(s) ? -1 : 1;
      list = [list.sort((a, b) => sign * ((a[k] ?? 0) - (b[k] ?? 0)))[0]];
    }
    const n = numeric(s).match(/第(\d+)(?:个|块|枚)|方块\s*0?(\d+)/);
    if (n && explicit) list = list.filter((l) => l.id === 'tile' + Number(n[1] || n[2]));
    return list.map((l) => l.id);
  }
  // Exact requests are handled without a model. Unparsed clauses stay intact for the model.
  function plan(d, r, instruction) {
    const layers = active(d, r);
    if (r.scope === 'mask') return null;
    const ops = layers.map((a) => ({ id: a.id, set: {} }));
    let t = instruction
      .trim()
      .replace(
        /[，。；,、;]?\s*(?:除.+?以外|其余|其他|其它|剩下的|位置|大小|角度|文字|颜色|标题|背景|别的)(?:部分|都|的|保持|一律|也|全部|元素|内容|地方)*(?:不变|不动|别动|不要动|别改|不要改|不改|原样)[。！\s]*$/,
        '',
      );
    // Resolve a source color before parsing the requested changes. Keep
    // quoted lettering and explicit destination colors intact.
    const original = sourceColor(t.split(/[「“『《"']/u)[0]);
    if (original && layers.every((l) => l.type !== 'image')) {
      ok(
        layers.every((l) => colorMatch(l.fill, original)),
        '原色与目标不一致，请核对对象',
      );
      t = t.replace(shapeColor, (_, color, noun) => noun);
    }
    const update = (fn) => ops.forEach((o, i) => fn(o.set, layers[i]));
    const textMatch = t.match(
      /(?:标题|题名|文字|文案|内容|字样|字|文本)?(?:从[「“《『"'][^」”》』"']+[」”》』"']|[「“《『"'][^」”》』"']+[」”》』"'])?(?:改成|换成|换为|写成|改为|设为|替换为|替换成|变成|写上|叫作)[\s：:]*[「“《『"']([^」”》』"']+)[」”》』"']/,
    );
    if (textMatch && layers.every((a) => a.type === 'text')) {
      if (/别|不要|不许|先不/.test(t.slice(0, textMatch.index))) return null;
      update((s) => (s.text = textMatch[1]));
      t = t.replace(textMatch[0], '');
    } else if (layers.every((a) => a.type === 'text')) {
      const m = t.match(
        /(?:标题|题名|文案|文字|字样|内容)(?:改成|换成|改为|换为|写成|替换为|叫作)[\s：:]*([^，。；,、;！]+)(?=[，。；,、;！]|$)/,
      );
      if (m && !colorOf(m[1]) && !/色|体|变|放大|缩小|字距|旋转|加粗|加大|移|号|[「“《]/.test(m[1])) {
        update((s) => (s.text = m[1].trim()));
        t = t.replace(m[0], '');
      }
    }
    if (
      /(?:不要|不想|别|禁止|不能|不许|无需|不改|不再|不用|不动|不变|不许|保留|保持|避免|除了|或是|或者|是否|如果|吗[?？]?$)/.test(
        t,
      )
    )
      return null;
    t = numeric(
      t
        .replace(/一起/g, '')
        .toLowerCase()
        .replace(/色块/g, '方块')
        .replace(/\s+/g, '')
        .replace(/％/g, '%')
        .replace(/－/g, '-'),
    );
    // Remove target descriptors before interpreting colors, preserving the destination color.
    t = t
      .replace(
        /(?:原来的|最上面|最下面|最高|最低|中间|右上角|正上方|最大的|最小的|上方|最右边|最左边|第\d+(?:个|枚|块))的?/g,
        '',
      )
      .replace(shapeColor, '')
      .replace(
        /(?:朱红|黑|墨|红|蓝|白|黄色|绿色|米白)?色?(?:小方块|方块|方形|小方|圆形|圆圈|色条|圆盘|圆点|大圆|长条|横条|斜轨|引线|斜线|细线|长楔|红条|射线|圆)(?:0?\d+)?/g,
        '',
      )
      .replace(
        /(?:这个|这些|这\d+[个块项处]|这块|这片|这个地方|这处|这里|这儿|这些|它们|选中的|当前位置|圈起来的|圈中的|圈出的|圈里|圈选的|选区内|所选的?|刚才的|当前的?|舞者|人物|人像|背景|底色|纸张|标题|题名|文案|主标|文字|整组|所有的?|全部的?|全部|都|一起|同时|请帮我|麻烦|帮我|请|只把|只将|将|把|让它|让|它|再|然后|并且|并|另外|以及|也|给我|给|稍微|轻轻|一点点|一些|一下|吧|呀|就好|即可|[，。；,、;！!])/g,
        '',
      );
    const old = t.match(
      /(?:只)?(?:还原|恢复|退回|回到|改回|回退|还回)(?:成|到)?(?:最初(?:的)?(?:版本|版|样子)?|初始(?:版本|版|状态)?|初版|原始(?:版本|版|状态)?|原样|原版|原来(?:的样子)?|第?(\d+)(?:版)|v(\d+)|上1版)(?:的)?(颜色|位置|角度|大小|字号|字体|内容|样式)?$/,
    );
    if (old) {
      const idx = old[0].includes('上1版') ? d.history.length - 1 : Number(old[1] || old[2] || 1) - 1;
      if (idx < 0 || idx > d.history.length) throw Error('找不到这个版本');
      if (!old[3]) return { revision: r.revision, restore: idx };
      const fields = {
        颜色: ['fill'],
        位置: ['x', 'y'],
        角度: ['rotation'],
        大小: ['scale'],
        字号: ['size'],
        字体: ['family', 'weight'],
        内容: ['text'],
        样式: ['fill', 'opacity'],
      }[old[3]];
      const prior = A.at(d, idx);
      update((s, a) => {
        const keys =
          old[3] === '大小' && !a.patches?.length
            ? [...fields, ...(a.type === 'rect' ? ['w', 'h'] : a.type === 'circle' ? ['r'] : [])]
            : fields;
        for (const f of keys) if (pick(prior, a.id)?.[f] != null) s[f] = pick(prior, a.id)[f];
      });
      return { revision: r.revision, ops };
    }
    const take = (regex, fn) => {
      t = t.replace(regex, (...m) => {
        fn(...m);
        return '';
      });
    };
    take(/(宽度|高度|半径)(?:改成|改为|调成|调为|设为|为)?(\d+(?:\.\d+)?)(?:像素|px)?/g, (_, k, n) =>
      update((s, a) => {
        s[{ 宽度: 'w', 高度: 'h', 半径: 'r' }[k]] = round(Number(n) / (a.scale ?? 1));
      }),
    );
    const direction = {
      左: [-1, 0],
      右: [1, 0],
      上: [0, -1],
      下: [0, 1],
      left: [-1, 0],
      right: [1, 0],
      up: [0, -1],
      down: [0, 1],
    };
    function move(dir, amount, unit) {
      const [mx, my] = direction[dir];
      update((s, a) => {
        const n = Number(amount || 24);
        if (mx) s.x = round((s.x ?? a.x) + mx * n * (unit === '%' ? d.width / 100 : 1));
        else s.y = round((s.y ?? a.y) + my * n * (unit === '%' ? d.height / 100 : 1));
      });
    }
    take(
      /(?:移动|挪动|移|挪|平移|偏移|推|move)?(?:向|往|朝)?(左|右|上|下|left|right|up|down)(?:移动|平移|挪动|挪|移|偏移|偏|推|调|提|抬|压|走|靠|滑|降|升|漂|浮|落|沉)?(?:了)?(1点|半格|\d+(?:\.\d+)?)?(像素|px|%|个像素)?/g,
      (_, k, n, unit) => move(k, n === '1点' || n === '半格' ? 24 : n, unit),
    );
    take(
      /(?:以中心为轴)?(?:向)?(逆时针|顺时针|逆向|反向|正向|ccw|cw)?(?:旋转|转动|转|倾斜|倾转|rotate|扭)(到|至|为|成)?([+-]?\d+(?:\.\d+)?)(?:度|°|deg)?(逆时针|顺时针|ccw|cw)?/g,
      (_, dir, abs, n, after) => {
        const delta = (/逆|反向|ccw/.test(dir || after || '') ? -1 : 1) * Number(n);
        update((s, a) => (s.rotation = round((abs ? 0 : (s.rotation ?? a.rotation ?? 0)) + delta)));
      },
    );
    take(/(逆时针|顺时针)(\d+(?:\.\d+)?)(?:度|°)/g, (_, dir, n) =>
      update((s, a) => (s.rotation = round((a.rotation ?? 0) + (dir === '逆时针' ? -1 : 1) * n))),
    );
    take(/(?:角度|旋转角)(?:调到|改成|改为|设为|调成|设成)?([+-]?\d+(?:\.\d+)?)(?:度|°)?/g, (_, n) =>
      update((s) => (s.rotation = +n)),
    );
    take(/(?:放正|摆正|转正|回正)/g, () => update((s) => (s.rotation = 0)));
    take(
      /(字间距|字距|间距|字重|字号|字体大小|不透明度|透明度|大小|尺寸|比例)(设为|设置为|改为|改成|调成|调整到|调到|降到|减至|增加到|变成|变为|设成|到|为|调整为|调为|增加|加大|减小|减少|降低|缩小|放大|加|减|\+|-)?([+-]?\d+(?:\.\d+)?)(%|像素|px|磅|号|倍)?/g,
      (_, field, op, v, u) => {
        const key =
          {
            字间距: 'spacing',
            间距: 'spacing',
            字距: 'spacing',
            字重: 'weight',
            字号: 'size',
            字体大小: 'size',
            不透明度: 'opacity',
            透明度: 'opacity',
          }[field] || 'scale';
        const rel = /^(增加|加大|减小|减少|降低|缩小|放大|加|减|\+|-)$/.test(op || '');
        const sign = /^(减|降|缩|-)/.test(op || '') ? -1 : 1;
        update((s, a) => {
          const prev = a[key] ?? (key === 'spacing' ? 0 : 1);
          const unit = key === 'opacity' || key === 'scale';
          let num = Number(v);
          if (u === '%' || (unit && num > 1 && u !== '倍')) num = num / 100;
          if (u === '%' && !unit) num *= prev;
          s[key] = round(rel ? prev + num * sign : num);
        });
      },
    );
    take(
      /(?:等比|整体)?(放大|缩小|加大|变大|变小|大|小|缩放|收小|增大|减小|放到|缩到|缩至|scale)(到|至|为|成)?(1点|半|\d+(?:\.\d+)?)?(%|倍|成)?/g,
      (_, verb, abs, n, u) => {
        if (!n && !/放大|缩小|变小|变大/.test(verb)) {
          t += '?';
          return;
        }
        const by = n === '1点' || !n ? 0.1 : n === '半' ? 0.5 : Number(n) / (u === '成' ? 10 : 100);
        const factor =
          u === '倍' ? Number(n) : abs || /到|至/.test(verb) ? by : 1 + (/小/.test(verb) ? -1 : 1) * by;
        update((s, a) => {
          const k = a.type === 'text' ? 'size' : 'scale';
          s[k] = round((a[k] ?? 1) * factor);
        });
      },
    );
    take(
      /(?:字体)?(?:改用|换成|改为|改成|换用|用|变成)?(宋体|明体|衬线体|无衬线体|黑体|等宽体|楷体)/g,
      (_, face) =>
        update(
          (s) =>
            (s.family =
              face === '楷体'
                ? 'Kaiti SC, KaiTi, STKaiti, Noto Serif CJK SC, serif'
                : /^(宋体|明体|衬线体)$/.test(face)
                  ? family.serif
                  : face === '等宽体'
                    ? family.mono
                    : family.sans),
        ),
    );
    take(/(?:字体|字重)?(?:变|改|加|变得)?(粗体|更粗|粗|细体|更细|细)(?:1点)?/g, (_, v) =>
      update(
        (s, a) =>
          (s.weight = /粗/.test(v)
            ? Math.min(1000, Math.max((a.weight || 400) + 200, 700))
            : Math.max(100, (a.weight || 400) - 200)),
      ),
    );
    take(/(?:字距|字间距)(拉开|松|紧|收紧|大|小|宽|窄)(?:1点)?/g, (_, v) =>
      update(
        (s, a) =>
          (s.spacing = round(
            (a.spacing ?? 0) + (/紧|小|窄/.test(v) ? -1 : 1) * Math.max(4, (a.size ?? 100) * 0.06),
          )),
      ),
    );
    take(/(?:居中|移到中心|移到中间|放在正中)/g, () =>
      update((s) => {
        s.x = d.width / 2;
        s.y = d.height / 2;
      }),
    );
    take(/(隐藏|暂时隐藏|拿掉|移除|去掉|删除|删掉|显示|取消隐藏|重新显示)/g, (_, v) =>
      update((s) => (s.visible = /显示|取消/.test(v))),
    );
    const colorR = new RegExp(
      '(?:填充颜色|填充色|颜色|配色|填色)?(?:改成|改为|换成|涂成|调成|做成|换为|设为|改|换|用|着色为|变为|变成|染成|变|color|to|为)?(#[a-f0-9]{6}|#[a-f0-9]{3}|' +
        colorWords +
        ')(?:色)?',
      'gi',
    );
    take(colorR, (_, word) => update((s) => (s.fill = colorOf(word))));
    if (
      t.replace(/(?:的|再|1点|只|1下|就|吗|呢|了|则|正常|即可|给|可以|想要|想|我)/g, '') ||
      ops.some((o) => !Object.keys(o.set).length)
    )
      return null;
    return { revision: r.revision, ops };
  }
  function describe(d, p) {
    const parts = [],
      f = (n) => Number(n.toFixed(2)),
      names = {
        text: '文字',
        w: '宽度',
        h: '高度',
        r: '半径',
        size: '字号',
        weight: '字重',
        spacing: '字距',
        opacity: '不透明度',
        scale: '大小',
        family: '字体',
        fill: '填色',
        rotation: '旋转',
        x: '横移',
        y: '纵移',
        visible: '显示',
      };
    if (p.restore != null) return '恢复到第 ' + (p.restore + 1) + ' 版';
    for (const op of p.ops || []) {
      const a = pick(d, op.id);
      for (const [k, v] of Object.entries(op.set)) {
        if (a[k] === v) continue;
        const delta = typeof v === 'number' ? f(v - (a[k] ?? 0)) : 0;
        const s =
          k === 'text'
            ? '文字改为「' + v + '」'
            : k === 'fill'
              ? '改为 ' + v.toUpperCase()
              : k === 'family'
                ? /Serif|Song/.test(v)
                  ? '换用宋体'
                  : /Kaiti/.test(v)
                    ? '换用楷体'
                    : '更新字体'
                : k === 'visible'
                  ? v
                    ? '显示对象'
                    : '隐藏对象'
                  : k === 'rotation'
                    ? (delta > 0 ? '顺' : '逆') + '时针转 ' + Math.abs(delta) + '°'
                    : k === 'x' || k === 'y'
                      ? '向' +
                        (k === 'x' ? (delta > 0 ? '右' : '左') : delta > 0 ? '下' : '上') +
                        '移 ' +
                        Math.abs(delta) +
                        ' px'
                      : names[k] + ' ' + (/opacity|scale/.test(k) ? f(v * 100) + '%' : f(v));
        if (!parts.includes(s)) parts.push(s);
      }
    }
    return (p.ops?.length > 1 ? '调整 ' + p.ops.length + ' 项，' : '') + parts.slice(0, 5).join('，');
  }
  globalThis.Studio = Object.freeze({
    load,
    version,
    active,
    apply,
    navigate,
    restore,
    material,
    inside,
    bounds,
    scan,
    hits,
    targets,
    sourceColor,
    plan,
    describe,
    pick,
    colorOf,
    colors,
    family,
    numeric,
    round,
    clamp,
    ok,
  });
})();
