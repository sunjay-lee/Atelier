import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { execFileSync } from 'node:child_process';
const home = resolve(process.env.ATELIER_SKILL || 'plugins/atelier/skills/atelier');
const require = createRequire(import.meta.url);
const catalog = require(join(home, 'scripts/catalog.cjs'));
const call = (...args) =>
  JSON.parse(
    execFileSync(process.execPath, [join(home, 'scripts/atelier.cjs'), ...args], {
      encoding: 'utf8',
      stdio: 'pipe',
    }),
  );
const styles = (q, options = {}) => catalog.lookup('styles', [q], options);
const axes = (q, options = {}) => catalog.lookup('axes', [q], options);
const items = catalog.sections();
const art = items.filter((item) => item.group !== 'practices');

test('120 个艺术方向都有单独的观察、研究问题与来源，媒介、近义词和四项参考另计', () => {
  assert.equal(art.length, 120);
  assert.equal(items.length, 134);
  for (const key of ['id', 'zh', 'en', 'note', 'question']) {
    assert.equal(new Set(items.map((x) => x[key].trim().toLowerCase())).size, 134, key);
  }
  assert.equal(new Set(art.map((x) => x.study)).size, 120);
  for (const s of art) {
    assert.match(s.id, /^[a-z0-9-]+$/);
    assert.ok(s.study.length > 20 && (s.kind || s.era) && s.tags && s.question && s.note, s.zh);
    const url = new URL(s.url);
    assert.equal(url.protocol, 'https:', s.id);
    assert.ok(s.work || url.hostname.endsWith(s.source), s.zh);
  }
  assert.deepEqual(call('styles', '--group', 'art').counts, { directions: 120, practices: 0 });
  assert.deepEqual(call('styles', '--group', '媒介与实践').counts, { directions: 0, practices: 14 });
  for (const [key, name] of Object.entries(catalog.groups)) {
    const selected = items.filter((x) => x.group === key);
    assert.ok(selected.length);
    for (const group of [name, key])
      assert.deepEqual(
        styles('', { group }).matches.map((r) => r.id),
        selected.map((r) => r.id),
      );
  }
});
test('目录中每一条均可按中文名及英文名查回，含有顿号的名称也可混合搜索', () => {
  for (const s of items)
    for (const term of [s.zh, s.en, ...(s.aliases || [])]) {
      const res = styles(term);
      assert.deepEqual(
        res.matches.map((m) => m.id),
        [s.id],
        term,
      );
      assert.equal(res.matches[0].question, s.question, term);
    }
  assert.deepEqual(
    styles('印象派、书籍、唱片与平面传播 × 后印象派').matches.map((x) => x.id),
    ['impressionism', 'communication', 'postimp'],
  );
  assert.deepEqual(
    styles('Dada, Dadaism, 达达主义，Swiss Style + Op art').matches.map((x) => x.id),
    ['dada', 'swiss-style', 'op-art'],
  );
});
test('跨绘画、东亚传统、动漫、数字艺术、网络美学与摄影的 36 个常见输入各自命中独立资料', () => {
  const terms =
    '文艺复兴 巴洛克 洛可可 新古典主义 浪漫主义 印象派 后印象派 野兽派 立体主义 象征主义 敦煌壁画 青绿山水 宋代院体画 侘寂 物哀 昭和复古 赛璐璐 平成美学 轻小说插画 日系赛璐璐厚涂 赛博朋克 蒸汽朋克 废土美学 暗黑奇幻 像素艺术 蒸汽波 梦核 怪核 阈限空间 Y2K Frutiger_Aero 电影黑色风格 胶片电影感 低调摄影 高调摄影 新地形摄影'
      .split(' ')
      .map((s) => s.replaceAll('_', ' '));
  const ids =
    'renaissance baroque rococo neoclassic romanticism impressionism postimp fauvism cubism symbolism dunhuang bluegreen song wabisabi aware showa cel heisei lightnovel celpaint cyberpunk steampunk wasteland darkfantasy pixel vaporwave dreamcore weirdcore liminal y2k aero noir filmlook lowkey highkey topographics'.split(
      ' ',
    );
  assert.equal(terms.length, 36);
  const res = call('styles', terms.join(' × '));
  assert.deepEqual(res.unmatched, []);
  assert.deepEqual(
    res.matches.map((x) => x.id),
    ids,
  );
});
test('组合检索保留输入顺序，处理大小写、连字符、长音和自定义词', () => {
  const query = call(
    'styles',
    'Frutiger',
    'Aero + 水墨, SHŌJO MANGA × shojo manga ＋ Y2K × 远山里长出月亮 ／ 42',
  );
  assert.deepEqual(
    query.matches.map((x) => x.id),
    ['aero', 'ink', 'shojo', 'y2k'],
  );
  assert.deepEqual(query.unmatched, ['远山里长出月亮 ／ 42']);
  assert.equal(styles('post impressionism').matches[0].id, 'postimp');
  assert.ok(styles('摄影').count > 3);
  assert.ok(styles('神秘自定流派42').count === 0);
  assert.equal(styles('水墨', { group: 'photo' }).count, 0);
  assert.equal(styles('怪核', { compact: true }).matches[0].study, undefined);
  assert.equal(styles('---').count, 0);
});
test('色彩、构图、光影、情绪分开查询，四项都支持自由词，检索不修改艺术目录', () => {
  const rows = catalog.controls();
  assert.equal(new Set(rows.map((x) => x.zh)).size, 64);
  assert.deepEqual(call('axes').counts, { color: 16, composition: 16, light: 16, mood: 16 });
  for (const [axis, name] of Object.entries(catalog.axes)) {
    assert.equal(axes('', { axis }).count, 16);
    assert.equal(axes('', { axis: name }).count, 16);
    for (const item of rows.filter((x) => x.axis === axis))
      for (const term of [item.zh, item.en]) {
        assert.deepEqual(
          axes(term, { axis: name }).matches.map((x) => x.zh),
          [item.zh],
          term,
        );
      }
  }
  const res = call('axes', '冷灰色域、留白、侧光、克制、某种内心回声');
  assert.deepEqual(res.counts, { color: 1, composition: 1, light: 1, mood: 1 });
  assert.deepEqual(res.unmatched, ['某种内心回声']);
  assert.equal(call('axes', '--axis', '光影', '柔光').matches[0].axis, 'light');
  assert.equal(axes('逆光', { axis: 'mood' }).count, 0);
  assert.equal(styles('', { group: 'art' }).count, 120);
});
test('不接受错误的字段与路径作为分类，不混用两个检索入口', () => {
  assert.throws(() => styles('', { group: '../outside' }), /分类/);
  assert.throws(() => axes('', { axis: 'constructor' }), /分类/);
  assert.throws(() => axes('', { group: 'art' }), /axis/);
  assert.throws(() => styles('', { axis: 'color' }), /group/);
  assert.throws(() => call('axes', '--axis', 'invalid'));
  assert.throws(() => call('doctor', '--axis', 'light'));
});
