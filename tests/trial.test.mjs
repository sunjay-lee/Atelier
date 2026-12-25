import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { guideText } from '../tools/guide.mjs';
import catalog from '../plugins/atelier/skills/atelier/scripts/catalog.cjs';

const full = readFileSync('plugins/atelier/skills/atelier/SKILL.md', 'utf8');
const chat = readFileSync('plugins/atelier-chat/skills/studio/SKILL.md', 'utf8');
test('两个入口都交代探索、直接创作、修订、按需检索及原生工具的核验边界', () => {
  for (const skill of [full, chat]) {
    for (const pattern of [
      /2[～–-]3/,
      /推荐/,
      /探索/,
      /直接(?:生成|创作|出图)/,
      /修订/,
      /别名/,
      /零命中|未命中/,
      /硬性要求/,
      /提议/,
      /委托/,
      /撤销|取消/,
      /原始字节/,
      /演练/,
      /ImageGen/i,
    ]) {
      assert.match(skill, pattern);
    }
    assert.doesNotMatch(skill, /^先查\[创作目录\]/m);
  }
  assert.match(full, /--intent/);
  assert.match(full, /--exact/);
  assert.match(full, /audit\.outside/);
  assert.match(chat, /不承诺.{0,30}持久/);
  assert.doesNotMatch(guideText(), /releases\/tag\/v0\.6\.0/);
});
test('按需名称索引仅有目录标识与名称，逐条验证原库的中英文、组合名和别名', () => {
  const items = catalog.sections();
  assert.equal(items.length, 134);
  const index = catalog.index();
  assert.equal(index.length, items.length);
  for (const item of items) {
    const indexed = index.find((x) => x.id === item.id);
    assert.ok(indexed);
    assert.ok(Object.keys(indexed).every((k) => ['id', 'group', 'zh', 'en', 'aliases'].includes(k)));
    assert.deepEqual(catalog.labels(indexed), catalog.labels(item));
    for (const label of catalog.labels(item)) {
      const result = catalog.lookup('styles', [label], { exact: true });
      assert.deepEqual(
        result.matches.map((x) => x.id),
        [item.id],
        label,
      );
    }
  }
});
