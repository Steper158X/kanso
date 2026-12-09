# Vendored packages

nsh has no NPM, so these are copied as-is from StepUnder's `node_modules` (ESM builds).
Do not edit them; to update, copy a newer build over and keep the license files.

| Folder | Package | Version | License | Used for |
|---|---|---|---|---|
| `kuromoji/` | `@patdx/kuromoji` (`build/index.mjs`) | 1.0.4 | Apache-2.0 | Japanese tokenizer (readings of kanji) |
| `wanakana/` | `wanakana` (`esm/index.js`) | 5.3.1 | MIT | kana → romaji |
| `pinyin-pro/` | `pinyin-pro` (`dist/esm`) | 3.29.5 | MIT | Chinese → pinyin |

kuromoji's dictionary (~17 MB gzip) is in `assets/kuromoji-dict/`, loaded by `src/lib/romanizers.ts`.
`pinyin-pro/index.d.mts` is ours: it points TypeScript at the package's `types/`.
