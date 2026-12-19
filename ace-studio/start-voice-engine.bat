@echo off
setlocal
set "ROOT=%LOCALAPPDATA%\MelodyGongbang"
set "VOICE=%ROOT%\VoiceEngine\Applio"
set "DATASET=%ROOT%\VoiceDataset\MyVoice"
if not exist "%VOICE%" (
  mkdir "%VOICE%" || goto fail
)
if not exist "%DATASET%" (
  mkdir "%DATASET%" || goto fail
)
if not exist "%VOICE%\." goto fail
if not exist "%DATASET%\." goto fail
echo.
echo MelodyGongbang - Personal Voice Engine
echo Dataset: "%DATASET%"
echo Engine:  "%VOICE%"
echo.
echo Copy only authorized, dry vocal WAV files into the dataset folder.
echo Close ACE-Step generation and any other GPU-heavy apps before training.
if not exist "%VOICE%\run-applio.bat" goto download
if not exist "%VOICE%\env\python.exe" goto download
echo Launching installed portable Applio. Use the local URL printed by the engine.
echo Do not enable public sharing.
set "CUDA_VISIBLE_DEVICES="
pushd "%VOICE%"
call run-applio.bat
set "CODE=%ERRORLEVEL%"
popd
echo Applio exited with code %CODE%.
pause
exit /b %CODE%
:download
echo [SETUP] Portable Applio was not found in the expected folder.
echo Download ONE Windows Compiled ZIP from the official package directory.
echo Extract the contents so run-applio.bat and env are directly inside:
echo "%VOICE%"
echo Then run this launcher again. No ACE-Step files are changed.
start "" explorer "%VOICE%"
start "" explorer "%DATASET%"
start "" "https://huggingface.co/IAHispano/Applio/tree/main/Compiled/Windows"
pause
exit /b 0
:fail
echo [ERROR] Unable to create the personal voice folders.
pause
exit /b 1
