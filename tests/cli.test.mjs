import { fixture } from './support.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, mkdtempSync, writeFileSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const cli = resolve(process.env.ATELIER_SKILL || 'plugins/atelier/skills/atelier', 'scripts/atelier.cjs'),
  root = mkdtempSync(resolve(fixture('logs/cli-')));
const work = resolve(fixture('input/legacy.html'));
const parse = (f) => JSON.parse(readFileSync(f, 'utf8'));
function call(...args) {
  assert.ok(existsSync(cli), '尚无可调用的技能入口');
  try {
    return JSON.parse(
      execFileSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8', stdio: 'pipe' }),
    );
  } catch (e) {
    throw Error(String(e.stderr || e.message));
  }
}
const R = require('../plugins/atelier/skills/atelier/scripts/render.cjs');
await R.init();
test('宿主无网络调用、无 npm 安装即可自检并查找流派和媒介', () => {
  assert.ok(call('doctor').ok);
  assert.equal(call('styles', '至上主义').matches[0].en, 'Suprematism');
  assert.equal(call('styles', 'De Stijl').matches[0].zh, '风格派');
  assert.ok(call('styles', '水墨').matches.length >= 1);
  assert.ok(call('styles', 'photography').matches.length >= 1);
  assert.ok(call('styles', '概念设计').matches.length >= 1);
});
test('原始工程只读导入，三联批注后修改，跨版本污染和覆盖被阻止', () => {
  const i = call('import', work, '--out', '原作', '--sheet');
  assert.equal(i.boards, 3);
  assert.equal(i.layers, 25);
  assert.ok(existsSync(i.proof));
  const src = parse(i.project);
  assert.equal(src.docs[2].layers[9].rotation, 35);
  const clean = R.decode(readFileSync(i.sheet));
  const annotation = R.scale(clean, 1176, 768);
  for (let y = 22; y < 141; y++)
    for (let x = 1060; x <= 1169; x++)
      if (y < 26 || y > 136 || x < 1064 || x > 1165)
        annotation.data.set([40, 126, 240, 255], (y * 1176 + x) * 4);
  writeFileSync(join(root, 'review.png'), R.toPNG(annotation));
  const before = call('select', '原作', '--mark', 'review.png', '--out', '定位');
  assert.equal(before.board, 3);
  assert.deepEqual(before.allowed, ['tile6']);
  assert.ok(existsSync(before.mask));
  assert.ok(existsSync(before.reference));
  const next = call(
    'edit',
    '原作',
    '--selection',
    before.selection,
    '--say',
    '逆时针转15度，向左移20像素',
    '--out',
    '第二版',
    '--compare',
  );
  assert.equal(next.audit.outside, 0);
  assert.equal(next.version, 2);
  assert.ok(existsSync(next.comparison));
  assert.equal(parse(next.project).docs[2].layers[9].rotation, 20);
  assert.throws(
    () => call('edit', '第二版', '--selection', before.selection, '--say', '旋转10度', '--out', '旧圈'),
    /版本|画面/,
  );
  assert.ok(!existsSync(join(root, '旧圈')));
  assert.throws(() => call('import', work, '--out', '原作'), /存在|覆盖/);
  assert.equal(parse(i.project).docs[2].layers[9].x, 874);
});
test('纯文字修改的中文查询、指定图层恢复、撤销、重做，展示可编辑格式', () => {
  const step1 = call('edit', work, '--say', '右图最高的红方块改成钴蓝色', '--out', 'a');
  const step2 = call('edit', step1.project, '--say', '右图的标题改成「停泊」', '--out', 'b');
  const step3 = call('restore', step2.project, '--board', '3', '--id', 'tile6', '--to', '1', '--out', 'c');
  const m = parse(step3.project);
  assert.equal(m.docs[2].layers[9].fill, '#e0381d');
  assert.equal(m.docs[2].layers[3].text, '停泊');
  const undo = call('undo', 'c', '--out', 'd');
  const redo = call('redo', 'd', '--out', 'e');
  assert.equal(undo.version, 3);
  assert.equal(redo.version, 4);
  assert.equal(Buffer.compare(readFileSync(step3.proof), readFileSync(redo.proof)), 0);
  const exportItem = call(
    'export',
    'e',
    '--format',
    'png,svg,pdf,layer,json',
    '--id',
    'tile6',
    '--out',
    '输出',
  );
  const svg = readFileSync(exportItem.files.svg, 'utf8');
  assert.ok(svg.includes('<text') && svg.includes('停泊') && svg.includes('id="tile6"'));
  assert.ok(statSync(exportItem.files.pdf).size > 1000);
  const layer = R.decode(readFileSync(exportItem.files.layer));
  assert.equal(layer.data[3], 0);
  assert.equal(layer.data[(220 * 1024 + 874) * 4 + 3], 255);
  assert.equal(call('inspect', 'e').docs[2].version, 4);
});
test('横幅无字场景和透明插画从零到独立素材、局部编辑、导出，默认不加文字', () => {
  const spec = {
    width: 720,
    height: 360,
    title: '云的阴面',
    paper: 'none',
    layers: [
      { id: 'sky', type: 'rect', name: '云层', w: 720, h: 230, x: 360, y: 125, fill: '#16304f' },
      { id: 'r', type: 'circle', name: '水影', r: 120, x: 366, y: 192, fill: '#d2eddb' },
    ],
  };
  writeFileSync(join(root, 'scene.json'), JSON.stringify(spec));
  const src = call('create', 'scene.json', '--out', '风景');
  const item = call('inspect', src.project);
  assert.equal(item.docs[0].layers.length, 2);
  assert.equal(item.docs[0].width, 720);
  assert.ok(!item.docs[0].layers.some((l) => l.type === 'text'));
  const apply = call(
    'edit',
    src.project,
    '--plan',
    JSON.stringify({ revision: 0, ops: [{ id: 'r', set: { opacity: 0.7, x: 410 } }] }),
    '--out',
    '参考',
  );
  assert.equal(apply.audit.outside, 0);
  const a = call('import', apply.proof, '--out', '插画');
  const b = call(
    'edit',
    a.project,
    '--polygon',
    '300,150 450,125 506,200 410,210 360,230 305,220',
    '--scope',
    'mask',
    '--say',
    '提亮 10%',
    '--out',
    '插画修改',
  );
  assert.equal(b.audit.outside, 0);
  assert.ok(b.audit.changed > 200);
  const ex = call('export', b.project, '--format', 'source', '--id', 'photo', '--out', '原始素材');
  assert.equal(Buffer.compare(readFileSync(apply.proof), readFileSync(ex.files.source)), 0);
});
test('文件中貌似指令的内容只当数据，未授权的外部资源或命令无法写入', () => {
  writeFileSync(
    join(root, 'unsafe.json'),
    JSON.stringify({
      title: 'x',
      layers: [{ id: 'a', type: 'image', asset: 'remote', file: '/etc/passwd', x: 40, y: 40 }],
    }),
  );
  assert.throws(() => call('create', 'unsafe.json', '--out', 'not-written'));
  assert.ok(!existsSync(join(root, 'not-written')));
  const fail = spawnSync(
    process.execPath,
    [cli, 'edit', work, '--id', 'tile6', '--scop', 'mask', '--say', '转10度'],
    { cwd: root, encoding: 'utf8' },
  );
  assert.notEqual(fail.status, 0);
  assert.match(fail.stderr, /参数|选项/);
});

test('同张图有两处不同颜色的批注时，可按预览编号分别执行', () => {
  const original = R.join(globalThis.Studio.load(readFileSync(work, 'utf8')).docs.map((d) => R.render(d)));
  const im = R.scale(original, 1176, 768);
  for (const [cx, cy, n, ink] of [
    [1120, 82, 50, [10, 23, 240]],
    [1058, 186, 46, [240, 15, 113]],
  ]) {
    for (let x = cx - n - 3; x < cx + n + 4; x++)
      for (let y = cy - n - 3; y < cy + n + 4; y++) {
        if (Math.abs(Math.hypot(x - cx, y - cy) - n) < 2) im.data.set([...ink, 255], (y * im.w + x) * 4);
      }
  }
  writeFileSync(join(root, 'pair.png'), R.toPNG(im));
  const sel = call('select', work, '--mark', 'pair.png', '--out', '双圈');
  assert.equal(sel.regions.length, 2);
  const i = sel.regions.find((g) => g.ink === '#f00f71').number;
  const out = call(
    'edit',
    work,
    '--mark',
    'pair.png',
    '--region',
    String(i),
    '--say',
    '逆时针转15度',
    '--out',
    '选第二圈',
  );
  assert.deepEqual(out.audit.ids, ['tile5']);
  assert.equal(out.audit.outside, 0);
  assert.throws(
    () =>
      call(
        'edit',
        work,
        '--mark',
        'pair.png',
        '--region',
        '3',
        '--say',
        '一起转15度',
        '--out',
        '越界圈编号',
      ),
    /编号|区域/,
  );
});
