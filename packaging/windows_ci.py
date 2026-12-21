"""Exercise the actual GUI installer on a fresh hosted Windows test account only."""
import ctypes as c
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time
from urllib.request import Request, urlopen

if os.name != 'nt' or os.getenv('GITHUB_ACTIONS') != 'true' or os.getenv('RUNNER_ENVIRONMENT') != 'github-hosted':
    raise SystemExit('Requires a disposable GitHub-hosted Windows runner')

spec = json.loads(Path('ace-studio/pc-release.json').read_text())
version = spec['version']
root = Path(os.environ['LOCALAPPDATA']) / 'MelodyGongbang' / 'StudioPC' / f'Preview-{version}'
assert not root.exists()
exe = Path('preview/MelodyGongbang_Setup_x64.exe').resolve()
assert hashlib.sha256(exe.read_bytes()).hexdigest() in Path('preview/index.html').read_text(encoding='utf8')
ui = c.windll.user32
callback = c.WINFUNCTYPE(c.c_int, c.c_void_p, c.c_ssize_t)
ui.GetDlgItem.restype = c.c_void_p
ui.GetParent.restype = c.c_void_p

# Hosted accounts may have no interactive Explorer session yet.
for folder_id in (2, 16):
    folder = c.create_unicode_buffer(260)
    assert c.windll.shell32.SHGetFolderPathW(None, folder_id | 0x8000, None, 0, folder) == 0
    assert Path(folder.value).is_dir()

def install(buttons, expected):
    # Only answer message boxes belonging to this exact setup process.
    with subprocess.Popen([str(exe)]) as process:
        seen = set()
        ok = {}
        @callback
        def describe(child, unused):
            label = c.create_unicode_buffer(512)
            ui.SendMessageW(c.c_void_p(child), 13, len(label), label)
            if label.value.replace('&','') == 'OK':
                ok[ui.GetParent(c.c_void_p(child))] = child
            print('Dialog', ui.GetDlgCtrlID(c.c_void_p(child)), ascii(label.value)[:30], flush=True)
            return 1
        @callback
        def visit(hwnd, unused):
            handle = c.c_void_p(hwnd)
            pid = c.c_ulong()
            ui.GetWindowThreadProcessId(handle, c.byref(pid))
            if pid.value == process.pid and buttons and ui.IsWindowVisible(handle):
                if hwnd not in seen:
                    seen.add(hwnd)
                    ui.EnumChildWindows(handle, describe, 0)
                button = ok.get(hwnd) if buttons[0]==1 else ui.GetDlgItem(handle, buttons[0])
                if button and ui.IsWindowEnabled(c.c_void_p(button)):
                    print('Choose', buttons[0], flush=True)
                    ui.SendMessageW(handle, 0x111, ui.GetDlgCtrlID(c.c_void_p(button)), c.c_void_p(button))
                    buttons.pop(0)
                    return 0
            return 1
        try:
            for _ in range(120):
                if process.poll() is not None:
                    break
                ui.EnumWindows(visit, 0)
                time.sleep(.2)
            assert process.wait(timeout=3) == expected and not buttons
        finally:
            if process.poll() is None:
                process.kill()

install([7], 0)
assert not root.exists()
install([6, 6, 1], 0)
install([6, 1], 2)
for path, digest in spec['files'].items():
    data = (root/path).read_bytes().replace(b'\r\n', b'\n').rstrip(b'\n') + b'\n'
    assert hashlib.sha256(data).hexdigest() == digest, path
for folder_id in (2, 16):
    buf = c.create_unicode_buffer(260)
    assert c.windll.shell32.SHGetFolderPathW(None, folder_id, None, 0, buf) == 0
    shortcut = Path(buf.value)/f'MelodyGongbang Preview {version}.exe'
    assert shortcut.is_file()
print('Verified cancel, install, duplicate protection, payload, start and desktop icons', version, flush=True)
origin = 'http://127.0.0.1:8765'
with subprocess.Popen([str(shortcut)]) as launcher:
    try:
        for _ in range(60):
            try:
                with urlopen(origin+'/', timeout=3) as page:
                    assert str(version).encode() in page.read()
                break
            except OSError:
                time.sleep(1)
        else:
            raise TimeoutError('Studio did not start')
        with urlopen(Request(origin+'/studio-exit', data=b'', headers={
                'Origin': origin, 'X-Melody-Exit': '1'}), timeout=5) as reply:
            assert reply.status == 200
        assert launcher.wait(timeout=12) == 0
    finally:
        if launcher.poll() is None:
            launcher.kill()
print('Verified installed studio startup and exit')
