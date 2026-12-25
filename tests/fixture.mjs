// A deterministic geometry and alpha calibration chart. No supplied artwork.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import O from '../plugins/atelier/skills/atelier/scripts/operations.cjs';
import R from '../plugins/atelier/skills/atelier/scripts/render.cjs';

export async function makeFixture(root) {
  await R.init();
  const dir = join(root, 'input');
  mkdirSync(dir);
  mkdirSync(join(root, 'logs'));
  const dark = '#1d1a19';
  const warm = '#e0381d';
  const ink = '#375890';
  const rect = (id, x, y, w, h, fill = ink, rotation = 0) => ({
    id,
    type: 'rect',
    x,
    y,
    w,
    h,
    fill,
    rotation,
  });
  const dot = (id, x, y, r, fill = dark) => ({ id, type: 'circle', x, y, r, fill });
  const text = (s, x, y) => ({ id: 'title', type: 'text', x, y, size: 174, fill: dark, text: s });
  // The registration tile has variable RGB values, a left-hand opening and
  // full opacity at the right probe. Include enough entropy to test large PNGs.
  const tile = R.blank(960, 600);
  let rng = 17;
  for (let y = 0; y < tile.h; y++)
    for (let x = 408; x < tile.w - 33; x++) {
      if (y < 30 || y > 561) continue;
      const idx = (y * tile.w + x) * 4;
      for (let k = 0; k < 3; k++) {
        rng = (Math.imul(1664525, rng) + 1013904223) >>> 0;
        tile.data[idx + k] = 32 + (rng >>> 25);
      }
      tile.data[idx + 3] = 255;
    }
  const png = R.toPNG(tile);
  writeFileSync(join(dir, 'tile.png'), png);
  const data = O.scene(
    {
      title: 'Calibration',
      width: 1024,
      height: 2048,
      paper: '#f6ecdb',
      boards: [
        {
          name: '甲板',
          layers: [
            rect('bar', 150, 1330, 56, 470, warm),
            dot('moon', 566, 578, 223),
            rect('test1', 730, 1380, 120, 82),
            rect('test2', 730, 1520, 120, 82),
            text('甲板', 500, 1830),
          ],
        },
        {
          name: '乙板',
          paper: warm,
          layers: [
            dot('orbit', 429, 581, 307),
            ...Array.from({ length: 5 }, (_, i) =>
              rect('line' + i, 490, 1010 + i * 125, 830, 41, '#e9d299'),
            ),
            {
              type: 'image',
              name: '人物测试层',
              id: 'figure',
              asset: 'figure01',
              x: 510,
              y: 571,
              w: 960,
              h: 600,
            },
            text('乙板', 500, 1850),
          ],
        },
        {
          name: '丙板',
          layers: [
            dot('anchor', 135, 1490, 81, ink),
            rect('key', 817, 1540, 60, 108, ink),
            text('丙板', 505, 1830),
            rect('tile1', 202, 1032, 98, 98, warm, -36),
            rect('tile2', 320, 1032, 95, 95, warm, 0),
            rect('tile3', 688, 1106, 107, 107, warm, 0),
            rect('tile4', 552, 716, 125, 125, warm, -15),
            rect('tile5', 708, 496, 138, 138, warm),
            rect('tile6', 874, 220, 190, 190, warm, 35),
          ],
        },
      ],
    },
    { figure01: R.dataUrl(png) },
  );
  data.index = 2;
  const json = JSON.stringify(data);
  writeFileSync(join(dir, 'seed.json'), json);
  writeFileSync(
    join(dir, 'legacy.html'),
    '<script type="application/json" id="seed">' + json + '</script>',
  );
}
