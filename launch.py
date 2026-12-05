import os
import socket
import subprocess
import sys
import time
import webbrowser

HOST = "127.0.0.1"
PORT = 8123
URL = f"http://localhost:{PORT}/"
APP_DIR = os.path.dirname(os.path.abspath(__file__))


def is_server_running() -> bool:
    try:
        with socket.create_connection((HOST, PORT), timeout=0.3):
            return True
    except OSError:
        return False


def start_server() -> None:
    pythonw_exe = sys.executable
    if pythonw_exe.lower().endswith("python.exe"):
        candidate = pythonw_exe[:-10] + "pythonw.exe"
        if os.path.exists(candidate):
            pythonw_exe = candidate

    flags = 0
    if sys.platform == "win32":
        flags = subprocess.CREATE_NO_WINDOW | subprocess.DETACHED_PROCESS

    subprocess.Popen(
        [pythonw_exe, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"],
        cwd=APP_DIR,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=flags,
        close_fds=True,
    )


def open_app_window() -> None:
    candidates = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    ]
    for browser in candidates:
        if os.path.exists(browser):
            subprocess.Popen(
                [browser, f"--app={URL}"],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            return
    webbrowser.open(URL)


def main() -> None:
    if not is_server_running():
        start_server()
        deadline = time.time() + 3.0
        while time.time() < deadline:
            if is_server_running():
                break
            time.sleep(0.1)
    open_app_window()


if __name__ == "__main__":
    main()
