@echo off
setlocal
where git >nul 2>nul || (echo Install Git for Windows first. & pause & exit /b 1)
where uv >nul 2>nul || (echo Install uv first: https://docs.astral.sh/uv/getting-started/installation/ & pause & exit /b 1)
set "ENGINE=%LOCALAPPDATA%\MelodyGongbang\ACE-Step-1.5"
if not exist "%ENGINE%\pyproject.toml" (
  git clone https://github.com/ACE-Music/ACE-Step-1.5.git "%ENGINE%"
  if errorlevel 1 (pause & exit /b 1)
)
set "ACESTEP_API_HOST=127.0.0.1"
set "ACESTEP_API_PORT=8001"
set "ACESTEP_CONFIG_PATH=acestep-v15-turbo"
set "ACESTEP_API_WORKERS=1"
echo First run may download several GB. Keep both windows open.
start "ACE-Step API" /D "%ENGINE%" cmd /k uv run acestep-api
uv run --no-project --python 3.11 python "%~dp0local_bridge.py"
pause
