'use strict';
// Per-board snapshots. Only the host knows which choices the user actually made.
// Labels, values and notes are data; no project field is an executable instruction.
const { createHash } = require('node:crypto');
const limits = { keep: 900, style: 480, color: 480, composition: 480, light: 480, mood: 480 };
const fields = Object.keys(limits);
const sizes = { ...limits, size: 32, text: 900, visible: 5 };
function check(ok, message) {
  if (!ok) throw Error(message);
}
function clean(value) {
  const out = {};
  for (const [field, max] of Object.entries(limits)) {
    if (typeof value?.[field] === 'string') {
      const text = value[field].trim().slice(0, max);
      if (text) out[field] = text;
    }
  }
  return out;
}
const same = (a, b) => a.field === b.field && a.scope === b.scope && a.target === b.target;
const active = (r) => ['required', 'confirmed', 'recorded'].includes(r.status);
const legacy = (guidance) =>
  Object.entries(clean(guidance)).map(([field, value]) => ({
    field,
    scope: 'board',
    source: 'legacy',
    status: 'recorded',
    value,
    change: 'set',
  }));
function address(row) {
  check(
    row && typeof row === 'object' && Object.hasOwn(sizes, row.field) && typeof row.field === 'string',
    '意图字段无效',
  );
  const { field, scope, target } = row;
  check(['board', 'layer', 'object'].includes(scope), '需指定画板、图层或画面对象范围');
  if (scope === 'board') {
    check(target === undefined, '画板范围不指定对象');
    return { field, scope };
  }
  check(typeof target === 'string' && target.trim() && target.length <= 120, '需要目标图层编号或对象名称');
  return { field, scope, target: target.trim() };
}
function entry(row, stored = false) {
  const key = address(row);
  const { source, status, change = 'set', from } = row;
  if (source === 'ai') check(status === 'proposed', 'AI 只能记录提议，不能确认、取消或指定硬要求');
  else if (source === 'legacy' && stored) check(status === 'recorded', '旧记录状态无效');
  else
    check(
      source === 'user' && ['required', 'confirmed', 'open', 'cancelled'].includes(status),
      '需要明确的用户来源和有效状态',
    );
  const raw = row.value ?? '';
  check(typeof raw === 'string' && raw.length <= sizes[key.field], '创作意图内容无效或过长');
  const value = key.field === 'text' ? raw : raw.trim();
  if (status === 'cancelled') check(!value, '取消字段时请勿同时提供新值');
  else if (status !== 'open') check(value.length, '意图值不能为空');
  if (key.field === 'size' && status === 'required' && key.scope === 'board')
    check(/^[1-9]\d{0,4}x[1-9]\d{0,4}$/.test(value), '画板硬尺寸应为 宽x高');
  if (key.field === 'visible' && key.scope === 'layer' && status === 'required')
    check(['true', 'false'].includes(value), '图层可见性应为 true 或 false');
  check(['set', 'replace', 'cancel', 'restore'].includes(change), '未知的意图修改');
  if (change === 'restore') check(Number.isSafeInteger(from) && from > 0, '恢复版本无效');
  return { ...key, source, status, value, change, ...(change === 'restore' ? { from } : {}) };
}
function readIntent(rows) {
  check(Array.isArray(rows) && rows.length <= 128, '无效的意图记录');
  const out = [];
  for (const row of rows) {
    const item = entry(row, true);
    check(
      !out.some((r) => same(r, item) && (r.source === 'ai') === (item.source === 'ai')),
      '重复的意图记录',
    );
    out.push(item);
  }
  return out;
}
function project(rows) {
  const result = {};
  for (const r of rows)
    if (r.scope === 'board' && fields.includes(r.field) && active(r)) result[r.field] = r.value;
  return clean(result);
}
function snapshot(d, version = d.history.length + 1) {
  check(
    Number.isSafeInteger(version) && version >= 1 && version <= d.history.length + d.future.length + 1,
    '工程里没有这个版本',
  );
  let saved = d;
  for (let n = version - 2; n >= 0; n--) {
    if (d.notes?.[n]?.guidance != null || d.notes?.[n]?.intent != null) {
      saved = d.notes[n];
      break;
    }
  }
  if (saved.intent != null) return { guidance: project(saved.intent), intent: saved.intent };
  return { guidance: clean(saved.guidance) };
}
const at = (d, version) => snapshot(d, version).guidance;
const current = (d) => at(d, d.history.length + 1);
const details = (s) => s.intent ?? legacy(s.guidance);

// Apply a delta, never replace the other slots. A suggestion occupies its own
// slot, so it cannot silently override even a user-delegated or cancelled one.
function merge(d, options, previous = snapshot(d), latest = d.history.length + 1) {
  const flat = fields.filter((k) => options[k] !== undefined);
  if (options.intent === undefined && !flat.length) return previous;
  const updates = options.intent ?? [];
  check(
    Array.isArray(updates) && (updates.length > 0 || options.intent === undefined) && updates.length <= 128,
    '需要意图变更数组',
  );
  const guidance = { ...previous.guidance };
  let rows = details(previous).slice();
  for (const field of flat) {
    const value = options[field];
    check(
      typeof value === 'string' && value.length <= limits[field],
      field + ' 需要不超过 ' + limits[field] + ' 个字符的文字',
    );
    check(
      !updates.some((row) => row?.field === field && row.scope === 'board'),
      '同一画板字段不能同时用旧参数和意图变更',
    );
    guidance[field] = value;
    rows = rows.filter((r) => r.field !== field || r.scope !== 'board');
    rows.push(...legacy({ [field]: value }));
  }
  if (!previous.intent && !updates.length) return { guidance: clean(guidance) };
  const seen = [];
  // Process proposals last so row order cannot make one overwrite a user value.
  for (const delta of [...updates].sort(
    (a, b) => Number(a?.source === 'ai') - Number(b?.source === 'ai'),
  )) {
    const key = address(delta);
    const isAI = delta.source === 'ai';
    check(!seen.some((r) => same(key, r) && isAI === (r.source === 'ai')), '同一轮存在重复的意图字段');
    seen.push({ ...key, source: delta.source });
    if (key.scope === 'layer')
      check(
        d.layers.some((l) => l.id === key.target),
        '需要有效的目标图层',
      );
    const old = rows.find((r) => same(key, r) && isAI === (r.source === 'ai'));
    let item;
    if (delta.from !== undefined) {
      check(
        delta.source === 'user' &&
          delta.value === undefined &&
          delta.status === undefined &&
          Number.isSafeInteger(delta.from) &&
          delta.from >= 1 &&
          delta.from <= latest,
        '恢复需由用户指定历史版本，不可同时赋值',
      );
      const prior = details(snapshot(d, delta.from)).find((r) => same(r, key) && r.source !== 'ai');
      check(prior, '该版本没有对应的非提议意图');
      item = entry({ ...prior, change: 'restore', from: delta.from }, true);
    } else {
      const change = delta.status === 'cancelled' ? 'cancel' : old ? 'replace' : 'set';
      item = entry({ ...delta, change });
    }
    rows = rows.filter((r) => !same(key, r) || (isAI && r.source !== 'ai'));
    rows.push(item);
  }
  check(rows.length <= 128, '意图记录过多');
  return { guidance: project(rows), intent: rows };
}
function update(d, options) {
  if (options.intent === undefined && !fields.some((k) => options[k] !== undefined)) return;
  // saveWork runs after advancing. The newly created snapshot is not a source version.
  const next = merge(d, options, snapshot(d), d.history.length);
  const position = d.history.length - 1;
  if (position < 0) Object.assign(d, next);
  else {
    d.notes ??= [];
    d.notes[position] = { ...d.notes[position], ...next };
  }
}
// Only a whole-layer restore brings back that layer's own choices. Restoring
// pixels inside a mask says nothing about the rest of the layer.
function inherit(d, ids, restore) {
  const now = snapshot(d);
  if (!restore) return now;
  const past = snapshot(d, restore);
  if (!now.intent && !past.intent) return now;
  const selected = (r) => r.scope === 'layer' && ids.includes(r.target);
  const intent = [...details(now).filter((r) => !selected(r)), ...details(past).filter(selected)];
  return { guidance: project(intent), intent };
}
function review(d, state = snapshot(d)) {
  const verified = [],
    failed = [],
    visual = [];
  for (const rule of details(state).filter(active)) {
    let actual;
    if (rule.status === 'required') {
      if (rule.scope === 'board' && rule.field === 'size') actual = d.width + 'x' + d.height;
      if (rule.scope === 'layer' && ['text', 'visible'].includes(rule.field)) {
        const layer = d.layers.find((l) => l.id === rule.target);
        if (!layer) actual = null;
        else if (rule.field === 'visible') actual = String(layer.visible !== false);
        else if (layer.type === 'text') actual = layer.text;
      }
    }
    if (actual === undefined) visual.push(rule);
    else (actual === rule.value ? verified : failed).push({ ...rule, actual });
  }
  return {
    status: failed.length
      ? 'blocked'
      : visual.length
        ? 'visual-review'
        : verified.length
          ? 'checked'
          : 'no-checks',
    verified,
    failed,
    visual,
  };
}
function describe(d, board, contentDigest) {
  const state = snapshot(d);
  const version = d.history.length + 1;
  const revision = d.revision ?? d.history.length;
  const identity = [board, version, revision, contentDigest, state.guidance];
  // Keep v0.5 reference IDs byte-compatible for unstructured projects.
  if (state.intent) {
    // Distinct branches may converge to the same image and current requirements.
    // Exclude future versions, note prose and generated output paths.
    const past = createHash('sha256');
    for (let i = 0; i < d.history.length; i++) {
      const record = i === 0 ? d : d.notes?.[i - 1];
      past.update(JSON.stringify([d.history[i], record?.intent ?? clean(record?.guidance)]));
    }
    identity.push(state.intent, past.digest('hex'));
  }
  const referenceId = createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  return {
    board,
    version,
    revision,
    ...state,
    referenceId,
    ...(state.intent ? { review: review(d, state) } : {}),
  };
}
module.exports = {
  fields,
  clean,
  readIntent,
  snapshot,
  at,
  current,
  details,
  active,
  merge,
  update,
  inherit,
  review,
  describe,
};
