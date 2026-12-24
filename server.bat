@echo off
rem ============================================
rem  Кото-Войны: локальный сервер + запуск игры
rem  Требуется Node.js и `npm install -g peer`
rem ============================================
cd /d "%~dp0"

set "NODEEXE=%ProgramFiles%\nodejs\node.exe"
set "PEERSERVER=%APPDATA%\npm\node_modules\peer\dist\bin\peerjs.js"

if not exist "%NODEEXE%" (
  echo [!] Node.js не найден. Установи: winget install OpenJS.NodeJS.LTS
  pause
  exit /b 1
)
if not exist "%PEERSERVER%" (
  echo [!] PeerServer не найден. Установи: npm install -g peer
  pause
  exit /b 1
)

rem поднимаем сервер, если он ещё не поднят
rem --allow_discovery: REST GET /catwars/peerjs/peers — список пиров для
rem «открытых комнат» в меню подключения (без флага список недоступен,
rem вход по коду работает как раньше)
netstat -an | findstr ":9000 " | findstr "LISTENING" >nul 2>&1
if errorlevel 1 (
  start "PeerServer CatWars" /min "%NODEEXE%" "%PEERSERVER%" --port 9000 --path /catwars --allow_discovery
  timeout /t 1 /nobreak >nul
  echo [ok] PeerServer запущен на ws://localhost:9000/catwars
) else (
  echo [ok] PeerServer уже работает на порту 9000
)

set "GAMEURL=file:///%CD:\=/%/index.html?peer=ws://localhost:9000/catwars"
echo [ok] Открываю игру: %GAMEURL%
start "" "%GAMEURL%"