import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { makeFixture } from '../tests/fixture.mjs';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const files = readdirSync('tests')
  .filter((f) => f.endsWith('.test.mjs'))
  .sort();
const filter = process.argv.slice(2);
const selected = files.filter((f) => !filter.length || filter.some((x) => f.includes(x)));
if (!selected.length) throw new Error('No matching test files');
const dir = mkdtempSync(join(tmpdir(), 'atelier-check-'));
try {
  await makeFixture(dir);
  // The concurrency flag was added after Node 18.18. Keep old hosts bounded too.
  const modern = Number(process.versions.node.split('.')[0]) >= 21;
  const groupSize = modern ? selected.length : 3;
  for (let n = 0; n < selected.length; n += groupSize) {
    const args = [
      '--test',
      ...(modern ? ['--test-concurrency=3'] : []),
      '--test-reporter=spec',
      ...selected.slice(n, n + groupSize).map((f) => join('tests', f)),
    ];
    const p = spawnSync(process.execPath, args, {
      stdio: 'inherit',
      env: { ...process.env, ATELIER_TEST_DIR: dir },
    });
    if (p.error) throw p.error;
    if (p.status !== 0) process.exitCode = p.status ?? 1;
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
