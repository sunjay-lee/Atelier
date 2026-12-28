import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { copyList } from '../plugins/atelier/skills/atelier/scripts/install.cjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = realpathSync(join(root, 'plugins/atelier/skills/atelier'));
const { version, engines, description, license, repository } = JSON.parse(
  readFileSync(join(root, 'package.json')),
);
const bin = 'scripts/atelier.cjs';

function pack(cwd, tmp) {
  // No registry I/O, lifecycle hooks, or inherited package-selection settings.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !/^npm_|^node_auth_token$/i.test(k)),
  );
  env.npm_config_cache = join(tmp, 'cache');
  env.npm_config_userconfig = join(tmp, 'empty.npmrc');
  const args = ['pack', '--ignore-scripts', '--offline', '--no-update-notifier', '--json'];
  // npm.cmd is a shell script. Use npm's JS entry directly on Windows.
  const npm =
    process.env.npm_execpath ||
    (process.platform === 'win32'
      ? join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')
      : null);
  const raw = execFileSync(npm ? process.execPath : 'npm', npm ? [npm, ...args] : args, {
    cwd,
    env,
    encoding: 'utf8',
    windowsHide: true,
  });
  return JSON.parse(raw)[0];
}

export function buildNpm({ scope, outDir = join(root, 'dist') } = {}) {
  if (scope !== undefined && !/^@?[a-z0-9][a-z0-9._-]*$/.test(scope))
    throw Error('请用 --scope @your-scope 指定小写 npm 用户名或组织名');
  const name = (scope ? '@' + scope.replace(/^@/, '') + '/' : '') + 'atelier-runtime';
  assert(name.length <= 214, 'npm 包名过长');
  const manifest = {
    name,
    version,
    description,
    license,
    repository,
    engines,
    private: !scope,
    bin: { atelier: bin },
  };
  const tmp = mkdtempSync(join(tmpdir(), 'atelier-npm-'));
  const stage = join(tmp, 'runtime');
  const expected = [];
  try {
    function add(rel, bytes) {
      const file = join(stage, rel);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, bytes, { flag: 'wx', mode: rel === bin ? 0o755 : 0o644 });
      expected.push(rel);
    }
    for (const rel of copyList) {
      if (rel === 'scripts/install.cjs') continue;
      const file = join(source, rel);
      assert.equal(realpathSync(file), file, '不打包符号链接');
      add(rel, readFileSync(file));
    }
    add('package.json', JSON.stringify(manifest, null, 2) + '\n');
    add(
      'README.md',
      [
        '# ' + name,
        description,
        'Run `atelier doctor` to verify the local renderer, then `atelier help` for CLI usage.',
        'Image generation requires a host image tool. Installation does not register a skill or start a service.',
        '[Workflow](references/workflow.md) · [License](LICENSE) · [Notices](THIRD_PARTY_NOTICES.md)\n',
      ].join('\n\n'),
    );
    add(
      'THIRD_PARTY_NOTICES.md',
      readFileSync(join(root, 'THIRD_PARTY_NOTICES.md'), 'utf8')
        .replaceAll('](plugins/atelier/skills/atelier/', '](')
        .replace('[package-lock.json](package-lock.json)', 'the source repository’s package-lock.json'),
    );
    const result = pack(stage, tmp);
    assert.equal(result.name, name);
    assert.equal(result.version, version);
    assert.deepEqual(result.files.map((f) => f.path).sort(), expected.sort());
    const filename = name.replace(/^@/, '').replace('/', '-') + '-' + version + '.tgz';
    assert.equal(result.filename, filename);
    const bytes = readFileSync(join(stage, filename));
    const archive = resolve(outDir, filename);
    mkdirSync(dirname(archive), { recursive: true });
    if (!existsSync(archive)) writeFileSync(archive, bytes, { flag: 'wx' });
    else if (!readFileSync(archive).equals(bytes)) throw Error('同名包内容不同，请另选 --out-dir');
    return {
      archive,
      name,
      version,
      count: expected.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { scope: { type: 'string' }, 'out-dir': { type: 'string' } } });
  console.log(JSON.stringify(buildNpm({ scope: values.scope, outDir: values['out-dir'] }), null, 2));
}
