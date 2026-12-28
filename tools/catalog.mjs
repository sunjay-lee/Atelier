// The CLI library and chat reference must describe the same work.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import catalog from '../plugins/atelier/skills/atelier/scripts/catalog.cjs';
const plugins = fileURLToPath(new URL('../plugins/', import.meta.url));
const full = join(plugins, 'atelier/skills/atelier/references');
const chat = join(plugins, 'atelier-chat/skills/studio/references');
const check = process.argv.includes('--check');
const { groups, axes, files } = catalog;
const items = catalog.sections();
const controls = catalog.controls();
const directions = items.filter((s) => s.group !== 'practices');
const practices = items.filter((s) => s.group === 'practices');
const byGroup = (g) => items.filter((s) => s.group === g);
const byAxis = (a) => controls.filter((s) => s.axis === a);
function emit(path, paragraphs) {
  const body = paragraphs.filter(Boolean).join('\n\n') + '\n';
  if (!check) writeFileSync(path, body);
  else if (readFileSync(path, 'utf8') !== body)
    throw new Error('Run npm run catalog and check changes in ' + path);
}
function index(isChat) {
  const section = (g) => {
    const entries = byGroup(g);
    return [
      '## [' + groups[g] + '](' + (isChat ? g + '.md' : files[g]) + ') · ' + entries.length,
      (!isChat ? '检索分组 \u0060' + g + '\u0060\n\n' : '') +
        entries.map((s) => (s.zh === s.en ? s.zh : s.zh + ' / ' + s.en)).join('　·　'),
    ];
  };
  const dimensions = Object.entries(axes)
    .map(
      ([k, label]) =>
        '- **' +
        label +
        '**　' +
        byAxis(k)
          .map((s) => s.zh)
          .join('、'),
    )
    .join('\n');
  return [
    '# Atelier 创作目录',
    directions.length +
      ' 个艺术方向分为 ' +
      (Object.keys(groups).length - 1) +
      ' 组，另有 ' +
      practices.length +
      ' 类媒介与实践。分组帮助查找，具体条目区分艺术运动、地域传统、审美概念、技法和视觉文化。中英文名、别名和搜索词指向原条目。',
    '按需选择、交叉使用或自定方向。比较时可看各自关心的问题和工作方法，资料中的例子不限制本次创作。研究问题供思考，无需逐项询问用户。',
    '## [色彩、构图、光影与情绪](' + (isChat ? 'axes.md' : 'axes.json') + ')',
    '四项可以分别指定、调整或留给创作者。这里的 ' + controls.length + ' 个参考词另计，均可替换为自由描述。',
    dimensions,
    ...Object.keys(groups).flatMap(section),
  ];
}
function keywords(s) {
  return [...(s.aliases || []).filter((name) => !s.tags.includes(name)), s.tags].join(' · ');
}
function entry(s) {
  return [
    '## ' + s.zh + (s.zh === s.en ? '' : ' · ' + s.en),
    (s.kind || s.era) + '　' + s.note,
    s.study,
    s.question,
    '检索词　' + keywords(s),
    s.url ? '[' + (s.work || '延伸阅读 · ' + s.source) + '](' + s.url + ')' : '',
  ];
}
// Only names and IDs are loaded on the creative path. Study notes stay in their original groups.
emit(join(full, 'names.json'), [
  JSON.stringify(
    items.map(({ id, group, zh, en, aliases }) => ({ id, group, zh, en, aliases })),
    null,
    2,
  ),
]);
emit(join(full, 'index.md'), index(false));
emit(join(chat, 'index.md'), index(true));
for (const [g, title] of Object.entries(groups)) {
  emit(join(chat, g + '.md'), [
    '# ' + title,
    '[返回创作目录](index.md) · 按需比较、混合或重新诠释。' +
      (g === 'practices'
        ? '也可自定媒介，混合不同制作方法。'
        : '链接提供作品或背景资料，创作问题由 Atelier 编写。'),
    ...byGroup(g).flatMap(entry),
  ]);
}
emit(join(chat, 'axes.md'), [
  '# 色彩、构图、光影与情绪',
  '[返回创作目录](index.md) · 这些词用于讨论画面选择。四项独立，既可自由描述，也可以不指定。使用哪种方式表达情绪，取决于本次作品。',
  ...Object.entries(axes).flatMap(([key, label]) => [
    '## ' + label + ' · ' + key,
    ...byAxis(key).map((s) => '**' + s.zh + ' · ' + s.en + '**　' + s.note + '\n\n检索词　' + s.tags),
  ]),
]);
console.log(
  JSON.stringify({
    directions: directions.length,
    practices: practices.length,
    axes: catalog.lookup('axes').counts,
    checked: check,
  }),
);
