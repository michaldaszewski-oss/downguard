import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fetchWithTimeout } from './providers/base';
import {
  ReleaseChangelogEntry,
  UpdateAssetInfo,
  UpdateConfig,
  UpdateManifest,
  UpdateStatusSnapshot,
} from './types';

export interface UpdateManagerOptions {
  currentVersion: string;
  changelogPath: string;
  isPackaged: boolean;
  installDir: string;
  executablePath: string;
  tempBaseDir?: string;
  platformKey?: string;
  // Optional overrides for automated tests
  manifestUrlOverride?: string;
  releasesApiUrlOverride?: string;
  onRequestQuit?: () => void;
}

export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '');
}

export function compareSemver(a: string, b: string): number {
  const parse = (v: string) => {
    const clean = normalizeVersion(v).split('-')[0];
    return clean.split('.').map((n) => Number.parseInt(n, 10) || 0);
  };
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

export function parseChangelogMarkdown(markdown: string): ReleaseChangelogEntry[] {
  const entries: ReleaseChangelogEntry[] = [];
  const headingRegex = /^##\s+\[?v?([0-9]+\.[0-9]+\.[0-9]+[^\]]*)\]?(?:\s*-\s*([^\n]+))?$/gm;
  const matches: Array<{ index: number; endOfLine: number; version: string; date: string }> = [];

  let m: RegExpExecArray | null;
  while ((m = headingRegex.exec(markdown)) !== null) {
    matches.push({
      index: m.index,
      endOfLine: m.index + m[0].length,
      version: normalizeVersion(m[1]),
      date: (m[2] ?? '').trim(),
    });
  }

  for (let i = 0; i < matches.length; i++) {
    const current = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].index : markdown.length;
    const body = markdown.slice(current.endOfLine, nextStart).trim();
    entries.push({
      version: current.version,
      tag: `v${current.version}`,
      date: current.date,
      title: `DownGuard v${current.version}`,
      body,
      source: 'local',
    });
  }
  return entries;
}

export function generateWindowsUpdaterScript(opts: {
  pid: number;
  zipPath: string;
  installDir: string;
  executablePath: string;
  stagingDir: string;
  logPath: string;
}): string {
  const esc = (s: string) => s.replace(/'/g, "''");
  const exeBaseName = path.basename(opts.executablePath, path.extname(opts.executablePath));
  return [
    "$ErrorActionPreference = 'Stop'",
    `$targetPid = ${opts.pid}`,
    `$zipPath = '${esc(opts.zipPath)}'`,
    `$installDir = '${esc(opts.installDir)}'`,
    `$exePath = '${esc(opts.executablePath)}'`,
    `$exeBaseName = '${esc(exeBaseName)}'`,
    `$stagingDir = '${esc(opts.stagingDir)}'`,
    `$logPath = '${esc(opts.logPath)}'`,
    '',
    'function Write-Log([string]$msg) {',
    '  $line = "$(Get-Date -Format "yyyy-MM-dd HH:mm:ss") $msg"',
    '  try { Add-Content -Path $logPath -Value $line -Encoding UTF8 } catch {}',
    '}',
    '',
    'try {',
    '  if (Test-Path $logPath) { Remove-Item -Force $logPath -ErrorAction SilentlyContinue }',
    '  Write-Log "START update PID=$targetPid installDir=$installDir zip=$zipPath"',
    '',
    '  # Wait for main process and ALL Electron helper processes running from installDir',
    '  $normalizedInstall = $installDir.TrimEnd("\\").ToLowerInvariant()',
    '  for ($i = 0; $i -lt 50; $i++) {',
    '    $mainAlive = Get-Process -Id $targetPid -ErrorAction SilentlyContinue',
    '    $helpers = @(Get-Process -Name $exeBaseName -ErrorAction SilentlyContinue | Where-Object {',
    '      try { $_.Path -and $_.Path.ToLowerInvariant().StartsWith($normalizedInstall) } catch { $false }',
    '    })',
    '    if (-not $mainAlive -and $helpers.Count -eq 0) { break }',
    '    if ($i -eq 16 -and $helpers.Count -gt 0) {',
    '      Write-Log "Stopping $($helpers.Count) lingering helper process(es)"',
    '      foreach ($p in $helpers) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }',
    '    }',
    '    Start-Sleep -Milliseconds 400',
    '  }',
    '  Start-Sleep -Milliseconds 800',
    '',
    '  Unblock-File -Path $zipPath -ErrorAction SilentlyContinue',
    '  if (Test-Path $stagingDir) { Remove-Item -Recurse -Force $stagingDir }',
    '  New-Item -ItemType Directory -Path $stagingDir -Force | Out-Null',
    '',
    '  Write-Log "Extracting ZIP archive..."',
    '  try {',
    '    Add-Type -AssemblyName System.IO.Compression.FileSystem',
    '    [System.IO.Compression.ZipFile]::ExtractToDirectory($zipPath, $stagingDir)',
    '  } catch {',
    '    Write-Log "ZipFile fallback to Expand-Archive: $($_.Exception.Message)"',
    '    Expand-Archive -Path $zipPath -DestinationPath $stagingDir -Force',
    '  }',
    '',
    '  # Support ZIP archives with a single top-level folder (e.g. DownGuard-win32-x64/)',
    '  $children = @(Get-ChildItem -Path $stagingDir)',
    '  $sourceRoot = $stagingDir',
    '  if ($children.Count -eq 1 -and $children[0].PSIsContainer) {',
    '    $sourceRoot = $children[0].FullName',
    '  }',
    '  Write-Log "Copying files from $sourceRoot -> $installDir"',
    '',
    '  $srcClean = $sourceRoot.TrimEnd("\\")',
    '  $dstClean = $installDir.TrimEnd("\\")',
    '  $prevEap = $ErrorActionPreference',
    '  $ErrorActionPreference = "Continue"',
    '  & robocopy.exe $srcClean $dstClean /E /R:12 /W:1 /NFL /NDL /NJH /NJS | Out-Null',
    '  $roboExit = $LASTEXITCODE',
    '  $ErrorActionPreference = $prevEap',
    '  Write-Log "robocopy exit code: $roboExit"',
    '  if ($roboExit -ge 8) {',
    '    Write-Log "robocopy failed, trying Copy-Item fallback"',
    '    Copy-Item -Path (Join-Path $sourceRoot "*") -Destination $installDir -Recurse -Force',
    '  }',
    '',
    '  Get-ChildItem -Path $installDir -Filter "*.exe" -ErrorAction SilentlyContinue | ForEach-Object {',
    '    Unblock-File -Path $_.FullName -ErrorAction SilentlyContinue',
    '  }',
    '',
    '  Write-Log "UPDATE_OK relaunching $exePath"',
    '  Start-Sleep -Milliseconds 500',
    '  if (Test-Path $exePath) {',
    '    Start-Process -FilePath $exePath -WorkingDirectory $installDir',
    '  }',
    '',
    '  Remove-Item -Recurse -Force $stagingDir -ErrorAction SilentlyContinue',
    '  Remove-Item -Force $zipPath -ErrorAction SilentlyContinue',
    '  Remove-Item -Force $MyInvocation.MyCommand.Path -ErrorAction SilentlyContinue',
    '} catch {',
    '  Write-Log "UPDATE_FAILED: $($_.Exception.Message)"',
    '  if (Test-Path $exePath) {',
    '    Start-Process -FilePath $exePath -WorkingDirectory $installDir',
    '  }',
    '  exit 1',
    '}',
  ].join('\r\n');
}

export async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

export class UpdateManager extends EventEmitter {
  private config: UpdateConfig;
  private status: UpdateStatusSnapshot;
  private latestManifest: UpdateManifest | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private periodicTimer: NodeJS.Timeout | null = null;
  private checkingInFlight = false;
  private downloadInFlight = false;

  constructor(
    initialConfig: UpdateConfig,
    private readonly options: UpdateManagerOptions,
  ) {
    super();
    this.config = { ...initialConfig };
    const localChangelog = this.readLocalChangelog();
    const previousUpdateError = this.readPreviousUpdateFailure();
    this.status = {
      currentVersion: normalizeVersion(options.currentVersion),
      platformKey: options.platformKey ?? `${process.platform}-${process.arch}`,
      isPackaged: options.isPackaged,
      repo: initialConfig.repo,
      phase: 'idle',
      availableVersion: null,
      releaseNotes: null,
      releaseUrl: null,
      publishedAt: null,
      downloadPercent: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      downloadedFilePath: null,
      sha256Verified: false,
      lastCheckedAt: null,
      error: previousUpdateError,
      localChangelog,
      remoteReleases: [],
    };
  }

  private readPreviousUpdateFailure(): string | null {
    try {
      const tempBase = this.options.tempBaseDir ?? path.join(os.tmpdir(), 'downguard-updates');
      const logPath = path.join(tempBase, 'last-update.log');
      if (!fs.existsSync(logPath)) return null;
      const content = fs.readFileSync(logPath, 'utf8');
      const failedLine = content
        .split(/\r?\n/)
        .reverse()
        .find((line) => line.includes('UPDATE_FAILED:'));
      if (!failedLine) return null;
      const reason = failedLine.split('UPDATE_FAILED:')[1]?.trim() || 'nieznany błąd';
      return `Poprzednia aktualizacja nie powiodła się: ${reason} (log: ${logPath})`;
    } catch {
      return null;
    }
  }

  private readLocalChangelog(): ReleaseChangelogEntry[] {
    try {
      if (fs.existsSync(this.options.changelogPath)) {
        const md = fs.readFileSync(this.options.changelogPath, 'utf8');
        return parseChangelogMarkdown(md);
      }
    } catch {
      // ignore missing local changelog
    }
    return [];
  }

  getStatus(): UpdateStatusSnapshot {
    return structuredClone(this.status);
  }

  updateConfig(nextConfig: UpdateConfig): void {
    const repoChanged = this.config.repo !== nextConfig.repo;
    const scheduleChanged =
      this.config.autoCheck !== nextConfig.autoCheck ||
      this.config.checkIntervalHours !== nextConfig.checkIntervalHours;

    this.config = { ...nextConfig };
    this.status.repo = nextConfig.repo;

    if (repoChanged) {
      this.latestManifest = null;
    }
    if (scheduleChanged) {
      this.rescheduleTimers();
    }
    this.emitStatus();
  }

  start(): void {
    this.rescheduleTimers();
    if (this.config.autoCheck) {
      this.startupTimer = setTimeout(() => {
        void this.checkForUpdates({ triggeredAutomatically: true });
      }, 6000);
      this.startupTimer.unref();
    }
  }

  stop(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.periodicTimer) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }
  }

  private rescheduleTimers(): void {
    if (this.periodicTimer) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }
    if (!this.config.autoCheck) return;
    const intervalMs = Math.max(1, this.config.checkIntervalHours || 4) * 3_600_000;
    this.periodicTimer = setInterval(() => {
      void this.checkForUpdates({ triggeredAutomatically: true });
    }, intervalMs);
    this.periodicTimer.unref();
  }

  async checkForUpdates(opts: { triggeredAutomatically?: boolean } = {}): Promise<UpdateStatusSnapshot> {
    if (this.checkingInFlight) return this.getStatus();
    const repo = (this.config.repo || '').trim();
    if (!repo || !repo.includes('/')) {
      this.patchStatus({
        phase: 'error',
        error: 'Nieprawidłowy adres repozytorium GitHub (oczekiwano formatu owner/repo).',
        lastCheckedAt: new Date().toISOString(),
      });
      return this.getStatus();
    }

    this.checkingInFlight = true;
    this.patchStatus({ phase: 'checking', error: null });

    try {
      const [manifest, remoteReleases] = await Promise.all([
        this.fetchManifest(repo),
        this.fetchRemoteReleases(repo),
      ]);

      const resolvedManifest = manifest ?? this.buildFallbackManifestFromReleases(repo, remoteReleases);
      this.latestManifest = resolvedManifest;

      const checkedAt = new Date().toISOString();
      if (!resolvedManifest) {
        this.patchStatus({
          phase: 'up-to-date',
          availableVersion: null,
          releaseNotes: null,
          releaseUrl: `https://github.com/${repo}/releases`,
          lastCheckedAt: checkedAt,
          remoteReleases,
          error: null,
        });
        return this.getStatus();
      }

      const cmp = compareSemver(resolvedManifest.version, this.status.currentVersion);
      if (cmp > 0) {
        this.patchStatus({
          phase: 'available',
          availableVersion: normalizeVersion(resolvedManifest.version),
          releaseNotes: resolvedManifest.notes,
          releaseUrl: resolvedManifest.releaseUrl,
          publishedAt: resolvedManifest.publishedAt,
          lastCheckedAt: checkedAt,
          remoteReleases,
          error: null,
        });

        this.emit('update-available', this.getStatus());

        if (this.config.autoDownload) {
          return await this.downloadUpdate({ triggeredAutomatically: opts.triggeredAutomatically });
        }
      } else {
        this.patchStatus({
          phase: 'up-to-date',
          availableVersion: null,
          releaseNotes: resolvedManifest.notes,
          releaseUrl: resolvedManifest.releaseUrl,
          publishedAt: resolvedManifest.publishedAt,
          lastCheckedAt: checkedAt,
          remoteReleases,
          error: null,
        });
      }

      return this.getStatus();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.patchStatus({
        phase: 'error',
        error: `Nie udało się sprawdzić aktualizacji: ${message}`,
        lastCheckedAt: new Date().toISOString(),
      });
      return this.getStatus();
    } finally {
      this.checkingInFlight = false;
    }
  }

  private async fetchManifest(repo: string): Promise<UpdateManifest | null> {
    const url =
      this.options.manifestUrlOverride ??
      `https://github.com/${repo}/releases/latest/download/latest.json`;
    try {
      const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, 10_000);
      if (res.status === 404) return null;
      if (!res.ok) return null;
      const data = (await res.json()) as UpdateManifest;
      if (data && typeof data.version === 'string') {
        return data;
      }
      return null;
    } catch {
      return null;
    }
  }

  private async fetchRemoteReleases(repo: string): Promise<ReleaseChangelogEntry[]> {
    const url =
      this.options.releasesApiUrlOverride ??
      `https://api.github.com/repos/${repo}/releases?per_page=15`;
    try {
      const res = await fetchWithTimeout(
        url,
        { headers: { Accept: 'application/vnd.github+json' } },
        10_000,
      );
      if (!res.ok) return [];
      const raw = (await res.json()) as Array<{
        tag_name?: string;
        name?: string;
        body?: string;
        published_at?: string;
        html_url?: string;
        draft?: boolean;
        prerelease?: boolean;
        assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
      }>;
      if (!Array.isArray(raw)) return [];

      return raw
        .filter((r) => !r.draft)
        .map((r) => {
          const tag = r.tag_name || '';
          const version = normalizeVersion(tag || r.name || '0.0.0');
          return {
            version,
            tag: tag || `v${version}`,
            date: r.published_at ? r.published_at.slice(0, 10) : '',
            title: r.name || `DownGuard v${version}`,
            body: (r.body || '').trim(),
            url: r.html_url,
            source: 'github' as const,
          };
        });
    } catch {
      return [];
    }
  }

  private buildFallbackManifestFromReleases(
    repo: string,
    releases: ReleaseChangelogEntry[],
  ): UpdateManifest | null {
    if (releases.length === 0) return null;
    const latest = releases[0];
    return {
      version: latest.version,
      tag: latest.tag,
      publishedAt: latest.date,
      repo,
      releaseUrl: latest.url || `https://github.com/${repo}/releases/tag/${latest.tag}`,
      notes: latest.body,
      assets: {
        'win32-x64': {
          fileName: 'DownGuard-win32-x64.zip',
          downloadUrl: `https://github.com/${repo}/releases/download/${latest.tag}/DownGuard-win32-x64.zip`,
          sha256: '',
          size: 0,
        },
      },
    };
  }

  async downloadUpdate(opts: { triggeredAutomatically?: boolean } = {}): Promise<UpdateStatusSnapshot> {
    if (this.downloadInFlight) return this.getStatus();
    const manifest = this.latestManifest;
    if (!manifest) {
      this.patchStatus({ phase: 'error', error: 'Brak manifestu aktualizacji — sprawdź aktualizacje ponownie.' });
      return this.getStatus();
    }

    const asset: UpdateAssetInfo | undefined =
      manifest.assets?.[this.status.platformKey] ?? manifest.assets?.['win32-x64'];
    if (!asset?.downloadUrl) {
      this.patchStatus({
        phase: 'error',
        error: `Wydanie v${manifest.version} nie zawiera paczki dla platformy ${this.status.platformKey}.`,
      });
      return this.getStatus();
    }

    this.downloadInFlight = true;
    const tempBase = this.options.tempBaseDir ?? path.join(os.tmpdir(), 'downguard-updates');
    const versionDir = path.join(tempBase, normalizeVersion(manifest.version));
    fs.mkdirSync(versionDir, { recursive: true });
    const destPath = path.join(versionDir, asset.fileName || 'DownGuard-win32-x64.zip');

    this.patchStatus({
      phase: 'downloading',
      downloadPercent: 0,
      downloadedBytes: 0,
      totalBytes: asset.size || 0,
      sha256Verified: false,
      error: null,
    });

    try {
      const res = await fetchWithTimeout(asset.downloadUrl, {}, 120_000);
      if (!res.ok || !res.body) {
        throw new Error(`Serwer zwrócił HTTP ${res.status} podczas pobierania paczki.`);
      }

      const totalBytes = Number(res.headers.get('content-length')) || asset.size || 0;
      const writer = fs.createWriteStream(destPath);
      const reader = res.body.getReader();
      let downloaded = 0;
      let lastEmitAt = 0;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            writer.write(Buffer.from(value));
            downloaded += value.byteLength;
            const now = Date.now();
            if (now - lastEmitAt > 150) {
              lastEmitAt = now;
              const pct = totalBytes > 0 ? Math.min(99, Math.round((downloaded / totalBytes) * 100)) : 0;
              this.patchStatus({
                phase: 'downloading',
                downloadedBytes: downloaded,
                totalBytes,
                downloadPercent: pct,
              });
            }
          }
        }
      } finally {
        await new Promise<void>((resolve, reject) => {
          writer.on('finish', resolve);
          writer.on('error', reject);
          writer.end();
        });
      }

      // Mandatory SHA-256 verification whenever manifest provides a checksum
      let shaVerified = false;
      if (asset.sha256 && asset.sha256.trim().length === 64) {
        const actualHash = await computeFileSha256(destPath);
        if (actualHash.toLowerCase() !== asset.sha256.trim().toLowerCase()) {
          fs.rmSync(destPath, { force: true });
          throw new Error(
            `Niezgodność sumy kontrolnej SHA-256! Oczekiwano ${asset.sha256.slice(0, 12)}…, otrzymano ${actualHash.slice(0, 12)}…. Pobieranie przerwane ze względów bezpieczeństwa.`,
          );
        }
        shaVerified = true;
      }

      this.patchStatus({
        phase: 'downloaded',
        downloadPercent: 100,
        downloadedBytes: downloaded,
        totalBytes: totalBytes || downloaded,
        downloadedFilePath: destPath,
        sha256Verified: shaVerified,
        error: null,
      });

      this.emit('update-downloaded', {
        status: this.getStatus(),
        autoInstall: Boolean(this.config.autoInstall && opts.triggeredAutomatically),
      });

      return this.getStatus();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.patchStatus({
        phase: 'error',
        error: `Błąd pobierania aktualizacji: ${message}`,
      });
      return this.getStatus();
    } finally {
      this.downloadInFlight = false;
    }
  }

  async installDownloadedUpdate(
    opts: { skipQuitCallback?: boolean } = {},
  ): Promise<{ started: boolean; message: string }> {
    const zipPath = this.status.downloadedFilePath;
    if (!zipPath || !fs.existsSync(zipPath)) {
      return { started: false, message: 'Brak pobranej paczki aktualizacji.' };
    }

    if (process.platform !== 'win32' || !this.options.isPackaged) {
      return {
        started: false,
        message:
          'Paczka została pobrana i zweryfikowana. Automatyczne nadpisanie plików .exe działa w skompilowanej wersji Windows (DownGuard.exe).',
      };
    }

    const tempBase = this.options.tempBaseDir ?? path.join(os.tmpdir(), 'downguard-updates');
    fs.mkdirSync(tempBase, { recursive: true });
    const tempDir = path.dirname(zipPath);
    const stagingDir = path.join(tempDir, 'staging');
    const logPath = path.join(tempBase, 'last-update.log');
    const targetVersion = this.status.availableVersion || 'latest';

    // Preferred path: dedicated standalone native Go updater (DownGuardUpdater.exe)
    // Zero PowerShell, zero ExecutionPolicy, zero UTF-8/ANSI issues, visible progress window!
    const bundledUpdaterExe = path.join(this.options.installDir, 'DownGuardUpdater.exe');
    if (fs.existsSync(bundledUpdaterExe)) {
      const tempUpdaterExe = path.join(tempBase, `DownGuardUpdater-${targetVersion}.exe`);
      const jobPath = path.join(tempBase, 'update-job.json');
      const startedFile = path.join(tempBase, 'updater-started.txt');

      try {
        if (fs.existsSync(startedFile)) fs.rmSync(startedFile, { force: true });
        fs.copyFileSync(bundledUpdaterExe, tempUpdaterExe);

        const jobPayload = {
          pid: process.pid,
          targetVersion,
          zipPath,
          installDir: this.options.installDir,
          executablePath: this.options.executablePath,
          stagingDir,
          logPath,
          startedFile,
        };
        fs.writeFileSync(jobPath, JSON.stringify(jobPayload, null, 2), 'utf8');

        let spawnError: Error | null = null;
        const child = spawn(tempUpdaterExe, ['--job', jobPath], {
          cwd: tempBase,
          detached: true,
          stdio: 'ignore',
          windowsHide: false,
        });
        child.once('error', (err) => {
          spawnError = err;
        });
        child.unref();

        // Wait up to 4.5s for DownGuardUpdater.exe to confirm startup via handshake file
        // (skip waiting if Electron is already inside synchronous before-quit)
        if (!opts.skipQuitCallback) {
          const deadline = Date.now() + 4500;
          let confirmed = false;
          while (Date.now() < deadline) {
            if (spawnError) break;
            if (fs.existsSync(startedFile)) {
              confirmed = true;
              break;
            }
            await new Promise((r) => setTimeout(r, 100));
          }

          if (!confirmed) {
            const detail = spawnError ? ` (${(spawnError as Error).message})` : '';
            const errMsg = `Nie udało się uruchomić osobnego procesu aktualizatora DownGuardUpdater.exe${detail}. Sprawdź, czy antywirus nie zablokował pliku w ${tempBase}.`;
            this.patchStatus({ phase: 'error', error: errMsg });
            return { started: false, message: errMsg };
          }
        }

        this.patchStatus({ phase: 'installing', error: null });

        if (!opts.skipQuitCallback) {
          setTimeout(() => {
            this.options.onRequestQuit?.();
          }, 250).unref();
        }

        return {
          started: true,
          message: `Uruchomiono osobny proces aktualizatora (DownGuardUpdater.exe) dla wersji v${targetVersion}.`,
        };
      } catch (err) {
        const msg = `Błąd uruchamiania DownGuardUpdater.exe: ${err instanceof Error ? err.message : String(err)}`;
        this.patchStatus({ phase: 'error', error: msg });
        return { started: false, message: msg };
      }
    }

    // Legacy fallback if DownGuardUpdater.exe is missing on disk
    const scriptPath = path.join(tempDir, 'apply-update.ps1');
    const psScript = generateWindowsUpdaterScript({
      pid: process.pid,
      zipPath,
      installDir: this.options.installDir,
      executablePath: this.options.executablePath,
      stagingDir,
      logPath,
    });

    fs.writeFileSync(scriptPath, `\uFEFF${psScript}`, 'utf8');
    this.patchStatus({ phase: 'installing', error: null });

    const systemRoot = process.env.SystemRoot || 'C:\\Windows';
    const candidatePs = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const powershellBin = fs.existsSync(candidatePs) ? candidatePs : 'powershell.exe';

    const child = spawn(
      powershellBin,
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      },
    );
    child.unref();

    if (!opts.skipQuitCallback) {
      setTimeout(() => {
        this.options.onRequestQuit?.();
      }, 350).unref();
    }

    return {
      started: true,
      message: `Rozpoczęto instalację wersji v${targetVersion} — aplikacja uruchomi się ponownie automatycznie.`,
    };
  }

  private patchStatus(patch: Partial<UpdateStatusSnapshot>): void {
    this.status = { ...this.status, ...patch };
    this.emitStatus();
  }

  private emitStatus(): void {
    this.emit('status', this.getStatus());
  }
}
