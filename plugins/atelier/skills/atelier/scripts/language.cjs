'use strict';
// The host AI can supply an explicit plan. These exact Chinese shortcuts also work without a model.
require('./studio.cjs');
const S = globalThis.Studio,
  { ok } = S;
const escape = (s) => s.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, '\\$&');
function locate(work, text, requested) {
  const count = work.docs.length;
  const raw = (text || '').trim();
  let msg = raw,
    board = 0;
  const numbers = raw.match(/第([零一二三四五六七八九十两\d]+)(?:幅|张|版画|块画板)(?:海报|图)?(?:的)?/);
  const letter = raw.match(
    /(左|右|中)(?:边|侧|手边|间)?(?:的|那|这|的那)?(?:幅|张|幅图|张图|图|画板|海报|联|边那张|边那幅)(?:画面|海报|图)?(?:的)?/,
  );
  if (numbers && count > 1) {
    board = +S.numeric(numbers[1]);
    msg = raw.replace(numbers[0], '');
  } else if (count > 1 && letter) {
    board = letter[1] === '左' ? 1 : letter[1] === '右' ? count : Math.ceil(count / 2);
    msg = raw.replace(letter[0], '');
  } else {
    for (const [i, d] of work.docs.entries()) {
      if (!d.name) continue;
      const pattern = new RegExp(
        '(?:^|^请|^请把|^把|^只把|^将|^在|^请将)[「“《"]?' +
          escape(d.name) +
          '[」”》"]?(?:里|中|上|那幅|那张|这张|这幅|的|海报)(?:的)?',
      );
      const hit = msg.match(pattern);
      if (hit) {
        board = i + 1;
        msg = msg.slice(hit[0].length);
        break;
      }
    }
    if (!board && count > 1 && /^(?:请|把|只把)?中间的?(?:舞者|人物|人像|舞蹈者|舞蹈演员)/.test(raw)) {
      const figures = work.docs
        .map((d, i) => (d.layers.some((l) => l.type === 'image') ? i + 1 : 0))
        .filter(Boolean);
      if (figures.length === 1) {
        board = figures[0];
        msg = msg.replace(/中间的?/, '');
      }
    }
  }
  if (requested && board) ok(requested === board, '文字和批注指向不同的画板，请核对范围');
  let resolved = board || requested;
  if (!resolved && count > 1) {
    const boards = work.docs.map((d, i) => (S.targets(d, [], msg).length ? i + 1 : 0)).filter(Boolean);
    if (boards.length === 1) resolved = boards[0];
  }
  resolved = resolved || work.index + 1;
  ok(Number.isInteger(resolved) && resolved >= 1 && resolved <= count, '画板不存在');
  // Remove protected trailing descriptions without swallowing a second positive edit.
  msg = msg.replace(
    /[，,；;。]\s*(?:(?:不要|别|不用|不许)(?:改动|动|修改|调整|改)[^，,；;。]*|[^，,；;。]{0,32}(?:别动|不动|不变|不改|保持原样|照旧))[。！\s]*$/,
    '',
  );
  const d = work.docs[resolved - 1];
  const part = msg.match(
    /(上|下|左|右)半(?:部分|张|边|幅|面|部|区)(?:的)?|(左上|右上|左下|右下)(?:角)?(?:的)?(?:四分之一|1\/4)(?:的)?/,
  );
  let box;
  if (part) {
    const dir = part[1] || part[2];
    const w = /左|右/.test(dir) ? Math.floor(d.width / 2) : d.width,
      h = /上|下/.test(dir) ? Math.floor(d.height / 2) : d.height;
    box = [dir.includes('右') ? d.width - w : 0, dir.includes('下') ? d.height - h : 0, w, h];
    msg = msg.replace(part[0], '');
  }
  return { board: resolved, msg, box, explicit: !!board };
}
function resolve(d, selection, ids, msg, { all = false, unlock } = {}) {
  const pool = selection
    ? [...new Set(selection.regions.flatMap((g) => g.candidates.map((c) => c.id)))]
    : [];
  const plural =
    all || /一起|全部|都|所有|每个|这几|这些|同时|两个|两块|三块|这两|这三|同样|整组/.test(msg);
  let result,
    command = msg,
    via = '';
  if (ids?.length) {
    ok(
      ids.every((id) => !selection || pool.includes(id)),
      '指定对象不在圈选范围',
    );
    result = ids;
    via = 'ids';
  } else {
    const ranked = msg.match(
      /(最上面|最上方|顶部|最高|最下面|最下方|最低|底部|最左边|最右边|最左侧|最右侧|最大|最小|右上角|左下角)(?:的)?(?:([一二三四五六七八九十两\d]+)(?:个|枚|块))?/,
    );
    const noun = ranked ? msg.replace(ranked[0], '') : msg;
    let found = S.targets(d, selection ? pool : [], noun);
    const independent = S.targets(d, [], noun);
    if (selection && independent.length && !found.length) throw Error('文字和圈选的目标不一致，请核对范围');
    if (selection && !independent.length) {
      ok(!S.sourceColor(noun), '文字中的原色和候选不一致，请核对选区');
      found = selection.allowed;
    }
    if (!selection && !found.length) {
      const exact = d.layers.filter((l) => l.name && l.name.length >= 2 && noun.includes(l.name));
      if (exact.length === 1) {
        found = [exact[0].id];
        command = command.replace(exact[0].name, '');
      }
    }
    if (!selection && !found.length) {
      const visible = d.layers.filter((l) => !l.locked && l.visible !== false);
      if (visible.length === 1 && visible[0].type === 'image') found = [visible[0].id];
    }
    if (ranked) {
      const [desc, dir, num] = ranked;
      const amount = num ? +S.numeric(num) : 1;
      const key = /左边|右边|左侧|右侧/.test(dir) ? 'x' : /最大|最小/.test(dir) ? 'area' : 'y';
      const sign = /最右|最大|最下|底部|最低|左下/.test(dir) ? -1 : 1;
      function val(id) {
        const a = S.pick(d, id);
        return key === 'area'
          ? (a.w ?? a.r ?? a.size ?? 0) * (a.h ?? a.r ?? a.size ?? 1) * (a.scale ?? 1) ** 2
          : (a[key] ?? 0);
      }
      found = [...found].sort((a, b) => sign * (val(a) - val(b)));
      ok(found.length >= amount && amount > 0, '符合描述的目标数量不足');
      ok(
        found.length === amount || val(found[amount - 1]) !== val(found[amount]),
        '多个对象符合这个位置，请确认目标',
      );
      found = found.slice(0, amount);
      command = command.replace(desc, '');
    }
    const matches = selection?.regions?.length === found.length && !selection?.ambiguous;
    if (found.length > 1 && !plural && !matches && !ranked?.[2])
      throw Error('多个对象符合描述，请确认要修改的是哪一项或是否一起修改');
    if (selection?.ambiguous && found.length !== 1 && !plural && !ranked)
      throw Error('圈中有多个可能对象，请确认范围');
    result = found;
    via = selection ? 'selection' : 'description';
  }
  ok(result?.length, '未找到对应对象，可按画板、内容或位置进一步定位');
  ok(new Set(result).size === result.length && result.every((id) => S.pick(d, id)), '对象编号不存在或重复');
  if (result.some((id) => S.pick(d, id).locked && id !== unlock))
    throw Error('目标已锁定。只在明确要改这项时临时解除保护');
  return { ids: result, command, via };
}
// Several independent, unambiguous layer edits may share one version. Never
// execute a subset. For other multi-clause instructions the host writes a plan.
function shortcut(d, parts, options = {}) {
  if (!parts.length || parts.length > 16 || parts.some((q) => /[「“『《"'][^」”』》"']*$/.test(q))) return;
  const revision = S.version(d),
    ops = [];
  for (const part of parts) {
    const { ids, command } = resolve(d, null, options.ids, part, options);
    if (ids.length !== 1 || ops.some((op) => op.id === ids[0])) return;
    const layer = S.pick(d, ids[0]);
    let instruction = command;
    // Qualifiers must match an actual shape before stripping them from the instruction.
    const marker = part.match(
      /^(?:然后|再)?(?:把|将)?([左右])(?:侧|边)(?:的|那块|那个)?([红橙黄绿蓝紫黑白])色?(?:色块|方块|圆形|圆盘|长条)(.+)$/,
    );
    if (marker && ['rect', 'circle'].includes(layer.type)) {
      if (
        !S.colorMatch(layer.fill, marker[2]) ||
        (marker[1] === '右' ? layer.x <= d.width / 2 : layer.x >= d.width / 2)
      )
        throw Error('原色或位置与目标不一致，请核对对象');
      instruction = marker[3];
    }
    const plan = S.plan(
      d,
      { allowed: ids, revision, scope: 'selection', unlock: options.unlock },
      instruction,
    );
    if (parts.length === 1 && plan?.restore != null)
      return { ids, action: 'restore', to: plan.restore + 1 };
    if (!plan?.ops?.length || plan.ops.length !== 1) return;
    ops.push(plan.ops[0]);
  }
  if (ops.length > 1) return { ids: ops.map((op) => op.id), action: 'edit', proposal: { revision, ops } };
}
module.exports = { locate, resolve, shortcut };
