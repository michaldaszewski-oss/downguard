package main

import (
	"archive/zip"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type UpdateJob struct {
	PID            int    `json:"pid"`
	TargetVersion  string `json:"targetVersion"`
	ZipPath        string `json:"zipPath"`
	InstallDir     string `json:"installDir"`
	ExecutablePath string `json:"executablePath"`
	StagingDir     string `json:"stagingDir"`
	LogPath        string `json:"logPath"`
	StartedFile    string `json:"startedFile"`
	SkipRelaunch   bool   `json:"skipRelaunch,omitempty"`
}

type Logger struct {
	path string
}

func newLogger(logPath string) *Logger {
	if logPath != "" {
		_ = os.MkdirAll(filepath.Dir(logPath), 0o755)
		_ = os.Remove(logPath)
	}
	return &Logger{path: logPath}
}

func (l *Logger) Log(format string, args ...any) {
	msg := fmt.Sprintf(format, args...)
	ts := time.Now().Format("2006-01-02 15:04:05")
	line := fmt.Sprintf("%s %s", ts, msg)
	fmt.Println(msg)
	if l.path != "" {
		f, err := os.OpenFile(l.path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
		if err == nil {
			_, _ = f.WriteString(line + "\n")
			_ = f.Close()
		}
	}
}

func runUpdate(job UpdateJob) error {
	title := "DownGuard Updater"
	if job.TargetVersion != "" {
		title = fmt.Sprintf("DownGuard Updater — Aktualizacja do v%s", job.TargetVersion)
	}
	initConsole(title)

	// Handshake back to Electron immediately so DownGuard knows the separate process is alive!
	if job.StartedFile != "" {
		_ = os.MkdirAll(filepath.Dir(job.StartedFile), 0o755)
		_ = os.WriteFile(job.StartedFile, []byte(fmt.Sprintf("%d\n", os.Getpid())), 0o644)
	}

	logger := newLogger(job.LogPath)
	logger.Log("====================================================")
	logger.Log("  DownGuard Updater — Automatyczna aktualizacja")
	if job.TargetVersion != "" {
		logger.Log("  Docelowa wersja: v%s", job.TargetVersion)
	}
	logger.Log("====================================================")
	logger.Log("START PID=%d installDir=%s zip=%s", job.PID, job.InstallDir, job.ZipPath)

	if job.ZipPath == "" || job.InstallDir == "" || job.ExecutablePath == "" {
		return fmt.Errorf("niekompletny plik zadania aktualizacji (brak zipPath/installDir/executablePath)")
	}
	if _, err := os.Stat(job.ZipPath); err != nil {
		return fmt.Errorf("nie znaleziono paczki ZIP (%s): %w", job.ZipPath, err)
	}

	// Step 1: Wait for main Electron process AND all helper processes in installDir
	logger.Log("[1/5] Oczekiwanie na zamknięcie DownGuard (PID %d)...", job.PID)
	exeBaseName := filepath.Base(job.ExecutablePath)
	waitForAppExit(job.PID, job.InstallDir, exeBaseName, logger)

	// Remove any leftover .old files from earlier updates
	cleanupOldFiles(job.InstallDir)

	// Verify write permission on installDir before extracting
	if err := verifyDirWritable(job.InstallDir); err != nil {
		return fmt.Errorf("brak uprawnień do zapisu w folderze instalacji (%s): %w — przenieś DownGuard np. na Pulpit lub do Dokumentów", job.InstallDir, err)
	}

	// Step 2: Extract ZIP archive natively (fast, Unicode-safe, no PowerShell)
	logger.Log("[2/5] Rozpakowywanie archiwum ZIP...")
	stagingDir := job.StagingDir
	if stagingDir == "" {
		stagingDir = filepath.Join(filepath.Dir(job.ZipPath), "staging")
	}
	_ = os.RemoveAll(stagingDir)
	if err := os.MkdirAll(stagingDir, 0o755); err != nil {
		return fmt.Errorf("nie można utworzyć folderu tymczasowego %s: %w", stagingDir, err)
	}

	unblockFile(job.ZipPath)
	fileCount, err := extractZipArchive(job.ZipPath, stagingDir)
	if err != nil {
		return fmt.Errorf("błąd rozpakowywania archiwum ZIP: %w", err)
	}
	logger.Log("      Rozpakowano %d plików.", fileCount)

	sourceRoot, err := resolveSourceRoot(stagingDir)
	if err != nil {
		return fmt.Errorf("błąd struktury archiwum ZIP: %w", err)
	}

	// Verify target executable exists in extracted archive before overwriting
	expectedNewExe := filepath.Join(sourceRoot, exeBaseName)
	if _, err := os.Stat(expectedNewExe); err != nil {
		return fmt.Errorf("paczka ZIP nie zawiera oczekiwanego pliku %s", exeBaseName)
	}

	// Step 3: Copy files into installDir with retry & atomic .old rename fallback
	logger.Log("[3/5] Kopiowanie nowej wersji do: %s", job.InstallDir)
	copied, err := copyTreeRobust(sourceRoot, job.InstallDir, logger)
	if err != nil {
		return fmt.Errorf("błąd kopiowania plików: %w", err)
	}
	logger.Log("      Zaktualizowano %d plików.", copied)

	// Unblock newly copied .exe files so Windows SmartScreen doesn't flag MOTW
	if entries, err := os.ReadDir(job.InstallDir); err == nil {
		for _, e := range entries {
			if !e.IsDir() && strings.HasSuffix(strings.ToLower(e.Name()), ".exe") {
				unblockFile(filepath.Join(job.InstallDir, e.Name()))
			}
		}
	}

	// Step 4: Clean up staging and downloaded ZIP
	logger.Log("[4/5] Czyszczenie plików tymczasowych...")
	_ = os.RemoveAll(stagingDir)
	_ = os.Remove(job.ZipPath)
	cleanupOldFiles(job.InstallDir)

	// Step 5: Relaunch the updated DownGuard.exe
	logger.Log("UPDATE_OK — wersja v%s została zainstalowana pomyślnie!", job.TargetVersion)
	if !job.SkipRelaunch {
		logger.Log("[5/5] Uruchamianie nowej wersji DownGuard...")
		time.Sleep(400 * time.Millisecond)
		if err := relaunchDetached(job.ExecutablePath, job.InstallDir); err != nil {
			return fmt.Errorf("aktualizacja plików powiodła się, ale nie udało się uruchomić %s: %w", job.ExecutablePath, err)
		}
		logger.Log("Gotowe! Okno zamknie się automatycznie.")
		time.Sleep(1200 * time.Millisecond)
	}
	return nil
}

func waitForAppExit(mainPid int, installDir string, exeBaseName string, logger *Logger) {
	const maxPolls = 50 // up to 15 seconds
	for i := 0; i < maxPolls; i++ {
		mainAlive := isProcessAlive(mainPid)
		helpers := findAppProcessesInDir(installDir, exeBaseName)
		if !mainAlive && len(helpers) == 0 {
			break
		}
		// After ~4.5 seconds, force-close lingering Electron GPU/utility helper processes in installDir
		if i == 15 {
			if mainAlive {
				logger.Log("      Wymuszanie zamknięcia głównego procesu (PID %d)...", mainPid)
				terminateProcessByPid(mainPid)
			}
			if len(helpers) > 0 {
				logger.Log("      Zamykanie %d procesów pomocniczych Electron...", len(helpers))
				for _, hp := range helpers {
					terminateProcessByPid(hp)
				}
			}
		}
		time.Sleep(300 * time.Millisecond)
	}
	// Give Windows kernel / Defender a brief moment to release handles
	time.Sleep(700 * time.Millisecond)
}

func verifyDirWritable(dir string) error {
	probe := filepath.Join(dir, fmt.Sprintf(".downguard-write-test-%d.tmp", os.Getpid()))
	f, err := os.OpenFile(probe, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		return err
	}
	_ = f.Close()
	_ = os.Remove(probe)
	return nil
}

func extractZipArchive(zipPath string, destDir string) (int, error) {
	r, err := zip.OpenReader(zipPath)
	if err != nil {
		return 0, err
	}
	defer r.Close()

	cleanDest := filepath.Clean(destDir) + string(os.PathSeparator)
	count := 0

	for _, f := range r.File {
		targetPath := filepath.Join(destDir, f.Name)
		cleanTarget := filepath.Clean(targetPath)
		if !strings.HasPrefix(cleanTarget, cleanDest) && cleanTarget != filepath.Clean(destDir) {
			return count, fmt.Errorf("niebezpieczna ścieżka w archiwum ZIP: %s", f.Name)
		}

		if f.FileInfo().IsDir() {
			if err := os.MkdirAll(cleanTarget, 0o755); err != nil {
				return count, err
			}
			continue
		}

		if err := os.MkdirAll(filepath.Dir(cleanTarget), 0o755); err != nil {
			return count, err
		}

		src, err := f.Open()
		if err != nil {
			return count, err
		}

		dst, err := os.OpenFile(cleanTarget, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, f.Mode())
		if err != nil {
			_ = src.Close()
			return count, err
		}

		_, copyErr := io.Copy(dst, src)
		closeErr := dst.Close()
		_ = src.Close()
		if copyErr != nil {
			return count, copyErr
		}
		if closeErr != nil {
			return count, closeErr
		}
		count++
	}
	return count, nil
}

func resolveSourceRoot(stagingDir string) (string, error) {
	entries, err := os.ReadDir(stagingDir)
	if err != nil {
		return "", err
	}
	if len(entries) == 1 && entries[0].IsDir() {
		return filepath.Join(stagingDir, entries[0].Name()), nil
	}
	return stagingDir, nil
}

func copyTreeRobust(srcRoot string, dstRoot string, logger *Logger) (int, error) {
	type fileItem struct {
		rel  string
		src  string
		dst  string
		mode os.FileMode
	}
	var files []fileItem

	err := filepath.Walk(srcRoot, func(current string, info os.FileInfo, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		rel, err := filepath.Rel(srcRoot, current)
		if err != nil {
			return err
		}
		if rel == "." {
			return nil
		}
		dst := filepath.Join(dstRoot, rel)
		if info.IsDir() {
			return os.MkdirAll(dst, 0o755)
		}
		files = append(files, fileItem{rel: rel, src: current, dst: dst, mode: info.Mode()})
		return nil
	})
	if err != nil {
		return 0, err
	}

	lastPct := -1
	for idx, item := range files {
		if err := copySingleFileWithRetry(item.src, item.dst, item.mode); err != nil {
			return idx, fmt.Errorf("plik %s: %w", item.rel, err)
		}
		if len(files) > 0 {
			pct := ((idx + 1) * 100) / len(files)
			if pct >= lastPct+20 || idx == len(files)-1 {
				lastPct = pct
				logger.Log("      Postęp kopiowania: %d%% (%d/%d)", pct, idx+1, len(files))
			}
		}
	}
	return len(files), nil
}

func copySingleFileWithRetry(srcPath string, dstPath string, mode os.FileMode) error {
	if err := os.MkdirAll(filepath.Dir(dstPath), 0o755); err != nil {
		return err
	}

	var lastErr error
	for attempt := 0; attempt < 20; attempt++ {
		if err := copyFileBytes(srcPath, dstPath, mode); err == nil {
			return nil
		} else {
			lastErr = err
		}

		// After 4 attempts, try Windows-friendly atomic rename of locked target to .old
		if attempt == 4 {
			oldPath := dstPath + ".old"
			_ = os.Remove(oldPath)
			if renameErr := os.Rename(dstPath, oldPath); renameErr == nil {
				if err := copyFileBytes(srcPath, dstPath, mode); err == nil {
					_ = os.Remove(oldPath)
					return nil
				}
			}
		}
		time.Sleep(300 * time.Millisecond)
	}
	return lastErr
}

func copyFileBytes(srcPath string, dstPath string, mode os.FileMode) error {
	in, err := os.Open(srcPath)
	if err != nil {
		return err
	}
	defer in.Close()

	out, err := os.OpenFile(dstPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, mode)
	if err != nil {
		return err
	}
	_, copyErr := io.Copy(out, in)
	closeErr := out.Close()
	if copyErr != nil {
		return copyErr
	}
	return closeErr
}

func cleanupOldFiles(dir string) {
	_ = filepath.Walk(dir, func(current string, info os.FileInfo, err error) error {
		if err != nil || info == nil || info.IsDir() {
			return nil
		}
		if strings.HasSuffix(strings.ToLower(info.Name()), ".old") {
			_ = os.Remove(current)
		}
		return nil
	})
}

func main() {
	jobPath := flag.String("job", "", "Path to update-job.json")
	flag.Parse()

	if *jobPath == "" {
		fmt.Fprintln(os.Stderr, "Użycie: DownGuardUpdater.exe --job <ścieżka/do/update-job.json>")
		os.Exit(2)
	}

	raw, err := os.ReadFile(*jobPath)
	if err != nil {
		msg := fmt.Sprintf("Nie można odczytać pliku zadania aktualizacji (%s): %v", *jobPath, err)
		fmt.Fprintln(os.Stderr, msg)
		showErrorDialog("DownGuard Updater — Błąd", msg)
		os.Exit(1)
	}

	var job UpdateJob
	if err := json.Unmarshal(raw, &job); err != nil {
		msg := fmt.Sprintf("Uszkodzony plik update-job.json: %v", err)
		fmt.Fprintln(os.Stderr, msg)
		showErrorDialog("DownGuard Updater — Błąd", msg)
		os.Exit(1)
	}

	if err := runUpdate(job); err != nil {
		logger := &Logger{path: job.LogPath}
		logger.Log("UPDATE_FAILED: %v", err)
		showErrorDialog(
			"DownGuard — Błąd aktualizacji",
			fmt.Sprintf("Aktualizacja nie powiodła się:\n\n%v\n\nSzczegóły zapisano w:\n%s", err, job.LogPath),
		)
		// Always attempt to relaunch the app so user is never left without DownGuard
		if !job.SkipRelaunch && job.ExecutablePath != "" {
			if _, statErr := os.Stat(job.ExecutablePath); statErr == nil {
				_ = relaunchDetached(job.ExecutablePath, job.InstallDir)
			}
		}
		os.Exit(1)
	}

	_ = os.Remove(*jobPath)
}
