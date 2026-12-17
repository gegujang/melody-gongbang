@echo off
setlocal
rem Low-VRAM CUDA profile for GTX 1650 SUPER (4 GB) and similar GPUs.
rem ACE-Step automatically configures quantization according to available VRAM.
set "ACESTEP_DEVICE=cuda"
set "ACESTEP_INIT_LLM=false"
set "ACESTEP_LM_BACKEND=pt"
set "ACESTEP_OFFLOAD_TO_CPU=true"
set "ACESTEP_OFFLOAD_DIT_TO_CPU=true"
set "ACESTEP_USE_FLASH_ATTENTION=false"
echo Low-VRAM mode: Standard Turbo / LM disabled / CPU offload.
echo Close any previous ACE-Step server before starting.
echo Test one 10-30 second song before attempting longer songs.
call "%~dp0start-windows.bat"
exit /b %errorlevel%
