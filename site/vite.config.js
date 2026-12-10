import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {
      name: 'include-font-licenses',
      generateBundle() {
        for (const font of ['manrope', 'noto-sans-thai']) {
          const license = import.meta.resolve('@fontsource-variable/' + font + '/LICENSE');
          this.emitFile({ type: 'asset', fileName: 'licenses/' + font + '.txt', source: readFileSync(new URL(license)) });
        }
      },
    },
  ],
  server: {
    fs: { allow: [path('./'), path('../assets/'), path('../docs/screenshots/')] },
  },
});
