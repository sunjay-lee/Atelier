import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const home = resolve(process.env.ATELIER_SKILL || 'plugins/atelier/skills/atelier');
const message = (id, method, params) => JSON.stringify({ jsonrpc: '2.0', id, method, params });
const init = message(0, 'initialize', {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'atelier-test', version: '1' },
});
const ready = message(undefined, 'notifications/initialized');
const call = (id, name, args) => message(id, 'tools/call', { name, arguments: args });

function exchange(...lines) {
  const stdout = execFileSync(process.execPath, [join(home, 'scripts/service.cjs')], {
    input: lines.join('\r\n') + '\r\n',
    encoding: 'utf8',
    timeout: 15000,
    cwd: home,
  });
  return stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
}

test('本机服务只提供自检和精确目录查询，按序回复，通知无回包，输入关闭后退出', () => {
  const replies = exchange(
    init,
    ready,
    message('p', 'ping'),
    message(2, 'tools/list'),
    call(3, 'atelier_doctor'),
    call(4, 'atelier_styles', { query: '水墨 × 木刻 × 雾中小船' }),
  );
  assert.ok(replies.every((r) => r.jsonrpc === '2.0'));
  assert.deepEqual(
    replies.map((r) => r.id),
    [0, 'p', 2, 3, 4],
  );
  const [hello, ping, list, doctor, styles] = replies.map((r) => r.result);
  assert.equal(hello.protocolVersion, '2025-06-18');
  assert.deepEqual(Object.keys(hello.capabilities), ['tools']);
  assert.deepEqual(ping, {});
  assert.deepEqual(
    list.tools.map((t) => t.name),
    ['atelier_doctor', 'atelier_styles'],
  );
  assert.ok(list.tools.every((t) => t.annotations.readOnlyHint && !t.inputSchema.additionalProperties));
  const health = JSON.parse(doctor.content[0].text);
  assert.ok(health.ok && health.version && health.scopeAudit);
  assert.equal(hello.serverInfo.version, health.version);
  const result = JSON.parse(styles.content[0].text);
  assert.deepEqual(
    result.matches.map((s) => s.id),
    ['ink', 'ukiyo-e'],
  );
  assert.deepEqual(result.unmatched, ['雾中小船']);
});

test('错误后仍能响应，拒绝未知命令和额外参数，查询文本不会被当作 CLI 参数', () => {
  const responses = exchange(
    '{',
    'null',
    init,
    ready,
    message(1, 'files/read'),
    call(2, 'edit'),
    call(3, 'atelier_doctor', { path: 'test' }),
    call(4, 'atelier_styles', { query: '水墨', out: 'path' }),
    call(5, 'atelier_styles', { query: ' ' }),
    call(6, 'atelier_styles', { query: ['水墨'] }),
    call(7, 'atelier_styles', { query: '--help' }),
    message(undefined, 'notifications/cancelled', { requestId: 5 }),
    message(8, 'ping'),
  );
  assert.deepEqual(
    responses.map((r) => r.error?.code),
    [-32700, -32600, undefined, -32601, -32602, -32602, -32602, -32602, -32602, undefined, undefined],
  );
  assert.deepEqual(JSON.parse(responses.at(-2).result.content[0].text).unmatched, ['--help']);
  assert.deepEqual(responses.at(-1).result, {});
});
