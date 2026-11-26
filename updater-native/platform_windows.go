//go:build windows

package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

var (
	kernel32                       = syscall.NewLazyDLL("kernel32.dll")
	user32                         = syscall.NewLazyDLL("user32.dll")
	procSetConsoleOutputCP         = kernel32.NewProc("SetConsoleOutputCP")
	procSetConsoleTitleW           = kernel32.NewProc("SetConsoleTitleW")
	procCreateToolhelp32Snapshot   = kernel32.NewProc("CreateToolhelp32Snapshot")
	procProcess32FirstW            = kernel32.NewProc("Process32FirstW")
	procProcess32NextW             = kernel32.NewProc("Process32NextW")
	procOpenProcess                = kernel32.NewProc("OpenProcess")
	procQueryFullProcessImageNameW = kernel32.NewProc("QueryFullProcessImageNameW")
	procTerminateProcess           = kernel32.NewProc("TerminateProcess")
	procGetExitCodeProcess         = kernel32.NewProc("GetExitCodeProcess")
	procCloseHandle                = kernel32.NewProc("CloseHandle")
	procMessageBoxW                = user32.NewProc("MessageBoxW")
)

const (
	th32csSnapProcess           = 0x00000002
	processQueryLimitedInfo     = 0x1000
	processTerminate            = 0x0001
	stillActive                 = 259
	createNewProcessGroup       = 0x00000200
	detachedProcessFlag         = 0x00000008
	mbOK                        = 0x00000000
	mbIconError                 = 0x00000010
	mbTopMost                   = 0x00040000
)

type processEntry32W struct {
	Size              uint32
	Usage             uint32
	ProcessID         uint32
	DefaultHeapID     uintptr
	ModuleID          uint32
	Threads           uint32
	ParentProcessID   uint32
	PriClassBase      int32
	Flags             uint32
	ExeFile           [260]uint16
}

func initConsole(title string) {
	// Switch Windows console output to UTF-8 so Polish characters render cleanly
	_, _, _ = procSetConsoleOutputCP.Call(65001)
	if titlePtr, err := syscall.UTF16PtrFromString(title); err == nil {
		_, _, _ = procSetConsoleTitleW.Call(uintptr(unsafe.Pointer(titlePtr)))
	}
}

func isProcessAlive(pid int) bool {
	if pid <= 0 {
		return false
	}
	handle, _, _ := procOpenProcess.Call(processQueryLimitedInfo, 0, uintptr(pid))
	if handle == 0 {
		return false
	}
	defer procCloseHandle.Call(handle)

	var exitCode uint32
	ret, _, _ := procGetExitCodeProcess.Call(handle, uintptr(unsafe.Pointer(&exitCode)))
	if ret == 0 {
		return false
	}
	return exitCode == stillActive
}

func queryProcessPath(pid uint32) string {
	handle, _, _ := procOpenProcess.Call(processQueryLimitedInfo, 0, uintptr(pid))
	if handle == 0 {
		return ""
	}
	defer procCloseHandle.Call(handle)

	buf := make([]uint16, 1024)
	size := uint32(len(buf))
	ret, _, _ := procQueryFullProcessImageNameW.Call(
		handle,
		0,
		uintptr(unsafe.Pointer(&buf[0])),
		uintptr(unsafe.Pointer(&size)),
	)
	if ret == 0 || size == 0 {
		return ""
	}
	return syscall.UTF16ToString(buf[:size])
}

func findAppProcessesInDir(installDir string, exeBaseName string) []int {
	snap, _, _ := procCreateToolhelp32Snapshot.Call(th32csSnapProcess, 0)
	if snap == 0 || snap == ^uintptr(0) {
		return nil
	}
	defer procCloseHandle.Call(snap)

	normDir := strings.ToLower(strings.TrimRight(filepath.Clean(installDir), `\/`))
	normExe := strings.ToLower(exeBaseName)
	selfPid := uint32(os.Getpid())

	var entry processEntry32W
	entry.Size = uint32(unsafe.Sizeof(entry))

	ret, _, _ := procProcess32FirstW.Call(snap, uintptr(unsafe.Pointer(&entry)))
	if ret == 0 {
		return nil
	}

	var pids []int
	for {
		if entry.ProcessID != selfPid && entry.ProcessID != 0 {
			name := strings.ToLower(syscall.UTF16ToString(entry.ExeFile[:]))
			if name == normExe || strings.TrimSuffix(name, ".exe") == strings.TrimSuffix(normExe, ".exe") {
				fullPath := strings.ToLower(filepath.Clean(queryProcessPath(entry.ProcessID)))
				if fullPath != "" && strings.HasPrefix(fullPath, normDir) {
					pids = append(pids, int(entry.ProcessID))
				}
			}
		}
		entry.Size = uint32(unsafe.Sizeof(entry))
		ret, _, _ = procProcess32NextW.Call(snap, uintptr(unsafe.Pointer(&entry)))
		if ret == 0 {
			break
		}
	}
	return pids
}

func terminateProcessByPid(pid int) {
	if pid <= 0 || pid == os.Getpid() {
		return
	}
	handle, _, _ := procOpenProcess.Call(processTerminate, 0, uintptr(pid))
	if handle == 0 {
		return
	}
	defer procCloseHandle.Call(handle)
	_, _, _ = procTerminateProcess.Call(handle, 1)
}

func unblockFile(filePath string) {
	// Remove Windows Mark-of-the-Web NTFS Alternate Data Stream if present
	_ = os.Remove(filePath + ":Zone.Identifier")
}

func relaunchDetached(executablePath string, workDir string) error {
	cmd := exec.Command(executablePath)
	cmd.Dir = workDir
	cmd.SysProcAttr = &syscall.SysProcAttr{
		CreationFlags: createNewProcessGroup | detachedProcessFlag,
	}
	return cmd.Start()
}

func showErrorDialog(title string, message string) {
	tPtr, err1 := syscall.UTF16PtrFromString(title)
	mPtr, err2 := syscall.UTF16PtrFromString(message)
	if err1 != nil || err2 != nil {
		return
	}
	_, _, _ = procMessageBoxW.Call(
		0,
		uintptr(unsafe.Pointer(mPtr)),
		uintptr(unsafe.Pointer(tPtr)),
		mbOK|mbIconError|mbTopMost,
	)
}
