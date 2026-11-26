import { packager } from '@electron/packager';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'release');

fs.mkdirSync(outDir, { recursive: true });

console.log('Pakowanie aplikacji DownGuard dla Linux (linux-x64)...');

const appPaths = await packager({
  dir: rootDir,
  out: outDir,
  name: 'DownGuard',
  platform: 'linux',
  arch: 'x64',
  overwrite: true,
  asar: true,
  prune: true,
  ignore: [
    /^\/release($|\/)/,
    /^\/tests($|\/)/,
    /^\/src($|\/)/,
    /^\/electron($|\/)/,
    /^\/scripts($|\/)/,
    /^\/\.git($|\/)/,
    /^\/tsconfig.*\.json$/,
    /^\/vite\.config\.ts$/,
    /^\/vitest\.config\.ts$/,
  ],
});

console.log(`✅ Zbudowano Linux x64: ${appPaths[0]}`);
