import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fixture } from './support.mjs';
const home = resolve(process.env.ATELIER_SKILL || 'plugins/atelier/skills/atelier');
const dir = mkdtempSync(fixture('logs/direct-'));
const cli = join(home, 'scripts/atelier.cjs');
const require = createRequire(import.meta.url);
const R = require(join(home, 'scripts/render.cjs'));
const O = require(join(home, 'scripts/operations.cjs'));
await R.init();
const call = (...args) => {
  try {
    return JSON.parse(
      execFileSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' }),
    );
  } catch (e) {
    throw Error(e.stderr?.toString() || e.message);
  }
};
const ask = (q, ...args) => call('direct', '--say', q, ...args);
const ids = (r) => r.styles.matches.map((s) => s.id);
const image = (name, fill, w = 140, h = 92) => {
  const f = join(dir, name + '.png');
  writeFileSync(f, R.toPNG(R.render(O.scene({ width: w, height: h, paper: fill, layers: [] }).docs[0])));
  return f;
};
const base = image('base', '#425372');
const scene = JSON.stringify({
  width: 240,
  height: 132,
  layers: [
    { type: 'text', id: 'title', name: '主标题', text: '风', x: 60, y: 55, size: 32, family: 'sans' },
    { type: 'rect', id: 'chip', name: '色块', x: 174, y: 62, w: 28, h: 38, fill: '#82373a' },
  ],
});

test('未决定时给出不同方案并推荐，授权创作者决定时直接动手，查询不出图', () => {
  const a = ask('想画一座小城，还没想好方向，先给我几个不同的点子。');
  assert.equal(a.phase, 'explore');
  assert.equal(a.route, 'options');
  assert.deepEqual(a.options, { min: 2, max: 3, recommend: true });
  assert.equal(a.handoff, undefined);
  for (const q of [
    '画一张港口夜景，风格你来定，直接画。',
    '没想好风格，你决定就好，直接生成一张。',
    'Paint a quiet street. The rest is up to you.',
  ]) {
    const r = ask(q);
    assert.equal(r.phase, 'create');
    assert.equal(r.route, 'generate');
    assert.equal(r.handoff.status, 'prepared');
    assert.equal(r.handoff.prompt, q);
    assert.deepEqual(ids(r), []);
  }
  const c = ask('比较至上主义和构成主义，只谈区别，先不画。');
  assert.equal(c.route, 'consult');
  assert.equal(c.handoff, undefined);
  assert.deepEqual(ids(c), ['suprematism', 'russian-constructivism']);
});

test('普通题材、标签、画内文字、否定和库外风格均不触发多方向检索或默认提示', () => {
  for (const q of [
    '画一个人在几何形建筑间散步，远处一辆汽车，蓝天，光影层次丰富。',
    '为工业城市画一张海报。希望安静，留白，红与黑，给我成图。',
    '画一个书店的照片，招牌文字是“构成主义”，不要用水墨或立体主义。',
    '用我自创的潮汐丝线风画一盆薄荷，别套流派。',
    'Photograph a bright pop artichoke under a blue sky.',
    '不要用构成主义，画一个普通的铁桥。',
    '画一个在包豪斯博物馆门前等人的游客。',
  ]) {
    const r = ask(q);
    assert.equal(r.route, 'generate', q);
    assert.deepEqual(r.styles.queries, [], q);
    assert.equal(r.handoff.prompt, q);
    assert.equal(r.styles.matches.length, 0);
  }
  const unknown = ask('画山谷', '--style', '极昼自定派');
  assert.deepEqual(unknown.styles.unmatched, ['极昼自定派']);
  assert.equal(unknown.styles.matches.length, 0);
  assert.match(unknown.handoff.prompt, /极昼自定派/);
});

test('从整段要求只提取确切名称与别名，最长匹配、组合去重，不带无关研究笔记', () => {
  const q =
    '请画一幅横幅插画，沿河水车与晨雾。使用后印象派，融合俄国构成主义和 Frutiger Aero，保留柔光，别用梦核，不要文字。';
  const r = ask(q);
  assert.deepEqual(ids(r), ['postimp', 'russian-constructivism', 'aero']);
  assert.deepEqual(r.styles.queries, ['后印象派', '俄国构成主义', 'Frutiger Aero']);
  assert.equal(r.handoff.prompt, q);
  assert.deepEqual(ids(ask('以构成主义 × 水墨 × 平成美学处理山谷，重复的 Constructivism 只算一次。')), [
    'russian-constructivism',
    'ink',
    'heisei',
  ]);
  assert.deepEqual(ids(ask('Paint a rainy station in post-impressionism and Art Deco. No text.')), [
    'postimp',
    'art-deco',
  ]);
  assert.deepEqual(ids(ask('画一张抽象表现主义的原作。')), ['abstractexp']);
  assert.deepEqual(ids(ask('画一张图，不用印象派，改用新地形摄影。')), ['topographics']);
  const result = call('styles', '工业,红,构成主义,水墨,迷雾', '--exact');
  assert.deepEqual(
    result.matches.map((s) => s.id),
    ['russian-constructivism', 'ink'],
  );
  assert.deepEqual(result.unmatched, ['工业', '红', '迷雾']);
  assert.equal(call('styles', '--exact').count, 0);
  assert.ok(call('styles', '工业').count > 0);
});

test('创作检索不打开无关流派文件，未指定风格时不读取研究和媒介正文', () => {
  const inspect = (q) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          '-e',
          "const run=require(process.argv[1]).run;run(['direct','--say',process.argv[2]]).then(()=>console.log(JSON.stringify(Object.keys(require.cache).filter(p=>/references[\\\\/](?:directions[\\\\/].+|movements|practices|axes)\\.json$/.test(p)).map(p=>require('node:path').basename(p)))))",
          cli,
          q,
        ],
        { encoding: 'utf8', cwd: dir },
      ),
    );
  assert.deepEqual(inspect('画清晨林间的一艘船，安静，自由发挥。'), []);
  assert.deepEqual(inspect('请用超现实主义画花瓶。'), ['movements.json']);
});

test('按动作选择确定性编辑、局部生成或整体转换，实质范围冲突才询问', () => {
  const made = call('create', scene);
  for (const text of [
    '把主标题改成「风起」',
    '色块向左移动 8 像素',
    '将色块宽度改成 35 像素',
    '把色块调成蓝色',
  ]) {
    const r = call('direct', made.project, '--say', text);
    assert.equal(r.phase, 'revise');
    assert.equal(r.route, 'deterministic', text);
    assert.equal(r.handoff, undefined);
    assert.equal(r.referenceId, made.referenceId);
  }
  const a = call('preserve', base, '--keep', '画面只有一只瓶子，没有盖子', '--style', '水墨');
  const local = call('direct', a.project, '--say', '给右边的小瓶子补一朵水仙花，其他地方不动。');
  assert.equal(local.route, 'local');
  assert.equal(local.next.action, 'locate');
  assert.equal(local.handoff, undefined);
  assert.equal(
    call('direct', a.project, '--say', '整幅转成水墨，严格只改框内，框外不动。').route,
    'clarify',
  );
  assert.equal(
    call('direct', a.project, '--say', '只把框内的花改成构成主义风格。', '--box', '22,24,40,32').route,
    'local',
  );
  const q = call('direct', a.project, '--say', '只改画面右半部分的饱和度，降低 15%。');
  assert.equal(q.route, 'deterministic');
  assert.equal(q.next.scope, 'mask');
});

test('干净参考、裁片、蒙版和版本联动，后续全图换风格不复用上一轮选区', () => {
  const a = call('preserve', base, '--keep', '保留两只杯子', '--style', '极简主义');
  const prep = call(
    'direct',
    a.project,
    '--say',
    '只把框里的图案补成一颗星星，框外不动。',
    '--box',
    '40,30,32,20',
    '--pad',
    '6',
    '--out',
    'local-input',
  );
  assert.equal(prep.route, 'local');
  assert.equal(prep.handoff.status, 'prepared');
  assert.equal(prep.next.base, a.referenceId);
  assert.deepEqual(prep.files.cropBounds, [34, 24, 44, 32]);
  assert.ok(readFileSync(prep.files.reference).equals(readFileSync(a.proof)));
  assert.ok(existsSync(prep.files.mask) && existsSync(prep.files.crop));
  const raw = image('redraw', '#eda031', 44, 32);
  const b = call(
    'edit',
    a.project,
    '--base',
    prep.next.base,
    '--selection',
    prep.files.selection,
    '--scope',
    'mask',
    '--space',
    'crop',
    '--crop-bounds',
    prep.files.cropBounds.join(','),
    '--image',
    raw,
    '--keep',
    '保留两只杯子和一颗星星',
  );
  assert.equal(b.audit.outside, 0);
  assert.equal(b.audit.scope, 'mask');
  assert.equal(b.audit.changed, 32 * 20);
  assert.ok(readFileSync(b.redraw).equals(readFileSync(raw)));
  const g = call(
    'direct',
    b.project,
    '--say',
    '全图转成构成主义，保留两只杯子和星星。',
    '--selection',
    prep.files.selection,
    '--out',
    'global-input',
  );
  assert.equal(g.route, 'global');
  assert.equal(g.next.base, b.referenceId);
  assert.equal(g.next.scope, 'object');
  assert.equal(g.files.mask, undefined);
  assert.equal(g.files.selection, undefined);
  assert.equal(g.files.crop, undefined);
  assert.ok(readFileSync(g.files.reference).equals(readFileSync(b.proof)));
  assert.match(g.handoff.prompt, /两只杯子/);
  assert.doesNotMatch(g.handoff.prompt, /极简主义/);
  assert.throws(
    () => call('edit', b.project, '--base', prep.next.base, '--image', base, '--space', 'board'),
    /参考图/,
  );
  assert.throws(
    () => call('direct', b.project, '--say', '补成石头', '--selection', prep.files.selection),
    /版本|选区/,
  );
  assert.ok(readFileSync(call('recover', b.project).delivery.file).equals(readFileSync(base)));
});

test('要求交付完整画面不能把局部操作升级为全图重绘，保护条款不能充当新的操作', () => {
  const f = call('preserve', base);
  for (const q of [
    '只把右边的小橘子换成一只带短梗的青绿色小梨，调整接触阴影。返回原尺寸 140x92 的整张照片。',
    '只给瓶子补一朵花，杯子颜色、亮度和位置不变。给我全图。',
    '请换掉圈里的花瓶，保留整张图其余内容。',
    'Replace only the lemon with a green pear. Return the entire image.',
  ]) {
    const r = call('direct', f.project, '--box', '80,25,42,40', '--say', q);
    assert.equal(r.route, 'local', q);
    assert.equal(r.next.scope, 'mask');
  }
});

test('自然说法中的犹豫、否定、借用名词及文字内容不会被当成多个风格请求', () => {
  for (const text of [
    '想做一本小册子，我还不知道该怎么画。',
    '主题是离家，方向不确定。',
    '我有点拿不准，给我两种可能。',
    '先帮我想两个思路，别出图。',
  ])
    assert.equal(ask(text).route, 'options', text);
  for (const text of [
    '画孩子在看一本叫《印象派》的书。',
    '一个人在包豪斯建筑门口拍照，墙上写着「水墨」。',
    '画一张明信片，上面只写“极简主义”四个字。',
    '不要使用印象派、后印象派和水墨，按自己的理解直接画。',
    '请画一幅安静的静物，标题是「水墨与构成主义」。',
    '画一张以文艺复兴时期的街道为题材的照片。',
  ])
    assert.deepEqual(ask(text).styles.queries, [], text);
  assert.deepEqual(ids(ask('标题写「水墨」，画面采用立体主义风格。')), ['cubism']);
  assert.equal(ask('我不确定方向，但你来选，直接生成图。').route, 'generate');
});
test('精确操作可直接执行形状尺寸、位置、文字和蒙版调色，无须再生成一张图', () => {
  const a = call('create', scene);
  const apply = (x, s, ...args) => call('direct', x.project, '--say', s, '--apply', ...args);
  const b = apply(a, '将色块宽度改成 35 像素');
  assert.equal(b.route, 'deterministic');
  assert.equal(b.handoff, undefined);
  const current = (x) =>
    JSON.parse(readFileSync(x.project)).docs[0].layers.filter((l) => ['title', 'chip'].includes(l.id));
  assert.equal(current(b)[1].w, 35);
  const c = apply(b, '色块向左移动 8 像素');
  assert.equal(current(c)[1].x, 166);
  const e = apply(c, '把标题改成「风起」');
  assert.equal(current(e)[0].text, '风起');
  assert.equal(current(e)[1].w, 35);
  const undo = apply(e, '撤销');
  assert.equal(current(undo)[0].text, '风');
  assert.equal(current(apply(undo, '重做'))[0].text, '风起');
  const f = call('preserve', base);
  const r = apply(f, '提亮 8%', '--box', '30,22,15,16');
  assert.equal(r.audit.scope, 'mask');
  assert.equal(r.audit.outside, 0);
  assert.equal(r.audit.changed, 240);
  assert.ok(readFileSync(r.original).equals(readFileSync(base)));
  assert.throws(() => apply(a, '将色块宽度改成 0 像素'));
  assert.throws(() => apply(a, '将色块半径改成 17 像素'));
  assert.throws(() => apply(f, '全图转为后印象派', '--out', 'bad-apply'), /确定性/);
  assert.ok(!existsSync(join(dir, 'bad-apply')));
});
test('照片内部的物体和烘焙文字没有独立图层，缺少范围时优先定位，明确全图光影无需旧蒙版', () => {
  const a = call('preserve', base, '--light', '正午顶光', '--style', '水墨');
  const r = (say, ...args) => call('direct', a.project, '--say', say, ...args);
  const cup = r('只把右侧的杯子换成蓝色');
  assert.equal(cup.route, 'deterministic');
  assert.equal(cup.next.action, 'locate');
  assert.equal(cup.next.scope, 'mask');
  assert.equal(r('把标题改成「海岸」').route, 'local');
  assert.equal(r('把标题改成「海岸」').next.action, 'locate');
  assert.equal(r('仅把整幅图光线换成逆光').route, 'global');
  const g = r(
    '全图换成逆光，取消原来的风格限制。',
    '--intent',
    JSON.stringify([
      { field: 'style', scope: 'board', source: 'user', status: 'cancelled' },
      { field: 'light', scope: 'board', source: 'user', status: 'required', value: '逆光' },
    ]),
    '--selection',
    'obsolete',
  );
  assert.doesNotMatch(g.handoff.prompt, /正午顶光|水墨/);
  assert.equal(g.ignoredSelection, true);
  assert.equal(g.styles.matches.length, 0);
  assert.throws(
    () =>
      call(
        'edit',
        a.project,
        '--say',
        '只把右边的杯子改成一个梨',
        '--image',
        image('different', '#190ffe'),
        '--space',
        'board',
      ),
    /定位|选区|范围/,
  );
});

test('复合明确操作同版完成，单独还原标题不影响另一图层，无法完整解析时不部分写入', () => {
  const data = JSON.parse(scene);
  data.layers[1].fill = '#23496a';
  const input = call('create', JSON.stringify(data), '--light', '午后侧光');
  const say =
    '我决定先保留这个底稿，把标题改成『远帆』，然后把右边那块蓝色色块向左移动 18 像素，其他不动。';
  const first = call('direct', input.project, '--say', say);
  assert.deepEqual(first.next.ids, ['title', 'chip']);
  const moved = call('direct', input.project, '--say', say, '--apply');
  assert.equal(moved.version, 2);
  assert.equal(moved.audit.outside, 0);
  const detail = (x) =>
    Object.fromEntries(JSON.parse(readFileSync(x.project)).docs[0].layers.map((l) => [l.id, l]));
  assert.equal(detail(moved).title.text, '远帆');
  assert.equal(detail(moved).chip.x, 156);
  const back =
    '只还原标题到第一版，色块的位置和其他已经确定的东西继续保留，把最新整张图和可接着改的工程给我。';
  const preview = call('direct', moved.project, '--say', back);
  assert.equal(preview.next.action, 'restore');
  assert.deepEqual(preview.next.ids, ['title']);
  assert.equal(preview.next.to, 1);
  const restored = call('direct', moved.project, '--say', back, '--apply');
  assert.equal(detail(restored).title.text, '风');
  assert.deepEqual(detail(restored).chip, detail(moved).chip);
  assert.equal(restored.guidance.light, '午后侧光');
  assert.throws(() =>
    call(
      'direct',
      input.project,
      '--say',
      '把标题改成「远帆」，再把色块转移到合适的位置。',
      '--apply',
      '--out',
      'partial',
    ),
  );
  assert.ok(!existsSync(join(dir, 'partial')));
});

test('只换光线、解除限制、寻求建议和补发各有明确去向。没有把旧条件混入新请求', () => {
  const a = call('preserve', base, '--light', '正午顶光', '--style', '水墨', '--color', '冷灰');
  const direct = (q, ...args) => call('direct', a.project, '--say', q, ...args);
  const light = direct('只换光线为逆光，其余不变。');
  assert.equal(light.route, 'global');
  assert.match(light.handoff.prompt, /冷灰/);
  assert.doesNotMatch(light.handoff.prompt, /正午顶光/);
  const photo = direct('这次不要水墨，整幅改成常规照片。');
  assert.doesNotMatch(photo.handoff.prompt, /艺术方向 水墨/);
  const release = direct(
    '取消原先的水墨要求，其他不动。',
    '--intent',
    JSON.stringify([{ scope: 'board', field: 'style', source: 'user', status: 'cancelled' }]),
  );
  assert.equal(release.route, 'record');
  assert.equal(release.next.action, 'record');
  assert.equal(release.handoff, undefined);
  assert.equal(direct('只是问问，给我一份修改意见，别改图。').route, 'consult');
  assert.equal(direct('我不确定，请给我几个构图方向').route, 'options');
  for (const q of [
    '把上一版的原图下载链接再发给我',
    '帮我找回第一版原件。',
    '请补发刚才的图，不要重画。',
  ]) {
    assert.equal(direct(q).route, 'recover', q);
    assert.equal(ask(q).handoff, undefined);
  }
  assert.equal(direct('Just change the background, not the whole image.').route, 'local');
  assert.deepEqual(ask('画面中有红字“构成主义”').styles.queries, []);
  assert.deepEqual(ask('画水墨画展的观众，在展厅前排队').styles.queries, []);
});

test('结构化状态限制对象带入本轮参考的范围，不能让 AI 提议、历史偏好或意图字段越权', () => {
  const project = call(
    'create',
    scene,
    '--intent',
    JSON.stringify([
      {
        scope: 'layer',
        target: 'title',
        field: 'keep',
        source: 'user',
        status: 'confirmed',
        value: '标题采用圆润的字体',
      },
      { scope: 'board', field: 'composition', source: 'user', status: 'required', value: '左右关系不变' },
    ]),
  );
  const focus = call(
    'direct',
    project.project,
    '--say',
    '只在右侧色块内补一块叶片纹理。',
    '--id',
    'chip',
    '--box',
    '164,50,15,22',
  );
  assert.doesNotMatch(focus.handoff.prompt, /圆润的字体/);
  assert.match(focus.handoff.prompt, /左右关系不变/);
  assert.throws(() =>
    call(
      'direct',
      project.project,
      '--say',
      '只在这里画叶子',
      '--id',
      'chip',
      '--box',
      '164,50,15,22',
      '--apply',
    ),
  );
  assert.throws(
    () =>
      call(
        'direct',
        project.project,
        '--say',
        '调整色块宽度',
        '--intent',
        '[{"field":"keep","source":"ai","status":"required","value":"X","scope":"board"}]',
      ),
    /提议|AI/,
  );
});

test('不确定、只要咨询、明确委托、暂缓生成在中英文中不混淆', () => {
  const D = require(join(home, 'scripts/decision.cjs'));
  for (const [route, texts] of Object.entries({
    options: [
      '我不太确定想要什么，你觉得呢？',
      '我想自己决定，先给我几种做法',
      '只给出 2-3 个备选方向，还不要画',
      '我想问问画一张风景应该怎么选风格？',
      'I need some ideas, unsure how it should feel.',
    ],
    consult: [
      '能否比较下水墨和新地形摄影，不作画',
      'what are the built-in styles?',
      '请分析一下这幅画的构图，不用出图',
      'How do I get started with this plugin?',
      '我只想要一段提示词，不要生图。',
    ],
    generate: [
      '帮我出一张插图，我没想好风格，你看着办',
      '画一幅水边的风景，你觉得合适就直接出图',
      'I need a drawing, not sure which style, go ahead and make it.',
      '生成一张江边剪影，不要画出文字。',
    ],
  }))
    for (const s of texts) assert.equal(D.prepare(s, {}).route, route, s);
});
test('用户明说的画板与现存选区冲突时不得把修改写到另一块画板', () => {
  const data = JSON.parse(scene);
  const two = call(
    'create',
    JSON.stringify({
      width: data.width,
      height: data.height,
      boards: [{ layers: data.layers }, { layers: data.layers }],
    }),
  );
  const area = call('select', two.project, '--board', '2', '--box', '158,44,34,42');
  for (const args of [
    ['--board', '1', '--say', '把色块改成红色'],
    ['--say', '第一张的色块改成红色'],
  ]) {
    assert.throws(
      () =>
        call(
          'direct',
          two.project,
          '--selection',
          area.selection,
          ...args,
          '--apply',
          '--out',
          'wrong-board',
        ),
      /画板|范围/,
    );
    assert.ok(!existsSync(join(dir, 'wrong-board')));
  }
});

test('“给我画”和画面中的不确定感都不是征求建议，英文数量词也能引出探索', () => {
  const D = require(join(home, 'scripts/decision.cjs'));
  for (const q of [
    '给我画一幅构成主义风格的插画',
    '画出一种不确定的情绪',
    '请给我一张法国风格的桌面',
    '帮我生成一个圣诞主题的海报',
    '画一片海，别画船，不要加文字。',
  ])
    assert.equal(D.prepare(q, {}).route, 'generate', q);
  for (const q of ['给我几个想法', 'Hey! Can you suggest 2-3 options?', '我想做系列插画，先推荐几种风格'])
    assert.equal(D.prepare(q, {}).route, 'options', q);
});

test('补交旧文件与新作附下载严格分开，否定重新生成与回顾过往都不会触发画图', () => {
  const D = require(join(home, 'scripts/decision.cjs'));
  const d = { layers: [], history: [], future: [] };
  for (const say of [
    '不要重新生成，请给我原图下载链接。',
    '能提供原图下载吗',
    '能给我发一下刚才那幅画的原尺寸文件吗？',
    '把最新整张图和可接着改的工程给我。',
    '不用再画，请发原图',
    '这张高清图我点不了下载，可以给我原文件吗？',
    '发我去掉浮标后、换风格前那一版的原尺寸文件。保持当前版不变。',
    '只给我昨天生成的原图，没有下载按钮，不要重画。',
    'Please send the original image again, do not generate a new one.',
  ]) {
    for (const board of [undefined, d]) {
      const r = D.prepare(say, {}, board);
      assert.equal(r.route, 'recover', say);
      assert.equal(r.handoff, undefined, say);
      assert.deepEqual(r.styles.queries, [], say);
    }
  }
  for (const say of [
    '帮我画个春天的插画，并附上原图下载链接',
    '画一张月亮，给我原图下载链接',
    '生成一幅夜景插画，附上原件。',
  ])
    assert.equal(D.prepare(say, {}).route, 'generate', say);
  assert.equal(D.prepare('把左边那朵花换成白色，最后给我原图下载链接', {}, d).route, 'deterministic');
  assert.equal(D.prepare('全图转成木刻风格，然后发我原图下载链接。', {}, d).route, 'global');
});

test('普通要图、纯解除约束、隐藏独立层和删除照片内物体各走自己的路径', () => {
  for (const q of [
    '请给我一张红茶和书的图片。',
    '给我一幅雾中的港口图像。',
    '给我一张高清图片，画面是一条帆船。',
  ]) {
    assert.equal(ask(q).route, 'generate', q);
  }
  const a = call('create', scene);
  const b = call('direct', a.project, '--say', '隐藏标题', '--apply');
  assert.equal(b.route, 'deterministic');
  assert.equal(
    JSON.parse(readFileSync(b.project)).docs[0].layers.find((l) => l.id === 'title').visible,
    false,
  );
  const f = call('preserve', base);
  assert.equal(call('direct', f.project, '--say', '删除照片中的文字').route, 'local');
  assert.equal(call('direct', f.project, '--say', '取消标题，补成背景').route, 'local');
  assert.equal(call('direct', f.project, '--say', '解除色彩限制，保留当前画面。').route, 'record');
});

test('定位词保留原始色值，单步和复合移动不附带重着色，明确改色仍可执行', () => {
  const data = JSON.parse(scene);
  data.layers[1].fill = '#23496a';
  data.layers[0].fill = '#a22d34';
  const a = call('create', JSON.stringify(data));
  const layer = (v, id) => JSON.parse(readFileSync(v.project)).docs[0].layers.find((l) => l.id === id);
  for (const say of [
    '蓝色色块向左移 18 像素',
    '标题改成『远帆』，蓝色色块向左移 18 像素',
    '把右边那块蓝色色块向左移动 18 像素',
  ]) {
    const b = call('direct', a.project, '--say', say, '--apply');
    assert.deepEqual(layer(b, 'chip'), { ...layer(a, 'chip'), x: 156 }, say);
  }
  const c = call('edit', a.project, '--say', '把红色标题向上移 7 像素');
  assert.deepEqual(layer(c, 'title'), { ...layer(a, 'title'), y: 48 });
  const renamed = call('edit', a.project, '--say', '把红色标题改成「蓝色标题」');
  assert.deepEqual(layer(renamed, 'title'), { ...layer(a, 'title'), text: '蓝色标题' });
  const d = call('edit', a.project, '--say', '把蓝色色块改成钴蓝色');
  assert.notEqual(layer(d, 'chip').fill, '#23496a');
  assert.throws(() => call('edit', a.project, '--say', '把红色色块向左移动 18 像素'));
  assert.throws(() => call('edit', a.project, '--say', '把左边那块蓝色色块向左移动 18 像素'));
});

test('同一次索取初图和过去某一步的成图时，历史动作仅用于定位，试用路径不误触生成', () => {
  const D = require(join(home, 'scripts/decision.cjs'));
  const d = { layers: [{ type: 'image' }], history: [], future: [] };
  for (const q of [
    '给我最初那张原图，再给我换梨后、换风格前的完整图片。当前版不动，不要重新生成。',
    '请把改成水墨之前那版原图再发我一次。',
    '请给我旋转前的原文件，以及删除标题后的原尺寸图片。不要画。',
    '给我上一版换成青梨后的原图。',
  ]) {
    const r = D.prepare(q, {}, d);
    assert.equal(r.route, 'recover', q);
    assert.equal(r.handoff, undefined);
    assert.deepEqual(r.styles.queries, []);
  }
  assert.equal(D.prepare('先给我原图，再全图换成水墨。', {}, d).route, 'global');
  assert.equal(D.prepare('只把右边的小橘子换成青梨，保留蓝杯和桌布，发我完整成图。', {}, d).route, 'local');
  assert.equal(
    D.prepare(
      '整幅改成后印象派油画，可以改笔触和色彩。保留上一版的水果、杯把方向和主体位置，别加字。',
      {},
      d,
    ).route,
    'global',
  );
});
