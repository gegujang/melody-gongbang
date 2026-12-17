@echo off
setlocal
cd /d "%~dp0"
title MelodyGongbang - Windows AI Studio Setup
echo This setup checks Git and uv, then starts the 4 GB NVIDIA profile.
echo It downloads the official ACE-Step project and model on first launch.
echo No paid service or API key is needed for local use.
powershell -NoProfile -Command "$p = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent()); if ($p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {exit 1} else {exit 0}"
if errorlevel 1 goto elevated
if not exist "%~dp0start-windows-low-vram.bat" goto missing_files
if not exist "%~dp0local_bridge.py" goto missing_files
if not exist "%~dp0studio.js" goto missing_files
call :refresh_path
where git >nul 2>nul
if errorlevel 1 (
  where winget >nul 2>nul
  if errorlevel 1 goto no_winget
  echo Git for Windows is required.
  choice /C YN /N /M "Install Git using Windows Package Manager? [Y/N] "
  if errorlevel 2 goto cancelled
  winget install --id Git.Git -e --source winget
  if not errorlevel 0 goto failed
  if errorlevel 1 goto failed
)
where uv >nul 2>nul
if errorlevel 1 (
  where winget >nul 2>nul
  if errorlevel 1 goto no_winget
  echo The uv Python package manager is required.
  choice /C YN /N /M "Install uv using Windows Package Manager? [Y/N] "
  if errorlevel 2 goto cancelled
  winget install --id astral-sh.uv -e --source winget
  if not errorlevel 0 goto failed
  if errorlevel 1 goto failed
)
call :refresh_path
where git >nul 2>nul || goto restart_needed
where uv >nul 2>nul || goto restart_needed
where nvidia-smi >nul 2>nul
if not errorlevel 1 nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv
echo Starting ACE-Step Standard Turbo. First download may take a long time.
call "%~dp0start-windows-low-vram.bat"
exit /b %errorlevel%
:refresh_path
set "PATH=%PATH%;%ProgramFiles%\Git\cmd;%LOCALAPPDATA%\Programs\Git\cmd;%LOCALAPPDATA%\Microsoft\WinGet\Links;%USERPROFILE%\.local\bin"
exit /b 0
:elevated
echo Please close this window and run setup by double-clicking normally.
echo Do NOT use Run as administrator. WinGet user-scope packages need a normal user session.
goto end_error
:missing_files
echo Extract the complete MelodyGongbang ZIP before running this file.
goto end_error
:no_winget
echo Windows Package Manager is not available. Install Git and uv manually:
echo https://git-scm.com/install/windows
echo https://docs.astral.sh/uv/getting-started/installation/
goto end_error
:restart_needed
echo Installation finished but command PATH has not refreshed.
echo Close this window and open this setup again. If needed, sign out and back in.
goto end_error
:failed
echo Installation did not complete. Review the installer message above.
goto end_error
:cancelled
echo Installation cancelled. No further setup will run.
:end_error
pause
exit /b 1
