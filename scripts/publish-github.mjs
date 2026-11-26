import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const releaseDir = path.join(rootDir, 'release');

const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const version = pkg.version;
const tag = `v${version}`;
const repo = process.env.DOWNGUARD_GITHUB_REPO || 'michaldaszewski-oss/downguard';

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: opts.quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
}

function extractReleaseNotes(changelogPath, targetVersion) {
  if (!fs.existsSync(changelogPath)) return `Wydanie DownGuard ${tag}`;
  const md = fs.readFileSync(changelogPath, 'utf8');
  const escaped = targetVersion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^##\\s+\\[?v?${escaped}\\]?[^\\n]*\\r?\\n([\\s\\S]*?)(?=\\r?\\n##\\s+|(?![\\s\\S]))`, 'm');
  const match = re.exec(md);
  return match ? match[1].trim() : `Wydanie DownGuard ${tag}`;
}

const requiredAssets = [
  path.join(releaseDir, 'DownGuard-win32-x64.zip'),
  path.join(releaseDir, 'DownGuard-source.zip'),
  path.join(releaseDir, 'latest.json'),
  path.join(releaseDir, 'SHA256SUMS.txt'),
  path.join(rootDir, 'CHANGELOG.md'),
];

for (const asset of requiredAssets) {
  if (!fs.existsSync(asset)) {
    throw new Error(`Brak wymaganego pliku do publikacji: ${asset}. Uruchom najpierw npm run package:win.`);
  }
}

// Ensure git repo exists and has main branch + remote origin
if (!fs.existsSync(path.join(rootDir, '.git'))) {
  run('git', ['init', '-b', 'main']);
}

// Ensure git author is configured locally if not set globally
try {
  run('git', ['config', 'user.name'], { quiet: true });
} catch {
  run('git', ['config', 'user.name', 'michaldaszewski-oss']);
}
try {
  run('git', ['config', 'user.email'], { quiet: true });
} catch {
  run('git', ['config', 'user.email', 'michaldaszewski-oss@users.noreply.github.com']);
}

// Create public repository if it doesn't exist yet
let repoExists = true;
try {
  run('gh', ['repo', 'view', repo], { quiet: true });
} catch {
  repoExists = false;
}

if (!repoExists) {
  console.log(`Tworzenie publicznego repozytorium GitHub: ${repo}...`);
  run('gh', [
    'repo',
    'create',
    repo,
    '--public',
    '--description',
    'DownGuard — desktopowy monitor usług (Downdetector API, Statuspage, KSeF Latarnia, RSS, HTTP) z auto-aktualizacją i personalizacją layoutu.',
  ]);
}

const remoteUrl = `https://github.com/${repo}.git`;
let hasOrigin = false;
try {
  run('git', ['remote', 'get-url', 'origin'], { quiet: true });
  hasOrigin = true;
} catch {
  hasOrigin = false;
}

if (hasOrigin) {
  run('git', ['remote', 'set-url', 'origin', remoteUrl]);
} else {
  run('git', ['remote', 'add', 'origin', remoteUrl]);
}

// Stage & commit changes if any
run('git', ['add', '-A']);
const statusOut = run('git', ['status', '--porcelain'], { quiet: true }).trim();
if (statusOut.length > 0) {
  run('git', ['commit', '-m', `Release ${tag}`]);
}

// Force-update local tag to HEAD and push branch + tag
run('git', ['tag', '-f', tag]);
run('git', ['push', '-u', 'origin', 'main']);
run('git', ['push', '-f', 'origin', tag]);

// Write release notes to temp file
const notesFile = path.join(releaseDir, `release-notes-${tag}.md`);
const notesBody = [
  extractReleaseNotes(path.join(rootDir, 'CHANGELOG.md'), version),
  '',
  '---',
  '### Pliki wydania i automatyczna aktualizacja',
  '- `DownGuard-win32-x64.zip` — gotowa wersja przenośna dla Windows 64-bit (`DownGuard.exe`)',
  '- `latest.json` — manifest używany przez wbudowany mechanizm automatycznych aktualizacji',
  '- `SHA256SUMS.txt` — sumy kontrolne SHA-256 paczek',
  '- `CHANGELOG.md` — pełna historia zmian',
  '- `DownGuard-source.zip` — czysty kod źródłowy projektu',
].join('\n');
fs.writeFileSync(notesFile, notesBody, 'utf8');

// Create or update GitHub Release and upload assets
let releaseExists = true;
try {
  run('gh', ['release', 'view', tag, '--repo', repo], { quiet: true });
} catch {
  releaseExists = false;
}

if (releaseExists) {
  console.log(`Aktualizuję istniejące wydanie GitHub ${tag}...`);
  run('gh', [
    'release',
    'edit',
    tag,
    '--repo',
    repo,
    '--title',
    `DownGuard ${tag}`,
    '--notes-file',
    notesFile,
  ]);
  run('gh', ['release', 'upload', tag, ...requiredAssets, '--repo', repo, '--clobber']);
} else {
  console.log(`Tworzę nowe wydanie GitHub ${tag} i wysyłam pliki...`);
  run('gh', [
    'release',
    'create',
    tag,
    ...requiredAssets,
    '--repo',
    repo,
    '--title',
    `DownGuard ${tag}`,
    '--notes-file',
    notesFile,
  ]);
}

console.log(`✅ Opublikowano na GitHub: https://github.com/${repo}/releases/tag/${tag}`);
