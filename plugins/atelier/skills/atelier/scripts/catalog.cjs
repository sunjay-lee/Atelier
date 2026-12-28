'use strict';
// Read bundled data only. User terms select in-memory entries, never paths.
const groups = {
  movements: '现代艺术与设计基础',
  painting: '欧洲绘画与近代艺术',
  modern: '现代与当代艺术',
  'east-asia': '东亚绘画、工艺与美学',
  world: '跨地域艺术传统与当代实践',
  animation: '动画、漫画与叙事插画',
  digital: '数字造型与想象世界',
  internet: '网络审美与当代视觉文化',
  photo: '摄影与电影视觉',
  design: '设计、印刷与平面传播',
  practices: '媒介与实践',
};
const axes = { color: '色彩', composition: '构图', light: '光影', mood: '情绪' };
const fileFor = (key) =>
  ['movements', 'practices'].includes(key) ? key + '.json' : 'directions/' + key + '.json';
const files = Object.fromEntries(Object.keys(groups).map((key) => [key, fileFor(key)]));
function sections() {
  return Object.entries(files).flatMap(([group, file]) =>
    require('../references/' + file).map((item) => ({ ...item, group })),
  );
}
function controls() {
  const data = require('../references/axes.json');
  return Object.keys(axes).flatMap((axis) => data[axis].map((item) => ({ ...item, axis })));
}
function normalize(s) {
  return s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}+/gu, '')
    .replace(/[\s\p{Pd}_'’·]+/gu, '');
}
function filterKey(raw, labels) {
  if (raw === undefined) return;
  const key = Object.keys(labels).find((k) => [k, labels[k]].some((t) => normalize(t) === normalize(raw)));
  if (!key) throw new Error('可用分类为 ' + Object.keys(labels).join('、'));
  return key;
}
function labels(item) {
  return [...new Set([item.zh, item.en, ...item.en.split(' / '), ...(item.aliases || [])])];
}
const names = (item) => labels(item).map(normalize);
const index = () => require('../references/names.json');
function study(ref) {
  if (!Object.hasOwn(files, ref.group)) throw Error('方向分组无效');
  const row = require('../references/' + files[ref.group]).find((r) => r.id === ref.id);
  if (!row) throw Error('风格目录与索引不一致');
  return { ...row, group: ref.group };
}
// Prefer a named direction over passing mentions in other study notes.
// When there is no exact title, retain related matches in relevance order.
function score(item, q) {
  const titles = names(item);
  if (titles.includes(q)) return 5;
  if (item.tags.split(/\s+/).some((t) => normalize(t) === q)) return 4;
  if (titles.some((s) => s.includes(q))) return 3;
  if (normalize(item.tags).includes(q)) return 2;
  return [item.kind, item.era, item.work, item.note, item.study, item.question].some(
    (s) => s && normalize(s).includes(q),
  )
    ? 1
    : 0;
}
function lookup(command, words = [], options = {}) {
  const controlsOnly = command === 'axes';
  if (!controlsOnly && command !== 'styles') throw new Error('未知查询');
  const key = controlsOnly ? 'axis' : 'group';
  if (Object.keys(options).some((k) => k !== key && k !== 'compact' && (controlsOnly || k !== 'exact')))
    throw new Error('查询仅接受 --' + key + ' 和 --compact');
  const group = filterKey(options[key], controlsOnly ? axes : { ...groups, art: '艺术方向' });
  const items = (controlsOnly ? controls() : options.exact ? index() : sections()).filter(
    (x) => !group || (group === 'art' ? x.group !== 'practices' : x[key] === group),
  );
  const text = words.join(' ').trim();
  // Respect enumeration punctuation inside a title (e.g. the publishing practice).
  const titles = items.map((item) => item.zh).filter((s) => s.includes('、'));
  const parts = text.split(/[,，、+＋×]/u).map((t) => t.trim());
  const terms = new Map();
  for (let i = 0; i < parts.length; i++) {
    let raw = parts[i];
    for (const name of titles) {
      const n = name.split('、').length;
      if (parts.slice(i, i + n).join('、') === name) {
        raw = name;
        i += n - 1;
        break;
      }
    }
    if (!raw) continue;
    const q = normalize(raw);
    if (!terms.has(q)) terms.set(q, raw);
  }
  const unmatched = [];
  const found = new Set(terms.size || options.exact ? [] : items);
  for (const [q, raw] of terms) {
    if (options.exact) {
      const hit = items.find((item) => names(item).includes(q));
      if (hit) found.add(hit);
      else unmatched.push(raw);
      continue;
    }
    const hits = q
      ? items
          .map((x) => [x, score(x, q)])
          .filter(([, s]) => s)
          .sort((a, b) => b[1] - a[1])
      : [];
    if (!hits.length) unmatched.push(raw);
    for (const [item, rank] of hits) {
      if (hits[0][1] === 5 && rank < 5) break;
      found.add(item);
    }
  }
  const rows = options.exact ? [...found].map(study) : [...found];
  const counts = controlsOnly
    ? Object.fromEntries(Object.keys(axes).map((k) => [k, rows.filter((r) => r.axis === k).length]))
    : {
        directions: rows.filter((r) => r.group !== 'practices').length,
        practices: rows.filter((r) => r.group === 'practices').length,
      };
  const matches =
    terms.size && !options.compact
      ? rows
      : rows.map(({ id, zh, en, note, kind, era, group, axis }) =>
          controlsOnly ? { zh, en, note, axis } : { id, zh, en, note, kind: kind || era, group },
        );
  return { count: rows.length, counts, unmatched, matches };
}
module.exports = { groups, axes, files, sections, controls, lookup, index, labels };
