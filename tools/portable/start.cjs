'use strict';

// This file is run only from a new extraction of the digest-checked release.
// Neither a project's code nor an old cache entry supplies the verifier.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');

function inventory(root) {
  const result = Object.create(null);
  function visit(dir) {
    assert(fs.lstatSync(dir).isDirectory(), 'Expected a real directory');
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name);
      const stat = fs.lstatSync(file);
      if (stat.isDirectory()) visit(file);
      else {
        assert(stat.isFile() && stat.size < 16000000, 'Unexpected entry in runtime');
        result[path.relative(root, file)] = createHash('sha256')
          .update(fs.readFileSync(file))
          .digest('hex');
      }
    }
  }
  visit(root);
  return result;
}

function main() {
  const [digest, source, nodeSource] = process.argv.slice(2);
  assert(['codex', 'system', 'portable-cache', 'portable-download'].includes(nodeSource));
  assert(/^[a-f0-9]{64}$/.test(digest) && ['cache', 'download'].includes(source));
  const { version } = JSON.parse(fs.readFileSync(path.join(__dirname, 'release.json')));
  const root = path.dirname(__dirname);
  const staged = path.join(__dirname, 'runtime');
  const current = path.join(root, digest);
  const expected = inventory(staged);
  if (!fs.lstatSync(current, { throwIfNoEntry: false })) {
    try {
      fs.renameSync(staged, current);
    } catch (e) {
      // A concurrent cold start can win the rename. Always verify the winner.
      if (!['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES'].includes(e.code) || !fs.existsSync(current)) throw e;
    }
  }
  try {
    assert.deepEqual(inventory(current), expected);
  } catch {
    throw Error(
      'Runtime cache mismatch. No cached script executed. Keep the directory for review: ' + current,
    );
  }
  const entry = fs.realpathSync(path.join(current, 'scripts', 'atelier.cjs'));
  const doctor = JSON.parse(
    execFileSync(process.execPath, [entry, 'doctor'], {
      encoding: 'utf8',
      timeout: 60000,
      windowsHide: true,
      stdio: 'pipe',
    }),
  );
  assert(
    doctor.ok &&
      doctor.version === version &&
      doctor.entry === entry &&
      doctor.scopeAudit &&
      doctor.exactStyles &&
      doctor.chinese &&
      doctor.render === 'offline',
    'Runtime self-test failed',
  );
  return { ...doctor, source, nodeSource, sha256: digest };
}

try {
  console.log(JSON.stringify(main()));
} catch (e) {
  console.error(JSON.stringify({ ok: false, error: e.message }));
  process.exitCode = 1;
}
