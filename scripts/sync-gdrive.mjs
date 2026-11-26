import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const releaseDir = path.join(rootDir, 'release');

const PARENT_FOLDER_ID = process.env.DOWNGUARD_GDRIVE_PARENT_ID || '1w7mm_2Jn9AfLsgaz6mVsDWN_idZSqZPY';
const PROJECT_FOLDER_NAME = process.env.DOWNGUARD_GDRIVE_FOLDER_NAME || 'DownGuard';

function runGdrive(args) {
  return execFileSync('gdrive', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function runGdriveJson(args) {
  const raw = runGdrive([...args, '--json']);
  return raw ? JSON.parse(raw) : null;
}

function extractIdFromText(output) {
  try {
    const parsed = JSON.parse(output);
    if (parsed && parsed.id) return parsed.id;
  } catch {
    // Plain text output from mutate commands, e.g. "(ID: 1abc...)"
  }
  const m = output.match(/ID:\s*([A-Za-z0-9_-]+)/i);
  return m ? m[1] : null;
}

fs.mkdirSync(releaseDir, { recursive: true });

// Always refresh clean source archive before syncing
const sourceZipPath = path.join(releaseDir, 'DownGuard-source.zip');
if (fs.existsSync(sourceZipPath)) {
  fs.rmSync(sourceZipPath);
}
execFileSync(
  'zip',
  ['-rq', sourceZipPath, '.', '-x', 'node_modules/*', 'release/*', 'dist/*', 'dist-electron/*', '.git/*'],
  { cwd: rootDir },
);

// 1. Find or create DownGuard subfolder inside AI APPS/
const parentItems = runGdriveJson(['readonly', 'ls', PARENT_FOLDER_ID]) || [];
let projectFolder = parentItems.find(
  (item) =>
    item.name === PROJECT_FOLDER_NAME &&
    item.mimeType === 'application/vnd.google-apps.folder',
);

let folderId = projectFolder?.id || null;
if (!folderId) {
  console.log(`Tworzenie folderu "${PROJECT_FOLDER_NAME}" w Google Drive (AI APPS/)...`);
  const out = runGdrive(['mutate', 'mkdir', PROJECT_FOLDER_NAME, '--parent', PARENT_FOLDER_ID]);
  console.log(out);
  folderId = extractIdFromText(out);
  if (!folderId) {
    const refreshed = runGdriveJson(['readonly', 'ls', PARENT_FOLDER_ID]) || [];
    folderId = refreshed.find((i) => i.name === PROJECT_FOLDER_NAME)?.id || null;
  }
}

if (!folderId) {
  throw new Error('Nie udało się odczytać ID folderu docelowego na Google Drive.');
}

const folderUrl = `https://drive.google.com/drive/folders/${folderId}`;
console.log(`Folder docelowy: ${folderUrl}`);

// 2. Check existing files so subsequent runs update in place (preserving file IDs & links)
const existingFiles = runGdriveJson(['readonly', 'ls', folderId]) || [];

const filesToSync = [
  {
    localPath: path.join(releaseDir, 'DownGuard-win32-x64.zip'),
    name: 'DownGuard-win32-x64.zip',
    mimeType: 'application/zip',
  },
  {
    localPath: sourceZipPath,
    name: 'DownGuard-source.zip',
    mimeType: 'application/zip',
  },
  {
    localPath: path.join(releaseDir, 'latest.json'),
    name: 'latest.json',
    mimeType: 'application/json',
  },
  {
    localPath: path.join(releaseDir, 'SHA256SUMS.txt'),
    name: 'SHA256SUMS.txt',
    mimeType: 'text/plain',
  },
  {
    localPath: path.join(rootDir, 'CHANGELOG.md'),
    name: 'CHANGELOG.md',
    mimeType: 'text/markdown',
  },
  {
    localPath: path.join(rootDir, 'README.md'),
    name: 'README.md',
    mimeType: 'text/markdown',
  },
].filter((f) => fs.existsSync(f.localPath));

for (const file of filesToSync) {
  const existing = existingFiles.find((item) => item.name === file.name);
  const sizeMb = (fs.statSync(file.localPath).size / (1024 * 1024)).toFixed(2);

  if (existing) {
    console.log(`Aktualizuję w miejscu: ${file.name} (${sizeMb} MB)...`);
    const out = runGdrive(['mutate', 'update', existing.id, file.localPath, '--mime-type', file.mimeType]);
    if (out) console.log(out);
  } else {
    console.log(`Wysyłam nowy plik: ${file.name} (${sizeMb} MB)...`);
    const out = runGdrive([
      'mutate',
      'upload',
      file.localPath,
      '--parent',
      folderId,
      '--mime-type',
      file.mimeType,
    ]);
    if (out) console.log(out);
  }
}

// 3. Re-read folder listing via readonly --json to confirm exact uploaded files & sizes
const verifiedFiles = (runGdriveJson(['readonly', 'ls', folderId]) || []).map((f) => ({
  name: f.name,
  id: f.id,
  size: f.size,
  url: `https://drive.google.com/file/d/${f.id}/view`,
}));

console.log('SYNC_RESULT:' + JSON.stringify({ folderId, folderUrl, files: verifiedFiles }));
