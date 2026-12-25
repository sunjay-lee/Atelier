# Third-party notices

[MITNC-1.0](LICENSE) covers the original Atelier material. Each third-party component retains its own license. The distribution includes the applicable notices and license texts under [scripts/vendor](plugins/atelier/skills/atelier/scripts/vendor/). The Chat-only plugin contains no runtime binaries or fonts.

| Component | Source and modifications | Terms |
| --- | --- | --- |
| @resvg/resvg-wasm 2.6.2 | [Corresponding source and build scripts](https://github.com/yisibl/resvg-js/tree/9ca058462ac529120c8cc84ddcd6fef644cc5406). Unmodified `index.js` named `resvg.cjs`, and `index_bg.wasm` from the [published package](https://www.npmjs.com/package/@resvg/resvg-wasm/v/2.6.2). | [Mozilla Public License 2.0](plugins/atelier/skills/atelier/scripts/vendor/MPL-2.0) |
| @jsquash/webp 1.5.0 | [Source](https://github.com/jamsinclair/jSquash/tree/8bcd212da8c2be7c9c223e8f222eb3d9574a713b). Only the unmodified WebP decoder JS and WASM are included. `webp_dec.js` is named `webp.mjs`. | [Apache License 2.0](plugins/atelier/skills/atelier/scripts/vendor/Apache-2.0) and [libwebp notice](plugins/atelier/skills/atelier/scripts/vendor/libwebp-COPYING.txt) |
| Atelier Sans Regular and Bold, Atelier Serif Regular | Subsets of [Noto CJK](https://github.com/notofonts/noto-cjk), SC face of Sans 2.004 and Serif 2.003. Hinting and unneeded glyphs removed, families renamed. | [SIL Open Font License 1.1](plugins/atelier/skills/atelier/scripts/vendor/OFL-1.1) |

See [NOTICE.txt](plugins/atelier/skills/atelier/scripts/vendor/NOTICE.txt) for copyright holders. Development-only dependencies and their licenses are in [package-lock.json](package-lock.json). The art references link to collection records or exhibitions. No referenced museum image is distributed in the plugin. The software license does not grant rights in external artworks, submitted material or model services.
