/* Convert a model's suggestions into bounded changes. No generated HTML or code is evaluated. */
(() => {
  'use strict';
  const A = globalThis.Atelier,
    S = globalThis.Studio,
    { clamp, round, ok } = S;
  const hex = (v) => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v);
  const text = (v, n = 120) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  function context(d, r, instruction) {
    const C = require('./continuity.cjs');
    const state = C.snapshot(d);
    const intent = C.details(state).filter(
      (row) =>
        C.active(row) &&
        (row.scope === 'board' || (row.scope === 'layer' && r.allowed.includes(row.target))),
    );
    const layers = S.active(d, r).map((a) =>
      Object.fromEntries(
        Object.entries(a)
          .filter(([k]) =>
            [
              'id',
              'name',
              'type',
              'x',
              'y',
              'w',
              'h',
              'rotation',
              'scale',
              'r',
              'fill',
              'size',
              'spacing',
              'weight',
              'opacity',
              'text',
            ].includes(k),
          )
          .map(([k, v]) => [k, typeof v === 'string' ? text(v, 130) : v]),
      ),
    );
    const history = (d.notes || [])
      .slice(0, d.history.length)
      .filter((v) => v?.ids?.some((id) => r.allowed.includes(id)))
      .slice(-2)
      .map((v) => text(v.message, 80));
    return {
      board: [d.width, d.height],
      scope: r.scope,
      layers,
      history,
      intent,
      guidance: state.guidance,
      instruction: text(instruction, 900),
    };
  }
  function interpret(d, r, raw) {
    const layers = S.active(d, r);
    const note = text(raw?.note);
    if (raw?.kind === 'redraw' || raw?.kind === 'clarify') return { kind: raw.kind, note };
    ok(
      raw?.kind === 'edit' && Array.isArray(raw.changes) && raw.changes.length && raw.changes.length <= 80,
      '没有明确可执行的调整',
    );
    let paint;
    const out = new Map(),
      seen = new Set();
    for (const change of raw.changes) {
      const m = text(change, 440).match(/^(\S+)\s+([a-z]+)\s+(.+)$/);
      ok(m, '模型返回的调整缺少参数');
      const [, id, k, v] = m;
      const a = layers.find((x) => x.id === id);
      ok(a && !seen.has(id + ' ' + k), '修改对象不在选区内或重复。请按描述或范围核对目标');
      seen.add(id + ' ' + k);
      const n = Number(v);
      if (k !== 'text' && k !== 'fill' && k !== 'tint' && k !== 'family')
        ok(Number.isFinite(n), '模型返回了无效数值');
      if (k === 'fill' || k === 'tint') ok(hex(v), '请输入具体颜色');
      if (k === 'tint' && a.type !== 'image' && r.scope !== 'mask') {
        out.set(id, { ...out.get(id), fill: v });
        continue;
      }
      if (
        ['light', 'contrast', 'saturation', 'blur', 'tint', 'gray'].includes(k) ||
        (k === 'fill' && (a.type === 'image' || r.scope === 'mask'))
      ) {
        ok(raw.changes.length === 1 && layers.length === 1, '局部调色需要单独修改一处');
        const effect = k === 'fill' ? 'tint' : k;
        ok(['gray', 'tint'].includes(effect) || Math.abs(n) <= 100, '调色幅度过大');
        paint = { kind: 'paint', effect, value: effect === 'tint' ? v : n, id, note };
        continue;
      }
      ok(r.scope !== 'mask', '已限定在圈内，移动整项前请切换到整项模式');
      const s = out.get(id) || {};
      switch (k) {
        case 'dx':
          s.x = round(a.x + n);
          break;
        case 'dy':
          s.y = round(a.y + n);
          break;
        case 'turn':
          s.rotation = round((a.rotation || 0) + n);
          break;
        case 'zoom':
          ok(n > 0 && n <= 8, '缩放幅度过大');
          s.scale = round((a.scale ?? 1) * n);
          break;
        case 'opacity':
          s.opacity = round(n);
          break;
        case 'fill':
          s.fill = v;
          break;
        case 'family':
          ok(['sans', 'serif', 'mono'].includes(v), '字体无效');
          s.family = S.family[v];
          break;
        case 'text':
          s.text = v;
          break;
        case 'w':
        case 'h':
        case 'r':
        case 'spacing':
        case 'size':
        case 'weight':
          s[k] = round(n);
          break;
        default:
          throw Error('这次修改需要重新理解，请换个说法');
      }
      out.set(id, s);
    }
    return paint || { revision: r.revision, ops: Array.from(out, ([id, set]) => ({ id, set })), note };
  }
  function localPaint(instruction) {
    if (/(?:不要|别|禁止|不许|不改|不要动|不变|变成一|改成一|保留|不想)/.test(instruction)) return null;
    const t = instruction
      .toLowerCase()
      .replace(/[\s,，!！。；;、]/g, '')
      .replace(
        /(?:只改圈内|圈中的|圈住的|选中的|圈内的?|圈里的?|这里|这处|这部分|这一块|这一片|这一处|选区的?|选区内|整张|整个|整幅|这张|这个|图像|图片|照片|画面|舞者|人物|部分|颜色|区域|色调|一下|请|帮我|只把|把|只|再|让它|稍微|给它)/g,
        '',
      )
      .replace(
        /^(?:改成|换为|换成|改为|调为|设为|变成|变为|染成|涂成|调成|加个|加|做成|上|用|填充|填成|改|变)/,
        '',
      );
    const col = S.colorOf(t);
    if (col && typeof col === 'string') return { effect: 'tint', value: col };
    if (/^(?:黑白|灰度|去色|去掉颜色|褪色)$/.test(t)) return { effect: 'gray', value: 100 };
    const m = t.match(
      /^(提亮|调亮|亮度增加|亮度提高|亮|变亮|加亮|压暗|调暗|降低亮度|暗|变暗|加深|加大对比度|增强对比度|提高对比度|降低对比度|降低饱和度|提高饱和度|饱和度降低|饱和度提高|模糊|虚化|柔焦|blur|darken|brighten)(?:一点点|一点|一些|(\d+(?:\.\d+)?)(?:％|%|px|像素)?)?$/,
    );
    if (!m) return null;
    const effect = /对比/.test(m[1])
      ? 'contrast'
      : /饱和/.test(m[1])
        ? 'saturation'
        : /模糊|虚化|柔焦|blur/.test(m[1])
          ? 'blur'
          : 'light';
    const value =
      clamp(Number(m[2] ?? (effect === 'blur' ? 6 : 15)), 1, effect === 'blur' ? 32 : 100) *
      (/暗|加深|降低|dark/.test(m[1]) ? -1 : 1);
    return { effect, value };
  }
  const labels = {
    ring: '圆环',
    wave: '弧线',
    block: '色面',
    disc: '圆形',
    line: '线条',
    beam: '长楔',
    grid: '平行线',
    arc: '半弧',
    fold: '折面',
    oval: '椭圆',
    spiral: '旋线',
    diamond: '菱形',
    stripe: '斜纹',
    dots: '点阵',
    brush: '笔触',
    fan: '扇面',
    ripple: '涟漪',
    window: '开口',
    orbit: '轨迹',
    cross: '交叉',
    star: '星芒',
    hill: '起伏',
    ribbon: '飘带',
  };
  function shape(type, w, h) {
    const x = round(w / 2),
      y = round(h / 2);
    if (type === 'block' || type === 'line')
      return { type: 'rect', w, h: type === 'line' ? Math.max(1, Math.min(h, 9)) : h };
    if (type === 'disc') return { type: 'circle', r: x };
    const ellipse = (a, b) =>
      'M' + -a + ' 0 A' + a + ' ' + b + ' 0 1 1 ' + a + ' 0 A' + a + ' ' + b + ' 0 1 1 ' + -a + ' 0Z';
    const hole = (a, b) =>
      'M' + -a + ' 0 A' + a + ' ' + b + ' 0 1 0 ' + a + ' 0 A' + a + ' ' + b + ' 0 1 0 ' + -a + ' 0Z';
    const poly = (points) =>
      'M' + points.map(([u, v]) => round(u * x) + ' ' + round(v * y)).join('L') + 'Z';
    const ramp = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join(' ');
    let d = '';
    switch (type) {
      case 'oval':
        d = ellipse(x, y);
        break;
      case 'ring':
      case 'orbit': {
        const p = type === 'orbit' ? 0.975 : 0.77;
        d = ellipse(x, y) + ' ' + hole(round(x * p), round(y * p));
        break;
      }
      case 'ripple':
        d = ramp(7, (i) => {
          const a = round(x * (1 - i * 0.13)),
            b = round(y * (1 - i * 0.13));
          return ellipse(a, b) + ' ' + hole(round(a - x * 0.022), round(b - y * 0.022));
        });
        break;
      case 'grid':
      case 'stripe':
        d = ramp(13, (i) => {
          const u = i * 0.16 - 1;
          return poly([
            [u, -1],
            [u + 0.055, -1],
            [u + 0.055, 1],
            [u, 1],
          ]);
        });
        break;
      case 'dots':
        d = ramp(45, (i) => {
          const u = i % 9,
            v = Math.floor(i / 9),
            a = round(x * (u - 4) * 0.23),
            b = round(y * (v - 2) * 0.44),
            z = round(Math.min(x, y) * (0.022 + 0.011 * u));
          return (
            'M' +
            (a - z) +
            ' ' +
            b +
            'a' +
            z +
            ' ' +
            z +
            ' 0 1 1 ' +
            2 * z +
            ' 0a' +
            z +
            ' ' +
            z +
            ' 0 1 1 ' +
            -2 * z +
            ' 0Z'
          );
        });
        break;
      case 'arc':
        d =
          'M-' +
          x +
          ' 0 A' +
          x +
          ' ' +
          y +
          ' 0 1 1 ' +
          x +
          ' 0 L' +
          x * 0.72 +
          ' 0 A' +
          x * 0.72 +
          ' ' +
          y * 0.72 +
          ' 0 1 0 -' +
          x * 0.72 +
          ' 0Z';
        break;
      case 'window':
        d =
          poly([
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ]) +
          ' ' +
          poly([
            [-0.8, -0.78],
            [-0.8, 0.9],
            [0.6, 0.9],
            [0.6, -0.78],
          ]);
        break;
      case 'beam':
        d = poly([
          [-1, 0],
          [1, -1],
          [1, 1],
        ]);
        break;
      case 'diamond':
        d = poly([
          [0, -1],
          [1, 0],
          [0, 1],
          [-1, 0],
        ]);
        break;
      case 'fold':
        d = poly([
          [-1, -0.8],
          [-0.24, -0.14],
          [0.2, -1],
          [1, 0.72],
          [0.4, 0.05],
          [0.04, 1],
        ]);
        break;
      case 'cross':
        d = poly([
          [-0.16, -1],
          [0.16, -1],
          [0.16, -0.16],
          [1, -0.16],
          [1, 0.16],
          [0.16, 0.16],
          [0.16, 1],
          [-0.16, 1],
          [-0.16, 0.16],
          [-1, 0.16],
          [-1, -0.16],
          [-0.16, -0.16],
        ]);
        break;
      case 'fan':
        d = ramp(14, (i) => {
          const a = (i * Math.PI) / 14;
          return poly([
            [0, 0.6],
            [Math.cos(a), -Math.sin(a)],
            [Math.cos(a + 0.12), -Math.sin(a + 0.12)],
          ]);
        });
        break;
      case 'star':
        d = poly(
          Array.from({ length: 24 }, (_, i) => [
            Math.cos((i * Math.PI) / 12) * (i % 2 ? 0.18 : 1),
            Math.sin((i * Math.PI) / 12) * (i % 2 ? 0.18 : 1),
          ]),
        );
        break;
      case 'spiral': {
        const point = (i, d) => [(i / 210 + d) * Math.cos(i * 0.135), (i / 210 + d) * Math.sin(i * 0.135)];
        d = poly([
          ...Array.from({ length: 200 }, (_, i) => point(i, 0)),
          ...Array.from({ length: 200 }, (_, i) => point(199 - i, 0.028)),
        ]);
        break;
      }
      case 'brush':
        d = ramp(14, (i) => {
          let a = i / 7 - 1;
          return poly([
            [-1 + (i % 3) * 0.065, a],
            [0.75 + Math.sin(i) * 0.24, a - 0.18],
            [0.96, a - 0.1],
            [-1, a + 0.18],
          ]);
        });
        break;
      case 'hill':
        d = 'M-' + x + ' ' + y + ' Q-' + x * 0.45 + ' -' + y + ' 0 -' + y + ' T' + x + ' ' + y + 'Z';
        break;
      case 'wave':
      case 'ribbon': {
        const z = type === 'wave' ? 0.1 : 0.45;
        d =
          'M-' +
          x +
          ' 0C-' +
          x * 0.28 +
          ' -' +
          y * 2.5 +
          ' ' +
          x * 0.1 +
          ' ' +
          y * 2.5 +
          ' ' +
          x +
          ' 0L' +
          x +
          ' ' +
          y * z +
          'C' +
          x * 0.1 +
          ' ' +
          y * (2.5 + z) +
          ' -' +
          x * 0.28 +
          ' -' +
          y * (2.5 - z) +
          ' -' +
          x +
          ' ' +
          y * z +
          'Z';
        break;
      }
      default:
        throw Error('图形类型无效');
    }
    return { type: 'path', d };
  }
  const ratios = {
    '1:2': [1024, 2048],
    '2:3': [1200, 1800],
    '3:4': [1200, 1600],
    '4:5': [1200, 1500],
    '1:1': [1400, 1400],
    '16:9': [1920, 1080],
    '9:16': [1080, 1920],
  };
  const basic = (id, name, x, y, fill, rotation = 0) => ({
    id,
    name,
    x,
    y,
    rotation,
    scale: 1,
    opacity: 1,
    visible: true,
    locked: false,
    fill,
  });
  function compose(idea, prefs = {}) {
    const [w, h] = ratios[prefs.ratio] || ratios['3:4'];
    const title = text(prefs.title, 100) || text(idea.title, 100) || '无题';
    const palette = { paper: '#f4efe4', ink: '#161b1b', accent: '#e24522', extra: '#295c90' };
    for (const k of Object.keys(palette)) if (hex(idea[k])) palette[k] = idea[k];
    const color = (name) => {
      const k = name?.toLowerCase().replace(/^#/, '');
      return Object.hasOwn(palette, k) ? palette[k] : hex(name) ? name : palette.ink;
    };
    const layers = [
      { ...basic('paper', '背景', w / 2, h / 2, palette.paper), type: 'rect', w, h, locked: true },
    ];
    for (const line of (idea.objects || []).slice(0, 30)) {
      const [type, ...args] = text(line).split(/\s+/);
      const [cx, cy, width, height, angle] = args.slice(0, 5).map(Number);
      if (!Object.hasOwn(labels, type) || ![cx, cy, width, height, angle].every(Number.isFinite)) continue;
      const id = 'shape' + layers.length;
      layers.push({
        ...basic(
          id,
          labels[type] + ' ' + layers.length,
          round((clamp(cx, 0, 100) * w) / 100),
          round((clamp(cy, 0, 100) * h) / 100),
          color(args[5]),
          clamp(angle, -360, 360),
        ),
        ...shape(
          type,
          round((w * clamp(width, 0.15, 180)) / 100),
          round((h * clamp(height, 0.15, 180)) / 100),
        ),
      });
    }
    ok(layers.length > 2, '画面还不完整，请再创作一次');
    const caption = text(idea.caption).split(/\s+/),
      val = (i, b) => (caption[i] && Number.isFinite(+caption[i]) ? +caption[i] : b);
    const size = round(
      Math.min((clamp(val(2, 10), 3, 21) * w) / 100, (w * 0.87) / (Array.from(title).length * 1.12)),
    );
    const margin = Math.min(0.47, (size * Array.from(title).length * 0.56) / w + 0.04);
    const x = round(w * clamp(val(0, 23) / 100, margin, 1 - margin)),
      y = round(h * clamp(val(1, 85) / 100, 0.07, 0.92));
    const face = Object.hasOwn(S.family, caption[4]) ? caption[4] : 'sans';
    if (!prefs.noTitle && (text(idea.caption) || prefs.addTitle === true))
      layers.push({
        ...basic(
          'title',
          '标题',
          x,
          y,
          color(caption[5]) === palette.paper ? palette.ink : color(caption[5]),
          clamp(val(3, 0), -90, 90),
        ),
        type: 'text',
        text: title,
        size,
        weight: face === 'serif' ? 500 : 800,
        spacing: round(size * 0.09),
        family: S.family[face],
      });
    const doc = {
      format: 'atelier/1',
      name: title,
      width: w,
      height: h,
      layers,
      history: [],
      future: [],
      assets: {},
      revision: 0,
      notes: [],
    };
    return S.load({ format: 'atelier.work/1', title, docs: [A.check(doc)], index: 0, inspiration: prefs });
  }
  globalThis.Director = Object.freeze({
    context,
    interpret,
    localPaint,
    compose,
    shape,
    labels,
    ratios,
    basic,
  });
})();
