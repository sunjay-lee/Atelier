import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyList } from '../plugins/atelier/skills/atelier/scripts/install.cjs';
import { version } from './build.mjs';
import { python } from './python.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const read = (rel) => readFileSync(join(root, rel));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const name = 'atelier-local',
  pkg = 'plugins/' + name + '/',
  skill = pkg + 'skills/' + name + '/';
const src = 'plugins/atelier/',
  orig = src + 'skills/atelier/';
const json = (data) => JSON.stringify(data, null, 2) + '\n';

export function buildLocal(file) {
  const work = mkdtempSync(join(tmpdir(), 'atelier-local-build-'));
  const archive = resolve(file || join(root, 'dist', 'Atelier-Local-' + version + '.zip'));
  try {
    const files = {};
    function add(rel, bytes) {
      const target = join(work, rel);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, bytes, { flag: 'wx' });
      if (rel.startsWith(skill)) files[rel.slice(skill.length)] = sha(bytes);
    }
    for (const rel of copyList) {
      if (rel === 'scripts/install.cjs') continue;
      let bytes = read(orig + rel);
      if (rel === 'SKILL.md') bytes = bytes.toString().replace(/^name: atelier$/m, 'name: ' + name);
      if (rel === 'agents/openai.yaml')
        bytes = bytes.toString().replace(/^(  display_name: ).+$/m, '$1"Atelier Local · 本机图像创作"');
      add(skill + rel, bytes);
    }
    const manifest = JSON.parse(read(src + 'plugin.json'));
    manifest.name = name;
    const ui = manifest.extensions['com.openai'].interface;
    ui.displayName = 'Atelier Local';
    ui.shortDescription = '使用本机工具圈选、合成和恢复图片';
    ui.longDescription =
      '宿主负责生成和补绘。本机 Node.js 工具保留原件、管理版本、执行精确合成并核验像素。请先运行随包自检。';
    add(pkg + 'plugin.json', json(manifest));
    for (const rel of ['LICENSE', 'assets/atelier.png']) add(pkg + rel, read(src + rel));
    const market = JSON.parse(read('.agents/plugins/marketplace.json'));
    market.name = 'atelier-local-tools';
    market.interface.displayName = 'Atelier Local';
    market.plugins[0].name = name;
    market.plugins[0].source.path = './plugins/' + name;
    add('.agents/plugins/marketplace.json', json(market));
    add('runtime.json', json({ version, files }));
    for (const f of ['install.cjs', 'install-linux.sh', 'README.md', 'Install-Windows.cmd']) {
      const bytes = read('tools/local/' + f);
      add(f, f.endsWith('.cmd') ? bytes.toString().replace(/\r?\n/g, '\r\n') : bytes);
    }
    add('THIRD_PARTY_NOTICES.md', read('THIRD_PARTY_NOTICES.md'));
    execFileSync(process.execPath, [join(work, 'install.cjs'), '--portable'], { cwd: work });
    const packed = join(work, 'build.zip');
    execFileSync(python, [
      join(root, 'tools/pack.py'),
      'local',
      work,
      packed,
      ...Object.keys(files).map((f) => skill + f),
      pkg + 'plugin.json',
      pkg + 'LICENSE',
      pkg + 'assets/atelier.png',
      '.agents/plugins/marketplace.json',
      'runtime.json',
      'install.cjs',
      'install-linux.sh',
      'README.md',
      'Install-Windows.cmd',
      'THIRD_PARTY_NOTICES.md',
    ]);
    const data = readFileSync(packed);
    mkdirSync(dirname(archive), { recursive: true });
    if (!existsSync(archive)) writeFileSync(archive, data, { flag: 'wx' });
    else if (!readFileSync(archive).equals(data)) throw Error('已存在同名不同内容的包，请另存旧包后重试');
    return { archive, version, sha256: sha(data) };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  console.log(json(buildLocal(process.argv[2])));
