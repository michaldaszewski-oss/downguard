import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'release');

const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const version = pkg.version;
const tag = `v${version}`;
const repo = process.env.DOWNGUARD_GITHUB_REPO || 'michaldaszewski-oss/downguard';

fs.mkdirSync(outDir, { recursive: true });

function extractReleaseNotes(changelogPath, targetVersion) {
  if (!fs.existsSync(changelogPath)) return `Wydanie DownGuard ${tag}`;
  const md = fs.readFileSync(changelogPath, 'utf8');
  const escaped = targetVersion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^##\\s+\\[?v?${escaped}\\]?[^\\n]*\\r?\\n([\\s\\S]*?)(?=\\r?\\n##\\s+|(?![\\s\\S]))`, 'm');
  const match = re.exec(md);
  return match ? match[1].trim() : `Wydanie DownGuard ${tag}`;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

console.log(`Pakowanie przenośnej aplikacji DownGuard ${tag} dla Windows (win32-x64)...`);

const appPaths = await packager({
  dir: rootDir,
  out: outDir,
  name: 'DownGuard',
  platform: 'win32',
  arch: 'x64',
  overwrite: true,
  asar: true,
  prune: true,
  appVersion: version,
  buildVersion: version,
  ignore: [
    /^\/release($|\/)/,
    /^\/tests($|\/)/,
    /^\/src($|\/)/,
    /^\/electron($|\/)/,
    /^\/scripts($|\/)/,
    /^\/updater-native($|\/)/,
    /^\/\.git($|\/)/,
    /^\/\.github($|\/)/,
    /^\/tsconfig.*\.json$/,
    /^\/vite\.config\.ts$/,
    /^\/vitest\.config\.ts$/,
  ],
});

const builtDir = appPaths[0];
const exePath = path.join(builtDir, 'DownGuard.exe');
if (!fs.existsSync(exePath)) {
  throw new Error(`Nie znaleziono pliku wykonywalnego: ${exePath}`);
}

// Compile standalone native Windows 64-bit updater (DownGuardUpdater.exe) right beside DownGuard.exe
const updaterSrcDir = path.join(rootDir, 'updater-native');
const updaterExePath = path.join(builtDir, 'DownGuardUpdater.exe');
console.log('Kompilowanie osobnego procesu aktualizatora DownGuardUpdater.exe (Go win32-x64)...');
execFileSync(
  'go',
  ['build', '-trimpath', '-ldflags=-s -w', '-o', updaterExePath, '.'],
  {
    cwd: updaterSrcDir,
    env: { ...process.env, GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' },
    stdio: 'inherit',
  },
);
if (!fs.existsSync(updaterExePath)) {
  throw new Error(`Nie udało się skompilować ${updaterExePath}`);
}
const updaterSizeMb = (fs.statSync(updaterExePath).size / (1024 * 1024)).toFixed(1);
console.log(`✅ Zbudowano natywny aktualizator: ${updaterExePath} (${updaterSizeMb} MB)`);

const zipPath = path.join(outDir, 'DownGuard-win32-x64.zip');
if (fs.existsSync(zipPath)) {
  fs.rmSync(zipPath);
}
execFileSync('zip', ['-rq', zipPath, path.basename(builtDir)], { cwd: outDir });

const sourceZipPath = path.join(outDir, 'DownGuard-source.zip');
if (fs.existsSync(sourceZipPath)) {
  fs.rmSync(sourceZipPath);
}
execFileSync(
  'zip',
  ['-rq', sourceZipPath, '.', '-x', 'node_modules/*', 'release/*', 'dist/*', 'dist-electron/*', '.git/*'],
  { cwd: rootDir },
);

const winZipSize = fs.statSync(zipPath).size;
const winZipSha256 = sha256File(zipPath);
const sourceZipSha256 = sha256File(sourceZipPath);
const notes = extractReleaseNotes(path.join(rootDir, 'CHANGELOG.md'), version);

// Generate latest.json update manifest for GitHub Releases auto-updater
const latestManifest = {
  version,
  tag,
  publishedAt: new Date().toISOString(),
  repo,
  releaseUrl: `https://github.com/${repo}/releases/tag/${tag}`,
  notes,
  assets: {
    'win32-x64': {
      fileName: 'DownGuard-win32-x64.zip',
      downloadUrl: `https://github.com/${repo}/releases/download/${tag}/DownGuard-win32-x64.zip`,
      sha256: winZipSha256,
      size: winZipSize,
    },
  },
};

const latestJsonPath = path.join(outDir, 'latest.json');
fs.writeFileSync(latestJsonPath, JSON.stringify(latestManifest, null, 2) + '\n', 'utf8');

const checksumsPath = path.join(outDir, 'SHA256SUMS.txt');
fs.writeFileSync(
  checksumsPath,
  `${winZipSha256}  DownGuard-win32-x64.zip\n${sourceZipSha256}  DownGuard-source.zip\n`,
  'utf8',
);

const exeSizeMb = (fs.statSync(exePath).size / (1024 * 1024)).toFixed(1);
const zipSizeMb = (winZipSize / (1024 * 1024)).toFixed(1);

console.log(`✅ Zbudowano Windows x64: ${exePath} (${exeSizeMb} MB)`);
console.log(`✅ Archiwum przenośne ZIP: ${zipPath} (${zipSizeMb} MB, SHA-256: ${winZipSha256.slice(0, 16)}...)`);
console.log(`✅ Manifest auto-aktualizacji: ${latestJsonPath}`);
console.log(`✅ Sumy kontrolne: ${checksumsPath}`);

if (process.env.SKIP_GDRIVE_SYNC !== '1') {
  console.log('Synchronizacja automatyczna z Google Drive (AI APPS/DownGuard)...');
  execFileSync('node', [path.join(__dirname, 'sync-gdrive.mjs')], { cwd: rootDir, stdio: 'inherit' });
}
