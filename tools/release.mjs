import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { guideName, guideText } from './guide.mjs';
import { build, packages } from './build.mjs';

const dir = fileURLToPath(new URL('../dist', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'atelier-pack-'));
try {
  const files = Object.entries(packages).map(([kind, name]) => {
    const meta = build(kind, join(tmp, name));
    return [name, meta.sha256];
  });
  const guide = guideText();
  writeFileSync(join(tmp, guideName), guide, { flag: 'wx' });
  files.push([guideName, createHash('sha256').update(guide).digest('hex')]);
  const sums = files.map(([name, hash]) => hash + '  ' + name + '\n').join('');
  writeFileSync(join(tmp, 'SHA256SUMS'), sums);
  const outputs = [...Object.values(packages), guideName, 'SHA256SUMS'];
  for (const name of outputs) {
    const dest = join(dir, name);
    if (existsSync(dest) && !readFileSync(dest).equals(readFileSync(join(tmp, name))))
      throw new Error('Different artifacts already in dist/. Move them aside before rebuilding.');
  }
  mkdirSync(dir, { recursive: true });
  for (const name of outputs)
    if (!existsSync(join(dir, name)))
      writeFileSync(join(dir, name), readFileSync(join(tmp, name)), { flag: 'wx' });
  console.log(sums.trimEnd());
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
