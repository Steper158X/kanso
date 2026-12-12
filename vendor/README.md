# Vendored packages

nsh has no NPM, so these are copied as-is from StepUnder's `node_modules` (ESM builds).
Do not edit them; to update, copy a newer build over and keep the license files.

| Folder | Package | Version | License | Used for |
|---|---|---|---|---|
| `wanakana/` | `wanakana` (`esm/index.js`) | 5.3.1 | MIT | kana → romaji |
| `pinyin-pro/` | `pinyin-pro` (`dist/esm`) | 3.29.5 | MIT | Chinese → pinyin |

Japanese words come from `src/lib/japanese-tokenizer.ts`, a port of kuromoji's search, and `assets/japanese/dictionary.bin.gz`,
its IPADIC. `scripts/build-japanese-dictionary.mjs` packs that file from the npm package `@patdx/kuromoji` 1.0.4 (Apache-2.0)
and checks that both give the same words.
`pinyin-pro/index.d.mts` is ours: it points TypeScript at the package's `types/`.
