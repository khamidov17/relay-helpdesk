import { build } from 'esbuild';
import { mkdir, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const directory = fileURLToPath(new URL('./', import.meta.url));
const file = (name) => fileURLToPath(new URL(name, import.meta.url));
await mkdir(file('./dist/'), { recursive: true });
await build({
  absWorkingDir: directory,
  entryPoints: ['main.tsx'],
  outfile: 'dist/app.js',
  bundle: true,
  minify: true,
  nodePaths: [file('./node_modules')],
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  legalComments: 'eof',
  alias: { '@/lib/live/client': file('./live.ts') },
  define: { 'process.env.NODE_ENV': '"production"' },
});
await copyFile(file('./index.html'), file('./dist/index.html'));
