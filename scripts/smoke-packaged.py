"""Start the normal packaged executable with disposable metadata, without E2E IPC."""
import argparse
import json
from contextlib import ExitStack, closing, nullcontext
import os
from pathlib import Path
import signal
import sqlite3
import subprocess
import sys
import tempfile
import time


def metadata(path):
    with closing(sqlite3.connect(f"{path.as_uri()}?mode=ro", uri=True)) as connection:
        return {
            "schema": connection.execute("PRAGMA user_version").fetchone()[0],
            "projects": connection.execute("SELECT id,path,payload FROM projects ORDER BY id").fetchall(),
            "settings": connection.execute("SELECT id,payload FROM settings ORDER BY id").fetchall(),
        }


def windows_metadata_handle(pid, database):
    """Query Restart Manager's file users; never request shutdown or restart."""
    import ctypes
    from ctypes import wintypes

    class UniqueProcess(ctypes.Structure):
        _fields_ = [("pid", wintypes.DWORD), ("started", wintypes.FILETIME)]

    class ProcessInfo(ctypes.Structure):
        _fields_ = [("process", UniqueProcess), ("name", wintypes.WCHAR * 256),
                    ("service", wintypes.WCHAR * 64), ("kind", ctypes.c_int),
                    ("status", wintypes.ULONG), ("session", wintypes.DWORD),
                    ("restartable", wintypes.BOOL)]

    manager = ctypes.WinDLL("Rstrtmgr.dll")
    manager.RmStartSession.argtypes = [ctypes.POINTER(wintypes.DWORD), wintypes.DWORD, wintypes.LPWSTR]
    manager.RmRegisterResources.argtypes = [wintypes.DWORD, wintypes.UINT, ctypes.POINTER(wintypes.LPCWSTR),
                                          wintypes.UINT, ctypes.POINTER(UniqueProcess),
                                          wintypes.UINT, ctypes.POINTER(wintypes.LPCWSTR)]
    manager.RmGetList.argtypes = [wintypes.DWORD, ctypes.POINTER(wintypes.UINT), ctypes.POINTER(wintypes.UINT),
                                 ctypes.POINTER(ProcessInfo), ctypes.POINTER(wintypes.DWORD)]
    manager.RmEndSession.argtypes = [wintypes.DWORD]
    for name in ("RmStartSession", "RmRegisterResources", "RmGetList", "RmEndSession"):
        getattr(manager, name).restype = wintypes.DWORD

    def check(error):
        if error:
            raise ctypes.WinError(error)

    session = wintypes.DWORD()
    check(manager.RmStartSession(ctypes.byref(session), 0, ctypes.create_unicode_buffer(33)))
    try:
        paths = (wintypes.LPCWSTR * 1)(str(database.resolve(strict=True)))
        check(manager.RmRegisterResources(session, 1, paths, 0, None, 0, None))
        processes = None
        for _ in range(3):
            needed = wintypes.UINT()
            count = wintypes.UINT(len(processes) if processes is not None else 0)
            reasons = wintypes.DWORD()
            error = manager.RmGetList(session, ctypes.byref(needed), ctypes.byref(count),
                                      processes, ctypes.byref(reasons))
            if error == 0:
                return any(processes[index].process.pid == pid for index in range(count.value))
            if error != 234:  # ERROR_MORE_DATA: the file's users may change during enumeration.
                check(error)
            processes = (ProcessInfo * needed.value)()
        raise RuntimeError("Windows metadata file users did not stabilize")
    finally:
        check(manager.RmEndSession(session))


def has_metadata_handle(pid, database):
    """Confirm the installed process opened this existing database inode."""
    if os.name == "nt":
        return windows_metadata_handle(pid, database)
    expected = database.stat()
    if sys.platform == "darwin":
        result = subprocess.run(
            ["/usr/sbin/lsof", "-a", "-p", str(pid), "-Fpi", "--", str(database)],
            capture_output=True, text=True, timeout=5, check=False,
        )
        fields = result.stdout.splitlines()
        return result.returncode == 0 and f"p{pid}" in fields and f"i{expected.st_ino}" in fields
    for descriptor in Path(f"/proc/{pid}/fd").iterdir():
        try:
            actual = descriptor.stat()
        except OSError:
            continue  # A transient descriptor may close during enumeration.
        if (actual.st_dev, actual.st_ino) == (expected.st_dev, expected.st_ino):
            return True
    return False


def windows_data_access(directory):
    """Inspect handles/attributes with the caller's token; never write or repair files."""
    import ctypes
    from ctypes import wintypes
    kernel = ctypes.WinDLL("kernel32.dll", use_last_error=True)
    kernel.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD,
                                  wintypes.LPVOID, wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    kernel.CreateFileW.restype = wintypes.HANDLE
    kernel.GetFileAttributesW.argtypes = [wintypes.LPCWSTR]
    kernel.GetFileAttributesW.restype = wintypes.DWORD
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    result = []
    for path in [Path(directory), *(Path(directory) / name for name in
                  ("stackcabin.sqlite", "stackcabin.sqlite-wal", "stackcabin.sqlite-shm"))]:
        attributes = kernel.GetFileAttributesW(str(path))
        attribute_error = ctypes.get_last_error() if attributes == 0xFFFFFFFF else None
        handle = kernel.CreateFileW(str(path), 0x40000000, 7, None, 3, 0x02000000, None)
        failed = handle == wintypes.HANDLE(-1).value
        error = ctypes.get_last_error() if failed else None
        if not failed:
            kernel.CloseHandle(handle)
        result.append({"name": path.name, "attributes": attributes,
                       "attributeError": attribute_error, "writeHandle": not failed,
                       "writeHandleError": error})
    return result


def startup_diagnostics(directory, child, last_error, observed):
    """Read bounded failure evidence without repairing or initializing metadata."""
    result = {"pid": child.pid, "returncode": child.poll(),
              "lastSqliteError": last_error, "lastObservedMetadata": observed}
    try:
        result["files"] = [{"name": entry.name, "size": entry.stat().st_size}
                           for entry in Path(directory).iterdir() if entry.is_file()][:20]
        if os.name == "nt":
            result["access"] = windows_data_access(directory)
            if child.poll() is None:
                command = (f"Get-Process -Id {int(child.pid)} -ErrorAction Stop | "
                           "Select-Object Id,Responding,MainWindowHandle,MainWindowTitle,CPU | ConvertTo-Json -Compress")
                process = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", command],
                                         capture_output=True, text=True, timeout=5,
                                         creationflags=subprocess.CREATE_NO_WINDOW, check=False)
                result["process"] = (process.stdout + process.stderr)[-2000:]
    except Exception as error:
        result["diagnosticError"] = str(error)
    return result


def output_tail(stream, limit=6000):
    stream.seek(0, os.SEEK_END)
    stream.seek(max(0, stream.tell() - limit))
    return stream.read().decode(errors="replace")


def windows_child_pids(parent, image):
    """Find only direct children of the probe process, without reading command lines."""
    import ctypes
    from ctypes import wintypes

    class Entry(ctypes.Structure):
        _fields_ = [
            ("dwSize", wintypes.DWORD), ("cntUsage", wintypes.DWORD),
            ("pid", wintypes.DWORD), ("heap", ctypes.c_size_t),
            ("module", wintypes.DWORD), ("threads", wintypes.DWORD),
            ("parent", wintypes.DWORD), ("priority", wintypes.LONG),
            ("flags", wintypes.DWORD), ("image", wintypes.WCHAR * 260),
        ]

    kernel = ctypes.WinDLL("kernel32.dll", use_last_error=True)
    kernel.CreateToolhelp32Snapshot.argtypes = [wintypes.DWORD, wintypes.DWORD]
    kernel.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    for function in (kernel.Process32FirstW, kernel.Process32NextW):
        function.argtypes = [wintypes.HANDLE, ctypes.POINTER(Entry)]
        function.restype = wintypes.BOOL
    snapshot = kernel.CreateToolhelp32Snapshot(0x2, 0)  # TH32CS_SNAPPROCESS
    if snapshot == wintypes.HANDLE(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        entry = Entry()
        entry.dwSize = ctypes.sizeof(entry)
        pids = []
        found = kernel.Process32FirstW(snapshot, ctypes.byref(entry))
        while found:
            if entry.parent == parent and entry.image.casefold() == image.casefold():
                pids.append(entry.pid)
            found = kernel.Process32NextW(snapshot, ctypes.byref(entry))
        error = ctypes.get_last_error()
        if error != 18:  # ERROR_NO_MORE_FILES
            raise ctypes.WinError(error)
        return pids
    finally:
        kernel.CloseHandle(snapshot)


def windows_browser_handles(parent, handles, image="msedgewebview2.exe"):
    """Pin the observed browser processes while the host is still alive."""
    import ctypes
    from ctypes import wintypes
    kernel = ctypes.WinDLL("kernel32.dll", use_last_error=True)
    kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    kernel.WaitForSingleObject.restype = wintypes.DWORD

    def exited(handle, timeout_ms):
        status = kernel.WaitForSingleObject(handle, timeout_ms)
        if status == 0xFFFFFFFF:
            raise ctypes.WinError(ctypes.get_last_error())
        return status == 0

    browsers = {}
    for pid in windows_child_pids(parent, image):
        handle = kernel.OpenProcess(0x00100000, False, pid)  # SYNCHRONIZE only
        if not handle:
            error = ctypes.get_last_error()
            if error == 87:  # Process disappeared between the snapshot and open.
                continue
            raise ctypes.WinError(error)
        handles.callback(kernel.CloseHandle, handle)
        if not exited(handle, 0):
            browsers[pid] = lambda timeout_ms, h=handle: exited(h, timeout_ms)
    return browsers


def observe_webview(child, handles, deadline):
    """Check once even if metadata initialization used the full startup budget."""
    while child.poll() is None:
        with ExitStack() as attempt:
            browsers = windows_browser_handles(child.pid, attempt)
            if browsers:
                handles.enter_context(attempt.pop_all())
                return browsers
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise RuntimeError("Packaged application did not start a WebView2 browser process")
        time.sleep(min(0.1, remaining))
    raise RuntimeError(f"Packaged application exited: {child.returncode}")


def wait_for_webview_exit(browsers, timeout=15):
    """All observed browsers share a single deadline. Never terminate a browser."""
    start = time.monotonic()
    pending = [pid for pid, exited in browsers.items() if not exited(0)]
    for pid in pending:
        remaining_ms = max(0, int((start + timeout - time.monotonic()) * 1000))
        if not browsers[pid](remaining_ms):
            raise RuntimeError(f"WebView2 process {pid} still running {timeout}s after host exit")
    elapsed_ms = round((time.monotonic() - start) * 1000)
    print(f"PASS WebView2 shutdown: observed={len(browsers)} pending={len(pending)} wait_ms={elapsed_ms}")


def verify(application, data_directory=None, use_default_data_directory=False, *, require_webview=False):
    application = Path(application).resolve(strict=True)
    if not application.is_file():
        raise RuntimeError("An executable file is required")
    existing = Path(data_directory).resolve(strict=True) if data_directory else None
    if use_default_data_directory and existing is None:
        raise RuntimeError("Default-path acceptance requires an existing preservation fixture")
    expected = metadata(existing / "stackcabin.sqlite") if existing else None
    if existing and (expected["schema"] != 1 or len(expected["projects"]) != 10 or not expected["settings"]):
        raise RuntimeError("An existing ten-project preservation fixture is required")
    context = nullcontext(str(existing)) if existing else tempfile.TemporaryDirectory(prefix="stackcabin packaged ทดสอบ ")
    # File-backed output cannot block the app on an unread pipe during startup.
    with context as directory, tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr, ExitStack() as handles:
        environment = {key: value for key, value in os.environ.items()
                       if key.upper() != "STACKCABIN_DATA_DIR"}
        if not use_default_data_directory:
            environment["STACKCABIN_DATA_DIR"] = directory
        launch = {"start_new_session": True}
        if os.name == "nt":
            hidden = subprocess.STARTUPINFO()
            hidden.dwFlags = subprocess.STARTF_USESHOWWINDOW
            hidden.wShowWindow = 0
            launch = {"startupinfo": hidden, "creationflags": subprocess.CREATE_NO_WINDOW}
        child = subprocess.Popen([str(application)], env=environment,
                                 stdout=stdout, stderr=stderr, **launch)
        last_error, observed = None, None
        browsers = {}
        try:
            database = Path(directory) / "stackcabin.sqlite"
            deadline = time.monotonic() + 45
            ready = False
            while time.monotonic() < deadline:
                if child.poll() is not None:
                    raise RuntimeError(f"Packaged application exited: {child.returncode}")
                if database.is_file():
                    try:
                        actual = metadata(database)
                        observed = {"schema": actual["schema"], "projects": len(actual["projects"]),
                                    "settings": len(actual["settings"])}
                        ready = actual == expected if expected else actual["schema"] == 1 and not actual["projects"]
                        if expected and not ready:
                            raise RuntimeError("Packaged application changed existing metadata during startup")
                        if expected and ready:
                            ready = has_metadata_handle(child.pid, database)
                    except sqlite3.Error as error:
                        last_error = {"message": str(error), "code": getattr(error, "sqlite_errorcode", None),
                                      "name": getattr(error, "sqlite_errorname", None)}
                if ready:
                    break
                time.sleep(0.1)
            if not ready:
                raise RuntimeError("Packaged application did not initialize its SQLite metadata")
            time.sleep(2)
            if child.poll() is not None:
                raise RuntimeError("Packaged application exited after initialization")
            if require_webview:
                browsers = observe_webview(child, handles, deadline)
            if expected and metadata(database) != expected:
                raise RuntimeError("Packaged application changed preserved metadata")
            if expected and not has_metadata_handle(child.pid, database):
                raise RuntimeError("Packaged application released the preserved metadata connection")
            if child.poll() is not None:
                raise RuntimeError(f"Packaged application exited: {child.returncode}")
            print("PASS normal packaged application remains alive with "
                  + ("all existing project metadata and settings unchanged" if expected else "real SQLite metadata in a Unicode/spaced directory"))
            if expected:
                print("PASS installed application process holds the existing metadata database open")
            if use_default_data_directory:
                print("PASS installed application uses the OS default data location without STACKCABIN_DATA_DIR")
        except Exception:
            print("Metadata startup diagnostics: " + json.dumps(startup_diagnostics(directory, child, last_error, observed)), file=sys.stderr)
            raise
        finally:
            failed = sys.exc_info()[0] is not None
            if child.poll() is None:
                if os.name == "nt":
                    child.terminate()
                else:
                    os.killpg(child.pid, signal.SIGTERM)
                try:
                    child.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    if os.name == "nt":
                        child.kill()
                    else:
                        os.killpg(child.pid, signal.SIGKILL)
                    child.wait(timeout=5)
            if failed:
                print("Packaged stdout tail: " + output_tail(stdout), file=sys.stderr)
                print("Packaged stderr tail: " + output_tail(stderr), file=sys.stderr)
        if browsers:
            wait_for_webview_exit(browsers)
        if expected and metadata(database) != expected:
            raise RuntimeError("Packaged application changed metadata during shutdown")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("application")
    parser.add_argument("--data-directory", help="Existing native-smoke preservation fixture; never deleted")
    parser.add_argument("--use-default-data-directory", action="store_true",
                        help="Check the existing fixture without overriding the application's OS default path")
    args = parser.parse_args()
    verify(args.application, args.data_directory, args.use_default_data_directory, require_webview=os.name == "nt")
