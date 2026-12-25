import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const pairs = {
  'resvg.cjs': '@resvg/resvg-wasm/index.js',
  'index_bg.wasm': '@resvg/resvg-wasm/index_bg.wasm',
  'webp.mjs': '@jsquash/webp/codec/dec/webp_dec.js',
  'webp_dec.wasm': '@jsquash/webp/codec/dec/webp_dec.wasm',
};
for (const [file, source] of Object.entries(pairs)) {
  const local = readFileSync('plugins/atelier/skills/atelier/scripts/vendor/' + file);
  assert.ok(local.equals(readFileSync('node_modules/' + source)), file + ' differs from ' + source);
  console.log(createHash('sha256').update(local).digest('hex'), file);
}
