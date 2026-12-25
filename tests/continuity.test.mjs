import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs';
import { fixture } from './support.mjs';
const dir = mkdtempSync(fixture('logs/versions-'));
const home = resolve(process.env.ATELIER_SKILL || 'plugins/atelier/skills/atelier');
const cli = join(home, 'scripts/atelier.cjs');
const require = createRequire(import.meta.url);
const R = require(join(home, 'scripts/render.cjs'));
const O = require(join(home, 'scripts/operations.cjs'));
const M = require(join(home, 'scripts/mark.cjs'));
await R.init();
const bytes = (f) => readFileSync(f);
const call = (...args) => {
  try {
    return JSON.parse(
      execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8', cwd: dir, stdio: 'pipe' }),
    );
  } catch (e) {
    throw Error(e.stderr?.toString() || e.message);
  }
};
function sample(name, fill, withSpot = false, w = 192, h = 128) {
  const work = O.scene({
    title: 'Test',
    width: w,
    height: h,
    paper: fill,
    layers: withSpot ? [{ id: 'point', type: 'circle', x: 52, y: 85, r: 14, fill: '#ee7e37' }] : [],
  });
  const file = join(dir, name + '.png');
  writeFileSync(file, R.toPNG(R.render(work.docs[0])));
  return file;
}
test('查询区分流派、媒介和库外方向，融合检索不产生伪条目', () => {
  const all = call('styles');
  assert.equal(all.count, 29);
  assert.deepEqual(all.counts, { movements: 15, practices: 14 });
  const query = call('styles', '构成主义 × 水墨 × 自定方向42');
  assert.deepEqual(query.counts, { movements: 1, practices: 1 });
  assert.deepEqual(query.unmatched, ['自定方向42']);
  assert.deepEqual(
    query.matches.map((t) => t.group),
    ['movements', 'practices'],
  );
  assert.equal(call('styles', 'De Stijl,De Stijl').count, 1);
});
test('局部移除后以当前完整画面换风格，保留内容跟随版本，成图与原件分别可取', () => {
  const original = sample('start', '#185579', true);
  const clean = sample('filled', '#185579');
  const restyled = sample('new', '#674e9c');
  const one = call('preserve', original, '--keep', '横幅', '--style', '水粉');
  const remove = call(
    'edit',
    one.project,
    '--id',
    'photo',
    '--image',
    clean,
    '--box',
    '33,66,38,38',
    '--scope',
    'mask',
    '--space',
    'board',
    '--keep',
    '横幅，无圆点',
  );
  assert.equal(remove.audit.outside, 0);
  assert.ok(remove.audit.changed > 500);
  assert.ok(bytes(remove.proof).equals(bytes(clean)));
  const ref = call('reference', remove.project);
  assert.deepEqual(ref.guidance, { keep: '横幅，无圆点', style: '水粉' });
  assert.equal(ref.version, 2);
  assert.ok(bytes(ref.reference.file).equals(bytes(clean)));
  assert.equal(ref.referenceId, remove.referenceId);
  assert.notEqual(ref.referenceId, one.referenceId);
  assert.equal(call('inspect', remove.project, '--compact').docs[0].referenceId, ref.referenceId);
  const three = call(
    'edit',
    remove.project,
    '--id',
    'photo',
    '--space',
    'board',
    '--image',
    restyled,
    '--base',
    ref.referenceId,
    '--style',
    '木刻 × 自定方向42',
  );
  assert.equal(three.version, 3);
  assert.equal(three.guidance.keep, ref.guidance.keep);
  assert.equal(three.guidance.style, '木刻 × 自定方向42');
  assert.equal(three.audit.scope, 'object');
  assert.ok(bytes(three.delivery.file).equals(bytes(restyled)));
  assert.ok(bytes(three.redraw).equals(bytes(restyled)));
  assert.ok(bytes(call('recover', three.project).delivery.file).equals(bytes(original)));
  assert.ok(
    bytes(call('recover', three.project, '--format', 'png', '--to', '2').delivery.file).equals(
      bytes(clean),
    ),
  );
  const back = call('undo', three.project);
  assert.deepEqual(back.guidance, ref.guidance);
  const forward = call('redo', back.project);
  assert.deepEqual(forward.guidance, three.guidance);
  const branch = call('edit', back.project, '--effect', 'light:5', '--keep', '');
  assert.deepEqual(branch.guidance, { style: '水粉' });
  assert.throws(() => call('redo', branch.project), /重做/);
  assert.deepEqual(call('reference', three.project).guidance, three.guidance);
});
test('旧版、同版另一分支、不同画板、缩略图不能混入本轮全图重绘', () => {
  const a = sample('base', '#384455'),
    fresh = sample('result', '#f9f1fe');
  const first = call('preserve', a);
  const left = call('edit', first.project, '--effect', 'light:7');
  const right = call('edit', first.project, '--effect', 'light:10');
  const other = call('preserve', a, '--keep', '换了保留内容');
  assert.equal(left.revision, right.revision);
  for (const [project, stale] of [
    [first.project, left],
    [left.project, right],
    [other.project, first],
  ]) {
    assert.throws(
      () =>
        call(
          'edit',
          project,
          '--id',
          'photo',
          '--image',
          fresh,
          '--base',
          stale.referenceId,
          '--out',
          'stale',
        ),
      /参考图/,
    );
    assert.equal(existsSync(join(dir, 'stale')), false);
  }
  const legacy = fixture('input/legacy.html');
  const id = call('inspect', legacy).docs[0].referenceId;
  assert.throws(
    () => call('edit', legacy, '--say', '最右图的标题改为「样」', '--board', '3', '--base', id),
    /参考图/,
  );
  const small = sample('small', '#066aff', false, 96, 64);
  assert.throws(
    () =>
      call(
        'edit',
        first.project,
        '--id',
        'photo',
        '--image',
        small,
        '--space',
        'board',
        '--base',
        first.referenceId,
      ),
    /尺寸/,
  );
  assert.throws(() => call('reference', first.project, '--box', '1,1,10,10'), /无标注/);
});
test('明确的原色限定对象，选区与描述冲突停止，替换色不拿来定位', () => {
  const test = O.scene({
    width: 220,
    height: 100,
    paper: '#ffffff',
    layers: [
      { id: 'one', type: 'rect', x: 40, y: 50, w: 40, h: 40, fill: '#e53031' },
      { id: 'two', type: 'rect', x: 100, y: 50, w: 40, h: 40, fill: '#0273ae' },
      { id: 'three', type: 'rect', x: 170, y: 50, w: 40, h: 40, fill: '#ffd812' },
    ],
  });
  const edit = O.edit(test, { say: '把红方块改成钴蓝色' });
  assert.deepEqual(edit.audit.ids, ['one']);
  const again = O.edit(edit.work, { say: '把钴蓝色方块向上移动 4 像素' });
  assert.deepEqual(again.audit.ids, ['one']);
  assert.equal(again.work.docs[0].layers[1].y, 46);
  const wrong = M.region(test, 1, { box: [75, 25, 50, 50] });
  assert.throws(() => O.edit(test, { selection: wrong, say: '把红方块改成黄色' }), /不一致/);
  assert.throws(() => O.edit(test, { selection: wrong, say: '把黑方块改成黄色' }), /不一致/);
  assert.throws(() => O.edit(test, { selection: wrong, say: '变成一只蓝色的鸟' }));
});
