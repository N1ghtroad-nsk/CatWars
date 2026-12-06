@echo off
chcp 65001 >nul
cd /d "%~dp0"

set PORT=%~1
if "%PORT%"=="" set PORT=8000

echo.
echo  Serving folder: %CD%
echo  Local URL:      http://localhost:%PORT%
echo  LAN access:     http://^<your-ip^>:%PORT%   (see ipconfig, IPv4)
echo.

if exist "%~dp0serve.py" (
    python "%~dp0serve.py" %PORT%
) else (
    python -m http.server %PORT%
)
pause
