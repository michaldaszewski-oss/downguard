package main

import (
	"archive/zip"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func createTestZip(t *testing.T, zipPath string, files map[string]string) {
	t.Helper()
	f, err := os.Create(zipPath)
	if err != nil {
		t.Fatalf("create zip: %v", err)
	}
	defer f.Close()

	zw := zip.NewWriter(f)
	for name, content := range files {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatalf("zip entry %s: %v", name, err)
		}
		if _, err := w.Write([]byte(content)); err != nil {
			t.Fatalf("write entry %s: %v", name, err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatalf("close zip: %v", err)
	}
}

func TestRunUpdateFullWorkflowWithPolishPaths(t *testing.T) {
	root := t.TempDir()
	// Simulate Windows path with Polish characters and spaces
	installDir := filepath.Join(root, "Users", "Michał Daszewski", "DownGuard App")
	tempDir := filepath.Join(root, "Temp", "downguard-updates", "1.1.5")
	if err := os.MkdirAll(filepath.Join(installDir, "resources"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(tempDir, 0o755); err != nil {
		t.Fatal(err)
	}

	// Create old installed files
	oldExe := filepath.Join(installDir, "DownGuard.exe")
	oldAsar := filepath.Join(installDir, "resources", "app.asar")
	if err := os.WriteFile(oldExe, []byte("OLD-EXE-v1.1.4"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(oldAsar, []byte("OLD-ASAR-v1.1.4"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Create update ZIP containing a single top-level folder DownGuard-win32-x64/
	zipPath := filepath.Join(tempDir, "DownGuard-win32-x64.zip")
	createTestZip(t, zipPath, map[string]string{
		"DownGuard-win32-x64/DownGuard.exe":       "NEW-EXE-v1.1.5",
		"DownGuard-win32-x64/resources/app.asar":  "NEW-ASAR-v1.1.5",
		"DownGuard-win32-x64/DownGuardUpdater.exe": "NEW-UPDATER-v1.1.5",
	})

	logPath := filepath.Join(root, "Temp", "downguard-updates", "last-update.log")
	startedFile := filepath.Join(root, "Temp", "downguard-updates", "updater-started.txt")
	stagingDir := filepath.Join(tempDir, "staging")

	err := runUpdate(UpdateJob{
		PID:            999999, // non-existent PID -> immediate continue
		TargetVersion:  "1.1.5",
		ZipPath:        zipPath,
		InstallDir:     installDir,
		ExecutablePath: oldExe,
		StagingDir:     stagingDir,
		LogPath:        logPath,
		StartedFile:    startedFile,
		SkipRelaunch:   true,
	})
	if err != nil {
		t.Fatalf("runUpdate failed: %v", err)
	}

	// Verify handshake marker created
	if _, err := os.Stat(startedFile); err != nil {
		t.Fatalf("expected startedFile to exist: %v", err)
	}

	// Verify files overwritten with new version content
	gotExe, err := os.ReadFile(oldExe)
	if err != nil || string(gotExe) != "NEW-EXE-v1.1.5" {
		t.Fatalf("expected NEW-EXE-v1.1.5, got %q (err=%v)", string(gotExe), err)
	}
	gotAsar, err := os.ReadFile(oldAsar)
	if err != nil || string(gotAsar) != "NEW-ASAR-v1.1.5" {
		t.Fatalf("expected NEW-ASAR-v1.1.5, got %q (err=%v)", string(gotAsar), err)
	}
	gotUpdater, err := os.ReadFile(filepath.Join(installDir, "DownGuardUpdater.exe"))
	if err != nil || string(gotUpdater) != "NEW-UPDATER-v1.1.5" {
		t.Fatalf("expected NEW-UPDATER-v1.1.5, got %q (err=%v)", string(gotUpdater), err)
	}

	// Verify staging and ZIP cleaned up
	if _, err := os.Stat(zipPath); !os.IsNotExist(err) {
		t.Fatalf("expected zipPath to be removed after update")
	}
	if _, err := os.Stat(stagingDir); !os.IsNotExist(err) {
		t.Fatalf("expected stagingDir to be removed after update")
	}

	// Verify log contains UPDATE_OK
	logBytes, err := os.ReadFile(logPath)
	if err != nil || !strings.Contains(string(logBytes), "UPDATE_OK") {
		t.Fatalf("expected UPDATE_OK in log, got: %s", string(logBytes))
	}
}
