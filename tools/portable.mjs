// The archived runtime deliberately has no skill text so its commit can be
// pinned into SKILL.md in a separate, non-circular publishing step.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { version } from './build.mjs';
import { python } from './python.mjs';
import { copyList } from '../plugins/atelier/skills/atelier/scripts/install.cjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const plugin = join(root, 'plugins/atelier');
const skill = join(plugin, 'skills/atelier');
const doc = join(skill, 'SKILL.md');
const src = join(root, 'tools/portable');
const text = (p) => readFileSync(p, 'utf8');
const digest = (b) => createHash('sha256').update(b).digest('hex');
const runtimeName = 'Atelier-Runtime-' + version + '.tar.gz';
const rel = 'releases/v' + version + '/' + runtimeName;
export const archived = join(root, rel);
// A metadata-only account release can reuse the exact same signed-off runtime.
export const accountVersion = JSON.parse(text(join(root, 'package.json'))).atelierAccountVersion ?? version;
export const accountName = 'Atelier-Account-' + accountVersion + '.zip';
const stamp = '<!-- atelier-bootstrap -->';

function bundle(make, dest, releaseVersion = version) {
  const scratch = mkdtempSync(join(tmpdir(), 'atelier-release-'));
  try {
    const file = join(scratch, 'output');
    make(file, scratch);
    const data = readFileSync(file);
    mkdirSync(dirname(dest), { recursive: true });
    if (!existsSync(dest)) writeFileSync(dest, data, { flag: 'wx' });
    else if (!readFileSync(dest).equals(data))
      throw Error('Keep existing artifact; choose another output path: ' + dest);
    return { archive: dest, version: releaseVersion, bytes: data.length, sha256: digest(data) };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

export function runtime(dest = join(root, 'dist', runtimeName)) {
  return bundle((file, tmp) => {
    const files = {};
    for (const key of copyList) {
      if (['scripts/install.cjs', 'SKILL.md', 'agents/openai.yaml'].includes(key)) continue;
      files['runtime/' + key] = join(skill, key);
    }
    for (const key of ['start.cjs', 'ensure-node.sh', 'ensure-node.ps1']) files[key] = join(src, key);
    files['release.json'] = join(tmp, 'release.json');
    writeFileSync(files['release.json'], JSON.stringify({ version }));
    const notices = join(tmp, 'THIRD_PARTY_NOTICES.md');
    writeFileSync(
      notices,
      text(join(root, 'THIRD_PARTY_NOTICES.md'))
        .replaceAll('](plugins/atelier/skills/atelier/', '](')
        .replace('[package-lock.json](package-lock.json)', 'the source package lockfile'),
    );
    files['runtime/THIRD_PARTY_NOTICES.md'] = notices;
    execFileSync(python, [join(src, 'archive.py'), file], { input: JSON.stringify(files) });
  }, dest);
}

export function instructions(ref, hash) {
  if (!/^[0-9a-f]{40}$/.test(ref) || !/^[0-9a-f]{64}$/.test(hash))
    throw Error('Expected a fixed commit and SHA256');
  const url = 'https://raw.githubusercontent.com/sunjay-lee/Atelier/' + ref + '/' + rel;
  function snippet(ext) {
    // The inline launchers are plain command lists (no multiline literals).
    // Keep review comments and indentation in the source, outside the skill budget.
    const data = text(join(src, 'boot.' + ext))
      .split('\n')
      .map((line) => line.trimStart())
      .filter((line) => !line.startsWith('#'))
      .join('\n')
      .replaceAll('%%URL%%', url)
      .replaceAll('%%SHA256%%', hash)
      .replaceAll('%%VERSION%%', version);
    return ['```' + (ext === 'sh' ? 'sh' : 'powershell'), data.trimEnd(), '```'].join('\n');
  }
  return [
    stamp,
    'Linux、WSL 和 Linux 云端用 sh。',
    snippet('sh'),
    'Windows 本机用 PowerShell。',
    snippet('ps1'),
    stamp,
  ].join('\n\n');
}

export function pin(ref) {
  const parts = text(doc).split(stamp);
  if (parts.length !== 3) throw Error('Missing bootstrap markers');
  const hash = digest(readFileSync(archived));
  writeFileSync(doc, parts[0] + instructions(ref, hash) + parts[2]);
  return { ref, sha256: hash, version };
}

export function checkPin() {
  const skillDoc = text(doc);
  const ref = /raw\.githubusercontent\.com\/sunjay-lee\/Atelier\/([a-f0-9]{40})\//.exec(skillDoc)?.[1];
  const hash = digest(readFileSync(archived));
  if (!skillDoc.includes(instructions(ref, hash)))
    throw Error('Stale launch instructions, check the committed release');
  return { ref, sha256: hash };
}

export function account(dest = join(root, 'dist', accountName)) {
  checkPin();
  return bundle(
    (file, tmp) => {
      // Account distribution needs no script, installer, local hook or server.
      const list = [
        'plugin.json',
        'LICENSE',
        'assets/atelier.png',
        ...copyList
          .filter((f) => f === 'SKILL.md' || f.startsWith('references/') || f === 'agents/openai.yaml')
          .map((f) => 'skills/atelier/' + f),
      ];
      const stage = join(tmp, 'plugin');
      for (const key of list) {
        const to = join(stage, key);
        mkdirSync(dirname(to), { recursive: true });
        let contents = readFileSync(join(plugin, key));
        if (key === 'plugin.json') {
          const manifest = JSON.parse(contents);
          manifest.version = accountVersion;
          contents = JSON.stringify(manifest, null, 2) + '\n';
        }
        writeFileSync(to, contents, { flag: 'wx' });
      }
      execFileSync(python, [join(root, 'tools/pack.py'), 'account', stage, file, ...list.sort()]);
    },
    dest,
    accountVersion,
  );
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , task, arg] = process.argv;
  if (!['account', 'pin', 'runtime', 'checkPin'].includes(task))
    throw Error('Expected runtime, pin COMMIT, checkPin or account');
  const result = { account, pin, runtime, checkPin }[task](arg);
  console.log(JSON.stringify(result, null, 2));
}
