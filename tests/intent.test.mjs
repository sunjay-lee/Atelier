import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fixture } from './support.mjs';
const dir = mkdtempSync(fixture('logs/intent-'));
const home = resolve(process.env.ATELIER_SKILL || 'plugins/atelier/skills/atelier');
const cli = join(home, 'scripts/atelier.cjs');
const require = createRequire(import.meta.url);
const R = require(join(home, 'scripts/render.cjs'));
const O = require(join(home, 'scripts/operations.cjs'));
await R.init();
const file = join(dir, 'a.png');
writeFileSync(
  file,
  R.toPNG(R.render(O.scene({ width: 160, height: 96, paper: '#537fa2', layers: [] }).docs[0])),
);
const call = (...args) => {
  try {
    return JSON.parse(
      execFileSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' }),
    );
  } catch (e) {
    throw Error(e.stderr?.toString() || e.message);
  }
};
const entry = (field, value, status = 'required', rest = {}) => ({
  field,
  value,
  status,
  source: 'user',
  scope: 'board',
  ...rest,
});
const ai = (field, value) => entry(field, value, 'proposed', { source: 'ai' });
const scoped = (field, target, value, status = 'required') =>
  entry(field, value, status, { scope: 'layer', target });
const changes = (...rows) => ['--intent', JSON.stringify(rows)];
const get = (r, field, target, source) =>
  r.intent.find((x) => x.field === field && x.target === target && (!source || x.source === source));
const art = JSON.stringify({
  width: 210,
  height: 130,
  layers: [
    { type: 'text', id: 'title', name: '标题', text: '海岸', x: 76, y: 50, size: 26, family: 'sans' },
    { type: 'rect', id: 'mark', name: '矩形', x: 150, y: 90, w: 25, h: 21, fill: '#ffaf32' },
  ],
});
test('读取 0.5 及旧工程时保留六项旧值和旧版本标识，既有记录不升级成硬约束', () => {
  const a = call(
    'preserve',
    file,
    '--style',
    '水墨',
    '--mood',
    '中性',
    '--color',
    '冷灰',
    '--keep',
    '树',
    '--light',
    '柔光',
    '--composition',
    '近景',
  );
  const baseline = JSON.parse(readFileSync(a.project));
  const M = require(join(home, 'scripts/mark.cjs'));
  const oldId = require('node:crypto')
    .createHash('sha256')
    .update(JSON.stringify([1, 1, 0, M.digest(baseline.docs[0]), a.guidance]))
    .digest('hex');
  assert.equal(a.referenceId, oldId);
  const r = call('brief', a.project, '--details');
  assert.deepEqual(r.guidance, a.guidance);
  assert.equal(r.intent.length, 6);
  assert.ok(r.intent.every((x) => x.source === 'legacy' && x.status === 'recorded' && x.scope === 'board'));
  const b = call(
    'edit',
    a.project,
    '--base',
    oldId,
    '--effect',
    'light:4',
    ...changes(entry('mood', '放松', 'confirmed')),
  );
  assert.equal(b.guidance.mood, '放松');
  assert.equal(get(b, 'style').source, 'legacy');
  assert.equal(get(b, 'mood').source, 'user');
  assert.deepEqual(call('brief', fixture('input/legacy.html'), '--details').intent, []);
});

test('硬要求、偏好、委托、AI 提议各自独立。只有用户能确认、替换或取消。', () => {
  const a = call(
    'preserve',
    file,
    ...changes(
      entry('keep', '不能出现字幕'),
      entry('color', '浅灰', 'confirmed'),
      entry('style', '由创作者决定', 'open'),
      ai('style', '超现实主义'),
      entry('keep', '仅一朵花', 'required', { scope: 'object', target: '花瓶' }),
    ),
  );
  assert.deepEqual(a.guidance, { keep: '不能出现字幕', color: '浅灰' });
  assert.equal(get(a, 'style', undefined, 'user').status, 'open');
  assert.equal(get(a, 'style', undefined, 'ai').status, 'proposed');
  assert.equal(get(a, 'keep', '花瓶').scope, 'object');
  const b = call(
    'record',
    a.project,
    '--base',
    a.referenceId,
    ...changes(ai('color', '艳红'), entry('light', '逆光', 'confirmed')),
  );
  assert.equal(b.audit.changed, 0);
  assert.ok(readFileSync(b.proof).equals(readFileSync(a.proof)));
  assert.equal(b.guidance.color, '浅灰');
  const preview = call('direct', b.project, '--say', '只把左边的花补完整。', '--box', '0,0,70,60');
  assert.doesNotMatch(preview.handoff.prompt, /超现实主义|艳红/);
  assert.match(preview.handoff.prompt, /浅灰/);
  assert.deepEqual(preview.styles.queries, []);
  const c = call('record', b.project, ...changes(entry('color', '', 'cancelled'), entry('light', '侧光')));
  assert.equal(c.guidance.color, undefined);
  assert.equal(get(c, 'color').status, 'cancelled');
  assert.equal(get(c, 'light').change, 'replace');
  assert.equal(c.guidance.light, '侧光');
  assert.equal(get(c, 'keep', '花瓶').value, '仅一朵花');
  assert.ok(!c.intent.some((x) => x.value === '艳红'));
  assert.throws(
    () => call('record', a.project, ...changes(entry('style', '红', 'required', { source: 'ai' }))),
    /提议|AI/,
  );
  assert.throws(
    () => call('record', a.project, ...changes(entry('keep', '新内容', 'confirmed', { source: 'ai' }))),
    /提议|AI/,
  );
  assert.throws(
    () => call('record', a.project, ...changes(entry('color', '', 'cancelled', { source: 'ai' }))),
    /提议|AI/,
  );
});

test('三轮修改逐项继承，独立取回旧设置，撤销重做和分支均以当前快照为准', () => {
  const a = call(
    'preserve',
    file,
    ...changes(
      entry('light', '晨光', 'confirmed'),
      entry('mood', '安宁', 'confirmed'),
      entry('style', '立体主义'),
    ),
  );
  const b = call('edit', a.project, '--effect', 'light:5', ...changes(entry('light', '斜照', 'confirmed')));
  const c = call(
    'edit',
    b.project,
    '--effect',
    'saturation:9',
    ...changes(entry('color', '蓝灰', 'confirmed'), entry('mood', '', 'cancelled')),
  );
  const d = call(
    'edit',
    c.project,
    '--effect',
    'light:-5',
    ...changes({ field: 'light', source: 'user', scope: 'board', from: 1 }),
  );
  assert.deepEqual(d.guidance, { style: '立体主义', light: '晨光', color: '蓝灰' });
  assert.equal(get(d, 'light').change, 'restore');
  assert.equal(get(d, 'light').from, 1);
  assert.equal(get(d, 'mood').status, 'cancelled');
  for (const [i, item] of [a, b, c, d].entries()) {
    const old = call('brief', d.project, '--to', String(i + 1), '--details');
    assert.deepEqual(old.intent, item.intent);
  }
  const back = call('undo', d.project);
  assert.deepEqual(back.intent, c.intent);
  const redo = call('redo', back.project);
  assert.deepEqual(redo.intent, d.intent);
  const fork = call('edit', back.project, '--effect', 'light:-5', ...changes(entry('light', '阴天')));
  assert.equal(fork.guidance.light, '阴天');
  assert.deepEqual(call('brief', d.project, '--details').intent, d.intent);
  assert.throws(() => call('redo', fork.project), /重做/);
  assert.throws(
    () =>
      call('record', a.project, ...changes({ field: 'light', scope: 'board', source: 'user', from: 99 })),
    /版本/,
  );
  assert.ok(readFileSync(call('recover', d.project).delivery.file).equals(readFileSync(file)));
});

test('同像素同版号同旧字段，仅来源状态或对象不同也使旧 referenceId 与选区失效', () => {
  const a = call('preserve', file);
  const left = call('record', a.project, ...changes(entry('keep', '花', 'required')));
  const right = call('record', a.project, ...changes(entry('keep', '花', 'confirmed')));
  assert.deepEqual(left.guidance, right.guidance);
  assert.equal(left.revision, right.revision);
  assert.notEqual(left.referenceId, right.referenceId);
  const box = call('select', left.project, '--box', '20,20,25,25');
  assert.equal(box.referenceId, left.referenceId);
  assert.throws(
    () => call('edit', right.project, '--selection', box.selection, '--effect', 'gray:0'),
    /版本|选区/,
  );
  assert.throws(
    () => call('record', right.project, '--base', left.referenceId, ...changes(entry('color', '白'))),
    /参考图/,
  );
  assert.throws(
    () => call('edit', right.project, '--base', left.referenceId, '--effect', 'light:10'),
    /参考图/,
  );
  assert.throws(
    () => call('edit', right.project, '--base', a.referenceId, '--image', file, '--space', 'board'),
    /参考图/,
  );
});

test('完整图层恢复跟随该层的约束，保留另一层与画板较新偏好。蒙版恢复不覆盖整层意图', () => {
  const a = call(
    'create',
    art,
    ...changes(
      scoped('text', 'title', '海岸'),
      scoped('keep', 'mark', '圆润', 'confirmed'),
      entry('style', '极简主义'),
    ),
  );
  const b = call(
    'edit',
    a.project,
    '--id',
    'title',
    '--say',
    '标题改成「北海」',
    ...changes(scoped('text', 'title', '北海'), entry('style', '构成主义')),
  );
  const c = call(
    'edit',
    b.project,
    '--id',
    'mark',
    '--say',
    '向左移动 10 像素',
    ...changes(scoped('keep', 'mark', '靠左', 'confirmed')),
  );
  const d = call('restore', c.project, '--id', 'title', '--to', '1');
  assert.equal(get(d, 'text', 'title').value, '海岸');
  assert.equal(get(d, 'keep', 'mark').value, '靠左');
  assert.equal(d.guidance.style, '构成主义');
  assert.equal(d.review.verified.length, 1);
  const x = call('preserve', file, ...changes(scoped('keep', 'photo', '一只杯子', 'confirmed')));
  const y = call(
    'edit',
    x.project,
    '--effect',
    'light:8',
    '--box',
    '20,20,35,35',
    ...changes(scoped('keep', 'photo', '杯子和花', 'confirmed')),
  );
  const z = call(
    'restore',
    y.project,
    '--id',
    'photo',
    '--box',
    '20,20,35,35',
    '--scope',
    'mask',
    '--to',
    '1',
  );
  assert.equal(get(z, 'keep', 'photo').value, '杯子和花');
  assert.equal(z.audit.outside, 0);
});

test('硬尺寸与实际文字层可核验。语义要求只列为待查看，硬要求失败不写新成图且能保住原件', () => {
  const a = call(
    'create',
    art,
    ...changes(
      entry('size', '210x130'),
      scoped('text', 'title', '海岸'),
      entry('keep', '无人'),
      entry('mood', '轻盈', 'confirmed'),
    ),
  );
  assert.deepEqual(a.review.verified.map((x) => x.field).sort(), ['size', 'text']);
  assert.ok(a.review.visual.some((x) => x.value === '无人'));
  assert.equal(a.review.failed.length, 0);
  assert.throws(
    () => call('edit', a.project, '--id', 'title', '--say', '标题改成「大海」', '--out', 'blocked'),
    /硬约束|文字/,
  );
  assert.equal(existsSync(join(dir, 'blocked')), false);
  const b = call(
    'edit',
    a.project,
    '--id',
    'title',
    '--say',
    '标题改成「大海」',
    ...changes(scoped('text', 'title', '大海')),
  );
  assert.equal(get(b, 'text', 'title').value, '大海');
  const raw = call('preserve', file, ...changes(entry('size', '512x512')));
  assert.equal(raw.review.failed[0].actual, '160x96');
  assert.equal(raw.review.status, 'blocked');
  assert.ok(readFileSync(raw.original).equals(readFileSync(file)));
  assert.ok(readFileSync(call('recover', raw.project).delivery.file).equals(readFileSync(file)));
});

test('多画板意图互不串用。输入校验拒绝无来源、失效目标、重复字段和不受支持的状态', () => {
  const a = call(
    'create',
    JSON.stringify({ width: 80, height: 80, boards: [{ layers: [] }, { layers: [] }] }),
    ...changes(entry('style', '水墨')),
  );
  const b = call('record', a.project, '--board', '2', ...changes(entry('color', '铅灰')));
  assert.deepEqual(call('brief', b.project, '--board', '1', '--details').intent, a.intent);
  assert.deepEqual(b.guidance, { color: '铅灰' });
  for (const rows of [
    [{ field: 'style', value: '蓝色', scope: 'board', status: 'required' }],
    [entry('foo', '颜色')],
    [entry('mood', '悲伤', 'unverified')],
    [entry('light', 'A'), entry('light', 'B')],
    [scoped('text', 'missing', 'X')],
    [entry('keep', 'X', 'confirmed', { scope: 'object' })],
    [entry('style', 'x'.repeat(500))],
  ]) {
    assert.throws(() => call('record', b.project, ...changes(...rows)));
  }
});

test('不得从尚未写入的版本或已丢弃的未来取回字段，带新意图导入从当前版本分支', () => {
  const a = call('preserve', file, ...changes(entry('light', '阴天')));
  const b = call('record', a.project, ...changes(entry('light', '夜色')));
  const back = call('undo', b.project);
  const restore = { field: 'light', scope: 'board', source: 'user', from: 2 };
  for (const d of [a, back]) {
    assert.throws(() => call('record', d.project, ...changes(restore)), /版本/);
    assert.throws(() => call('edit', d.project, '--effect', 'light:4', ...changes(restore)), /版本/);
  }
  const fork = call('import', back.project, ...changes(entry('light', '正午')));
  assert.equal(fork.version, 2);
  assert.equal(fork.guidance.light, '正午');
  assert.equal(fork.audit.changed, 0);
  assert.equal(call('undo', fork.project).guidance.light, '阴天');
  assert.throws(() => call('redo', fork.project), /重做/);
  assert.equal(call('redo', back.project).guidance.light, '夜色');
});
test('历史分歧后恢复同一值的分支仍不能混用旧回图，结构化重绘需核对当轮基准', () => {
  const origin = call('preserve', file, ...changes(entry('style', '水墨')));
  const branch = (light) => {
    const between = call('record', origin.project, ...changes(entry('light', light)));
    return call('record', between.project, ...changes(entry('light', '漫射光')));
  };
  const a = branch('晴天'),
    b = branch('夜晚');
  assert.deepEqual(a.intent, b.intent);
  assert.equal(a.revision, b.revision);
  assert.notEqual(a.referenceId, b.referenceId);
  assert.equal(call('inspect', a.project).docs[0].referenceId, a.referenceId);
  const raw = join(dir, 'contrast.png');
  writeFileSync(
    raw,
    R.toPNG(R.render(O.scene({ width: 160, height: 96, paper: '#82afca', layers: [] }).docs[0])),
  );
  assert.throws(() => call('edit', b.project, '--image', raw, '--space', 'board'), /参考图|base/);
  assert.throws(
    () => call('edit', b.project, '--image', raw, '--base', a.referenceId, '--space', 'board'),
    /参考图/,
  );
  const x = call('edit', b.project, '--image', raw, '--base', b.referenceId, '--space', 'board');
  assert.equal(x.audit.changed, 160 * 96);
  assert.ok(readFileSync(x.redraw).equals(readFileSync(raw)));
});
test('可撤销回有硬约束冲突的原始记录以便重新核对和纠正，旧冲突仍明示', () => {
  const a = call('preserve', file, ...changes(entry('size', '512x512')));
  const b = call('record', a.project, ...changes(entry('size', '160x96')));
  assert.equal(b.review.verified.length, 1);
  const c = call('undo', b.project);
  assert.equal(c.review.status, 'blocked');
  assert.equal(call('redo', c.project).review.status, 'checked');
  assert.ok(readFileSync(c.original).equals(readFileSync(file)));
});
test('对选中图层提供的上下文不继承旧灵感标记、提议或其它图层内容', () => {
  const a = call(
    'create',
    art,
    ...changes(
      entry('light', '平光'),
      scoped('keep', 'mark', '仅图形可见'),
      scoped('text', 'title', '海岸'),
      ai('style', '蒸汽朋克'),
    ),
  );
  const d = JSON.parse(readFileSync(a.project)).docs[0];
  const ctx = globalThis.Director.context(
    d,
    { scope: 'selection', allowed: ['title'], revision: 0 },
    '左移',
    { picked: [0], style: '未知建议' },
    [{ zh: '新古典主义' }],
  );
  assert.doesNotMatch(JSON.stringify(ctx), /新古典主义|仅图形可见|未知建议|蒸汽朋克/);
  assert.deepEqual(
    ctx.intent.map((x) => x.field),
    ['light', 'text'],
  );
});

test('真实图层的可见性严格核对，单纯提议与委托不产生合格证明', () => {
  const a = call('create', art, ...changes(scoped('visible', 'mark', 'true')));
  assert.equal(a.review.verified[0].actual, 'true');
  const plan = JSON.stringify({ revision: 0, ops: [{ id: 'mark', set: { visible: false } }] });
  assert.throws(() => call('edit', a.project, '--plan', plan), /硬约束/);
  const b = call('edit', a.project, '--plan', plan, ...changes(scoped('visible', 'mark', 'false')));
  assert.equal(b.review.verified[0].actual, 'false');
  const c = call(
    'record',
    b.project,
    ...changes(
      scoped('visible', 'mark', '', 'cancelled'),
      ai('style', '北方文艺复兴'),
      entry('light', '', 'open'),
    ),
  );
  assert.equal(c.review.verified.length, 0);
  assert.equal(c.review.status, 'no-checks');
  assert.equal(c.audit.changed, 0);
  assert.deepEqual(call('undo', c.project).intent, b.intent);
});
