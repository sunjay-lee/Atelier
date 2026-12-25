import catalog from '../plugins/atelier/skills/atelier/scripts/catalog.cjs';
import { python } from './python.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import { readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyList } from '../plugins/atelier/skills/atelier/scripts/install.cjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
export const { version } = read(join(root, 'package.json'));
export const packages = {
  skill: 'Atelier-Skill-' + version + '.zip',
  plugin: 'Atelier-Plugin-' + version + '.zip',
  chat: 'Atelier-Chat-' + version + '.zip',
};
const common = ['LICENSE', 'assets/atelier.png', 'plugin.json'];
const runtime = 'skills/atelier/';
export function build(kind, dest) {
  if (!Object.hasOwn(packages, kind)) throw new Error('Choose skill, plugin or chat');
  const archive = resolve(dest || join(root, 'dist', packages[kind]));
  const folder = join(root, 'plugins', kind === 'chat' ? 'atelier-chat' : 'atelier');
  const skill = join(folder, runtime);
  const source = kind === 'skill' ? skill : folder;
  const manifest = read(join(folder, 'plugin.json'));
  if (manifest.version !== version || manifest.license !== 'LicenseRef-MITNC-1.0')
    throw new Error('Manifest mismatch');
  const license = readFileSync(join(root, 'LICENSE'));
  for (const dir of [folder, ...(kind === 'chat' ? [] : [skill])]) {
    if (!readFileSync(join(dir, 'LICENSE')).equals(license)) throw new Error('License mismatch');
  }
  if (kind !== 'chat') {
    const check = JSON.parse(
      execFileSync(process.execPath, [join(skill, 'scripts/atelier.cjs'), 'doctor'], { encoding: 'utf8' }),
    );
    if (!check.ok || check.version !== version) throw new Error('Runtime version or self-test failed');
  }
  const members = {
    skill: [...copyList],
    plugin: [...common, ...copyList.map((f) => runtime + f)],
    chat: [
      ...common,
      'skills/studio/SKILL.md',
      'skills/studio/agents/openai.yaml',
      ...[...Object.keys(catalog.groups), 'axes', 'index'].map(
        (name) => 'skills/studio/references/' + name + '.md',
      ),
    ],
  }[kind];
  execFileSync(python, [join(root, 'tools', 'pack.py'), kind, source, archive, ...members.sort()], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  return {
    archive,
    version,
    count: members.length - (kind === 'plugin' ? 1 : 0),
    bytes: statSync(archive).size,
    sha256: createHash('sha256').update(readFileSync(archive)).digest('hex'),
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  console.log(JSON.stringify(build(process.argv[2], process.argv[3])));
