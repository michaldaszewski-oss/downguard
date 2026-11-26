import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  compareSemver,
  generateWindowsUpdaterScript,
  parseChangelogMarkdown,
  UpdateManager,
} from '../../electron/core/updater';

const FAKE_ZIP_BYTES = Buffer.from('PK\x03\x04downguard-fake-zip-payload-v1.2.0');
const FAKE_ZIP_SHA256 = crypto.createHash('sha256').update(FAKE_ZIP_BYTES).digest('hex');

let server: http.Server;
let baseUrl: string;
let serveTamperedZip = false;
let tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'downguard-updater-test-'));
  tempDirs.push(dir);
  return dir;
}

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');

    if (url.pathname === '/latest.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          version: '1.2.0',
          tag: 'v1.2.0',
          publishedAt: '2026-12-01T10:00:00Z',
          repo: 'michaldaszewski-oss/downguard',
          releaseUrl: `${baseUrl}/releases/v1.2.0`,
          notes: '### Nowości\n- Automatyczna aktualizacja działa!\n- Nowe wykresy.',
          assets: {
            'win32-x64': {
              fileName: 'DownGuard-win32-x64.zip',
              downloadUrl: `${baseUrl}/download/DownGuard-win32-x64.zip`,
              sha256: FAKE_ZIP_SHA256,
              size: FAKE_ZIP_BYTES.length,
            },
          },
        }),
      );
      return;
    }

    if (url.pathname === '/releases') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify([
          {
            tag_name: 'v1.2.0',
            name: 'DownGuard v1.2.0',
            body: '### Nowości\n- Automatyczna aktualizacja działa!',
            published_at: '2026-12-01T10:00:00Z',
            html_url: `${baseUrl}/releases/v1.2.0`,
            draft: false,
          },
          {
            tag_name: 'v1.1.0',
            name: 'DownGuard v1.1.0',
            body: '### Nowości\n- Wyszukiwarka online i KSeF.',
            published_at: '2026-11-26T12:00:00Z',
            html_url: `${baseUrl}/releases/v1.1.0`,
            draft: false,
          },
        ]),
      );
      return;
    }

    if (url.pathname === '/download/DownGuard-win32-x64.zip') {
      const payload = serveTamperedZip ? Buffer.from('CORRUPTED-DATA') : FAKE_ZIP_BYTES;
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': String(payload.length),
      });
      res.end(payload);
      return;
    }

    res.writeHead(404);
    res.end('not found');
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterEach(() => {
  serveTamperedZip = false;
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('UpdateManager — semver, changelog, pobieranie z GitHub i weryfikacja SHA-256', () => {
  it('poprawnie porównuje wersje semver', () => {
    expect(compareSemver('1.2.0', '1.1.0')).toBe(1);
    expect(compareSemver('v1.1.0', '1.1.0')).toBe(0);
    expect(compareSemver('1.0.9', '1.1.0')).toBe(-1);
    expect(compareSemver('2.0.0', '1.99.99')).toBe(1);
  });

  it('parsuje prawdziwy plik CHANGELOG.md projektu do wpisów historii zmian', () => {
    const changelogPath = path.resolve(process.cwd(), 'CHANGELOG.md');
    const md = fs.readFileSync(changelogPath, 'utf8');
    const entries = parseChangelogMarkdown(md);

    expect(entries.length).toBeGreaterThanOrEqual(7);
    expect(entries[0].version).toBe('1.1.5');
    expect(entries[0].body).toContain('DownGuardUpdater.exe');
    expect(entries[1].version).toBe('1.1.4');
    expect(entries[1].body).toContain('Tylko darmowe API');
    expect(entries[2].version).toBe('1.1.3');
    expect(entries[2].body).toContain('Prosty Ping / HTTPS (curl)');
    expect(entries[3].version).toBe('1.1.2');
    expect(entries[4].version).toBe('1.1.1');
    expect(entries[5].version).toBe('1.1.0');
    expect(entries[6].version).toBe('1.0.0');
  });

  it('generuje bezpieczny skrypt PowerShell dla Windows (polskie ścieżki, procesy pomocnicze, ZipFile, robocopy, restart przy błędzie)', () => {
    const script = generateWindowsUpdaterScript({
      pid: 12345,
      zipPath: 'C:\\Users\\Michał\\AppData\\Local\\Temp\\DownGuard-win32-x64.zip',
      installDir: 'C:\\Users\\Michał\\Desktop\\DownGuard App',
      executablePath: 'C:\\Users\\Michał\\Desktop\\DownGuard App\\DownGuard.exe',
      stagingDir: 'C:\\Users\\Michał\\AppData\\Local\\Temp\\staging',
      logPath: 'C:\\Users\\Michał\\AppData\\Local\\Temp\\last-update.log',
    });

    expect(script).toContain('$targetPid = 12345');
    expect(script).toContain('Get-Process -Name $exeBaseName');
    expect(script).toContain('Unblock-File -Path $zipPath');
    expect(script).toContain('[System.IO.Compression.ZipFile]::ExtractToDirectory');
    expect(script).toContain('Expand-Archive -Path $zipPath');
    expect(script).toContain('& robocopy.exe $srcClean $dstClean /E /R:12 /W:1');
    expect(script).toContain('Copy-Item -Path (Join-Path $sourceRoot "*") -Destination $installDir');
    expect(script).toContain('UPDATE_FAILED:');
    expect(script).toContain('Start-Process -FilePath $exePath -WorkingDirectory $installDir');
  });

  it('wykrywa w last-update.log błąd z poprzedniej próby aktualizacji i pokazuje go w statusie', () => {
    const tempBase = makeTempDir();
    fs.writeFileSync(
      path.join(tempBase, 'last-update.log'),
      '2026-11-26 12:00:00 START update\n2026-11-26 12:00:05 UPDATE_FAILED: Brak uprawnień do zapisu\n',
      'utf8',
    );
    const mgr = new UpdateManager(
      {
        repo: 'michaldaszewski-oss/downguard',
        autoCheck: false,
        autoDownload: false,
        autoInstall: false,
        checkIntervalHours: 4,
      },
      {
        currentVersion: '1.1.2',
        changelogPath: path.resolve(process.cwd(), 'CHANGELOG.md'),
        isPackaged: true,
        installDir: tempBase,
        executablePath: path.join(tempBase, 'DownGuard.exe'),
        tempBaseDir: tempBase,
      },
    );

    const status = mgr.getStatus();
    expect(status.error).toContain('Brak uprawnień do zapisu');
    expect(status.error).toContain('last-update.log');
  });

  it('wykrywa nowszą wersję z latest.json, automatycznie pobiera paczkę i weryfikuje SHA-256', async () => {
    const tempBase = makeTempDir();
    const mgr = new UpdateManager(
      {
        repo: 'michaldaszewski-oss/downguard',
        autoCheck: true,
        autoDownload: true,
        autoInstall: true,
        checkIntervalHours: 4,
      },
      {
        currentVersion: '1.1.0',
        changelogPath: path.resolve(process.cwd(), 'CHANGELOG.md'),
        isPackaged: false,
        installDir: tempBase,
        executablePath: path.join(tempBase, 'DownGuard.exe'),
        tempBaseDir: tempBase,
        platformKey: 'win32-x64',
        manifestUrlOverride: `${baseUrl}/latest.json`,
        releasesApiUrlOverride: `${baseUrl}/releases`,
      },
    );

    const status = await mgr.checkForUpdates({ triggeredAutomatically: true });
    expect(status.phase).toBe('downloaded');
    expect(status.availableVersion).toBe('1.2.0');
    expect(status.sha256Verified).toBe(true);
    expect(status.downloadPercent).toBe(100);
    expect(status.downloadedFilePath && fs.existsSync(status.downloadedFilePath)).toBe(true);
    expect(status.remoteReleases).toHaveLength(2);
    expect(status.localChangelog.length).toBeGreaterThanOrEqual(2);
  });

  it('odrzuca i usuwa plik aktualizacji przy niezgodności sumy kontrolnej SHA-256', async () => {
    serveTamperedZip = true;
    const tempBase = makeTempDir();
    const mgr = new UpdateManager(
      {
        repo: 'michaldaszewski-oss/downguard',
        autoCheck: true,
        autoDownload: true,
        autoInstall: false,
        checkIntervalHours: 4,
      },
      {
        currentVersion: '1.1.0',
        changelogPath: path.resolve(process.cwd(), 'CHANGELOG.md'),
        isPackaged: false,
        installDir: tempBase,
        executablePath: path.join(tempBase, 'DownGuard.exe'),
        tempBaseDir: tempBase,
        platformKey: 'win32-x64',
        manifestUrlOverride: `${baseUrl}/latest.json`,
        releasesApiUrlOverride: `${baseUrl}/releases`,
      },
    );

    const status = await mgr.checkForUpdates();
    expect(status.phase).toBe('error');
    expect(status.sha256Verified).toBe(false);
    expect(status.error).toContain('SHA-256');
    expect(fs.existsSync(path.join(tempBase, '1.2.0', 'DownGuard-win32-x64.zip'))).toBe(false);
  });

  it('raportuje status up-to-date gdy lokalna wersja jest równa lub nowsza od zdalnej', async () => {
    const tempBase = makeTempDir();
    const mgr = new UpdateManager(
      {
        repo: 'michaldaszewski-oss/downguard',
        autoCheck: true,
        autoDownload: true,
        autoInstall: true,
        checkIntervalHours: 4,
      },
      {
        currentVersion: '1.2.0',
        changelogPath: path.resolve(process.cwd(), 'CHANGELOG.md'),
        isPackaged: false,
        installDir: tempBase,
        executablePath: path.join(tempBase, 'DownGuard.exe'),
        tempBaseDir: tempBase,
        platformKey: 'win32-x64',
        manifestUrlOverride: `${baseUrl}/latest.json`,
        releasesApiUrlOverride: `${baseUrl}/releases`,
      },
    );

    const status = await mgr.checkForUpdates();
    expect(status.phase).toBe('up-to-date');
    expect(status.availableVersion).toBeNull();
  });
});
