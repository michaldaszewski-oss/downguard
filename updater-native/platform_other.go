//go:build !windows

package main

import (
	"os"
	"os/exec"
	"syscall"
)

func initConsole(_ string) {}

func isProcessAlive(pid int) bool {
	if pid <= 0 {
		return false
	}
	proc, err := os.FindProcess(pid)
	if err != nil {
		return false
	}
	return proc.Signal(syscall.Signal(0)) == nil
}

func findAppProcessesInDir(_ string, _ string) []int {
	return nil
}

func terminateProcessByPid(pid int) {
	if pid <= 0 || pid == os.Getpid() {
		return
	}
	if proc, err := os.FindProcess(pid); err == nil {
		_ = proc.Kill()
	}
}

func unblockFile(_ string) {}

func relaunchDetached(executablePath string, workDir string) error {
	cmd := exec.Command(executablePath)
	cmd.Dir = workDir
	return cmd.Start()
}

func showErrorDialog(_ string, _ string) {}
