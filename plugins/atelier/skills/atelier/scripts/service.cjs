#!/usr/bin/env node
'use strict';

// Optional, read-only MCP server. The host owns stdin and closes it to stop us.
const { createInterface } = require('node:readline');
const { once } = require('node:events');
const { run, version } = require('./atelier.cjs');
const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const schema = { type: 'object', additionalProperties: false };
const annotations = { readOnlyHint: true, openWorldHint: false };
const tools = [
  {
    name: 'atelier_doctor',
    description: '检查本机 Atelier CLI 版本、离线渲染、中文字体和像素审计。编辑工程与用户文件请使用 CLI。',
    inputSchema: { ...schema, properties: {} },
    annotations,
  },
  {
    name: 'atelier_styles',
    description: '按名称或别名精确查询内置艺术方向和媒介，可用 × 组合。只读随包目录，不访问用户文件。',
    inputSchema: {
      ...schema,
      properties: { query: { type: 'string', minLength: 1, maxLength: 512 } },
      required: ['query'],
    },
    annotations,
  },
];
const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const fail = (code, message) => ({ error: { code, message } });
const invalid = () => fail(-32602, 'Invalid params');

async function dispatch(method, params = {}) {
  if (!object(params)) return invalid();
  if (method === 'ping') return { result: {} };
  if (method === 'initialize') {
    const v = params.protocolVersion;
    if (typeof v !== 'string') return invalid();
    return {
      result: {
        protocolVersion: versions.includes(v) ? v : versions[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'atelier-local', version },
      },
    };
  }
  if (method === 'tools/list') return { result: { tools } };
  if (method !== 'tools/call') return fail(-32601, 'Method not found');

  const { name, arguments: args = {} } = params;
  if (!object(args)) return invalid();
  const keys = Object.keys(args);
  let argv;
  if (name === 'atelier_doctor' && !keys.length) {
    argv = ['doctor'];
  } else if (name === 'atelier_styles' && keys.length === 1 && keys[0] === 'query') {
    const q = args.query;
    if (typeof q !== 'string' || !q.trim() || q.length > 512) return invalid();
    // Keep any leading dash in a query literal, even for names like "--help".
    argv = ['styles', '--exact', '--', q];
  } else return invalid();

  try {
    const result = await run(argv);
    return { result: { content: [{ type: 'text', text: JSON.stringify(result) }] } };
  } catch {
    const text = '本机 Atelier 执行失败。请检查安装目录并运行 atelier.cjs doctor。';
    return { result: { isError: true, content: [{ type: 'text', text }] } };
  }
}

async function serve() {
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of lines) {
    let req;
    try {
      req = JSON.parse(line);
    } catch {
      req = undefined;
    }
    let id = null,
      response;
    if (req === undefined) response = fail(-32700, 'Parse error');
    else if (!object(req) || req.jsonrpc !== '2.0' || typeof req.method !== 'string')
      response = fail(-32600, 'Invalid request');
    else if (!Object.hasOwn(req, 'id'))
      continue; // Notifications never get a response.
    else if (typeof req.id !== 'string' && !Number.isSafeInteger(req.id))
      response = fail(-32600, 'Invalid request');
    else {
      id = req.id;
      response = await dispatch(req.method, req.params);
    }
    const output = JSON.stringify({ jsonrpc: '2.0', id, ...response }) + '\n';
    if (!process.stdout.write(output)) await once(process.stdout, 'drain');
  }
}

if (require.main === module)
  serve().catch(() => {
    process.exitCode = 1;
  });
