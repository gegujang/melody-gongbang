@echo off
setlocal
cd /d "%~dp0"
set "ENGINE=%LOCALAPPDATA%\MelodyGongbang\ACE-Step-1.5"
if not exist "%ENGINE%\pyproject.toml" (
  echo [ERROR] Existing ACE-Step installation was not found. Run start-windows.bat first.
  pause
  exit /b 1
)
if not exist "%~dp0local_bridge.py" (
  echo [ERROR] Put this file in the existing ace-studio folder.
  pause
  exit /b 1
)
where uv >nul 2>nul
if errorlevel 1 (
  echo [ERROR] uv is not found. Open a new terminal or repair the uv installation.
  pause
  exit /b 1
)
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 8001,8765 -State Listen -ErrorAction SilentlyContinue) { exit 1 }"
if errorlevel 1 (
  echo [ERROR] Port 8001 or 8765 is in use. Close the existing ACE-Step API and Studio windows first.
  pause
  exit /b 1
)
echo.
echo MelodyGongbang - CPU Float32 Studio
echo [1] Stable profile - keep default CPU thread settings
echo [2] Benchmark profile - 10 CPU threads
echo [3] Benchmark profile - 20 CPU threads
echo.
choice /C 123 /N /M "Choose 1, 2, or 3: "
if errorlevel 3 goto threads20
if errorlevel 2 goto threads10
goto settings
:threads20
set "OMP_NUM_THREADS=20"
set "MKL_NUM_THREADS=20"
goto settings
:threads10
set "OMP_NUM_THREADS=10"
set "MKL_NUM_THREADS=10"
:settings
set "CUDA_VISIBLE_DEVICES=-1"
set "ACESTEP_DEVICE=cpu"
set "ACESTEP_DTYPE=float32"
set "ACESTEP_OFFLOAD_TO_CPU=false"
set "ACESTEP_OFFLOAD_DIT_TO_CPU=false"
set "ACESTEP_USE_FLASH_ATTENTION=false"
set "ACESTEP_INIT_LLM=false"
set "ACESTEP_GENERATION_TIMEOUT=7200"
set "ACESTEP_API_HOST=127.0.0.1"
set "ACESTEP_API_PORT=8001"
set "ACESTEP_CONFIG_PATH=acestep-v15-turbo"
set "ACESTEP_API_WORKERS=1"
echo.
echo [INFO] CPU Float32 / Turbo / LM disabled / 120 minute generation timeout
echo [INFO] OMP_NUM_THREADS=%OMP_NUM_THREADS% MKL_NUM_THREADS=%MKL_NUM_THREADS%
echo [INFO] Existing model files will be reused.
echo [INFO] Keep both windows open. Wait until the API shows Uvicorn running.
start "ACE-Step API - CPU Float32" /D "%ENGINE%" cmd /k uv run acestep-api
uv run --no-project --python 3.11 python "%~dp0local_bridge.py"
pause
