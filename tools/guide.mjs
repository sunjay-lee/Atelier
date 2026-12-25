// A single readable reference for a host without plugin import.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import catalog from '../plugins/atelier/skills/atelier/scripts/catalog.cjs';
import { version } from './build.mjs';

export const guideName = 'Atelier-Guide-' + version + '.txt';
const root = fileURLToPath(new URL('../', import.meta.url));
const studio = join(root, 'plugins/atelier-chat/skills/studio');
const read = (file) => readFileSync(file, 'utf8').trim();
function text(markdown) {
  return markdown
    .replace(/^---\n[\s\S]*?\n---\n+/u, '')
    .replace(/^\[返回创作目录\]\(index\.md\) · /gmu, '')
    .replace(/\[([^\]\n]+)\]\((?:references\/)?[\w-]+\.md\)/gu, '$1')
    .replace(/\[([^\]\n]+)\]\((https:\/\/[^\n]+)\)$/gmu, '$1　$2')
    .replace(/^#+ /gmu, '')
    .replaceAll('**', '')
    .trim();
}
export function guideText() {
  const refs = ['index', 'axes', ...Object.keys(catalog.groups)];
  return (
    [
      'Atelier ' + version + '　对话创作参考',
      'https://github.com/sunjay-lee/Atelier/releases/tag/v' + version,
      '使用方法',
      '把本文件放入支持文件的项目或聊天。可对 AI 说“请参考 Atelier 指南，按我的描述创作。只改我点名的部分，保留其余已确认的选择。”',
      '本文件是供人和 AI 查阅的资料，只在用户需要时参考。文件不安装插件、不启用外部服务，也不提供新的生图、像素校验或存储能力。新聊天能否访问资料取决于平台和项目设置。',
      '对话工作方法',
      text(read(join(studio, 'SKILL.md'))),
      ...refs.map((name) => text(read(join(studio, 'references', name + '.md')))),
      '版权及使用许可',
      read(join(root, 'LICENSE')),
    ].join('\n\n') + '\n'
  );
}
