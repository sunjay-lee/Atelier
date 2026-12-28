import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { test } from 'node:test';

const home = process.env.ATELIER_SKILL || 'plugins/atelier/skills/atelier';
const cli = resolve(home, 'scripts/atelier.cjs');
const call = (...args) => JSON.parse(execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8' }));
const ids = (result) => result.matches.map((s) => s.id);

test('水墨与木刻分别精确命中媒介，重复名称合并，题材和标签不扩展为风格', () => {
  const result = call('styles', '水墨 × 木刻 × 浮世绘与木刻 × 雾中小船 × 套印', '--exact');
  assert.deepEqual(ids(result), ['ink', 'ukiyo-e']);
  assert.deepEqual(result.counts, { directions: 0, practices: 2 });
  assert.deepEqual(result.unmatched, ['雾中小船', '套印']);
  assert.deepEqual(ids(call('styles', '木刻', '--exact')), ['ukiyo-e']);
});

test('雾中小船的原句提取两种媒介，保留用户原意和无字要求', () => {
  const prompt = '画一条雾中小船，混合水墨与木刻的质感，不加文字。';
  const result = call('direct', '--say', prompt);
  assert.equal(result.route, 'generate');
  assert.deepEqual(result.styles.queries, ['水墨', '木刻']);
  assert.deepEqual(ids(result.styles), ['ink', 'ukiyo-e']);
  assert.equal(result.handoff.prompt, prompt);
});
