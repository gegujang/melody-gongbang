@echo off
setlocal
if /I "%~1"=="--desktop" goto desktop
cd /d "%~dp0ace-studio" || exit /b 1
where uv >nul 2>nul
if errorlevel 1 goto python
if exist "%LOCALAPPDATA%\MelodyGongbang\ACE-Step-1.5\pyproject.toml" (
  call start-windows-cpu.bat
  exit /b
)
echo Studio editor mode. ACE-Step is not installed.
uv run --no-project --python 3.11 python local_bridge.py
if errorlevel 1 pause
exit /b
:python
where py >nul 2>nul
if errorlevel 1 goto plain
echo Studio editor mode. AI composition requires uv and ACE-Step.
py -3 local_bridge.py
if errorlevel 1 pause
exit /b
:plain
where python >nul 2>nul
if errorlevel 1 goto web
python -c "import sys;sys.exit(sys.version_info < (3,9))" >nul 2>nul
if errorlevel 1 goto web
python local_bridge.py
if errorlevel 1 pause
exit /b
:web
echo No Python or uv detected. Open the web preview in your browser?
choice /C YN /N /M "Y / N: "
if errorlevel 2 exit /b
start "" "https://gegujang.github.io/melody-gongbang/preview/"
exit /b 0

:desktop
set "MG_DESKTOP=1"
cd /d "%~dp0ace-studio" || exit /b 1
where uv >nul 2>nul
if errorlevel 1 goto desktop_python
if exist "%LOCALAPPDATA%\MelodyGongbang\ACE-Step-1.5\pyproject.toml" goto desktop_engine
uv run --no-project --python 3.11 python local_bridge.py <nul >nul 2>&1
exit /b %errorlevel%
:desktop_engine
call start-windows-cpu.bat <nul >nul 2>&1
exit /b %errorlevel%
:desktop_python
where py >nul 2>nul
if errorlevel 1 goto desktop_plain
py -3 local_bridge.py <nul >nul 2>&1
exit /b %errorlevel%
:desktop_plain
python local_bridge.py <nul >nul 2>&1
exit /b %errorlevel%
