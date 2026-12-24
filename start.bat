@echo off
setlocal EnableExtensions
if "%~1"=="" (
  cd /d "%~dp0"
  copy /y "%~f0" "%TEMP%\panel-osp-start.bat" >nul
  if not errorlevel 1 (
    call "%TEMP%\panel-osp-start.bat" "%~dp0"
    exit /b %ERRORLEVEL%
  )
) else (
  cd /d "%~1"
)

where node >nul 2>nul
if errorlevel 1 (
  echo Zainstaluj Node.js LTS ze strony https://nodejs.org i uruchom ponownie.
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo Nie znaleziono npm. Zainstaluj Node.js LTS ze strony https://nodejs.org i uruchom ponownie.
  pause
  exit /b 1
)

echo Sprawdzanie i aktualizacja zaleznosci npm...
call npm install --no-audit --no-fund --fetch-retries=1 --fetch-timeout=20000
if errorlevel 1 (
  echo Nie udalo sie zainstalowac zaleznosci npm.
  node -e "require('express'); require('multer'); require('qrcode')" >nul 2>nul
  if errorlevel 1 (
    pause
    exit /b 1
  )
  echo Uruchamiam aplikacje z juz zainstalowanymi pakietami.
)

call npm update --no-save --no-package-lock --no-audit --no-fund --fetch-retries=1 --fetch-timeout=20000
if errorlevel 1 (
  echo Nie udalo sie zaktualizowac zaleznosci npm.
  node -e "require('express'); require('multer'); require('qrcode')" >nul 2>nul
  if errorlevel 1 (
    pause
    exit /b 1
  )
  echo Uruchamiam aplikacje z juz zainstalowanymi pakietami.
)

node -e "require('express'); require('multer'); require('qrcode')" >nul 2>nul
if errorlevel 1 (
  echo Zaleznosci npm sa niekompletne. Uruchom ponownie start.bat.
  pause
  exit /b 1
)

node -e "fetch('http://127.0.0.1:3780/api/status').then(function(r){process.exit(r.ok?0:1)}).catch(function(){process.exit(1)})" >nul 2>nul
if not errorlevel 1 (
  echo Panel OSP jest juz uruchomiony.
  start "" "http://localhost:3780"
  exit /b 0
)

:run_server
echo Uruchamianie Panelu OSP...
start "" "http://localhost:3780"
node server\index.js
set "EXITCODE=%ERRORLEVEL%"
if "%EXITCODE%"=="75" (
  echo Ponowne uruchamianie po aktualizacji...
  goto run_server
)
node -e "fetch('http://127.0.0.1:3780/api/status').then(function(r){process.exit(r.ok?0:1)}).catch(function(){process.exit(1)})" >nul 2>nul
if not errorlevel 1 (
  echo Panel OSP dziala.
  pause
  exit /b 0
)
if not "%EXITCODE%"=="0" (
  echo Aplikacja zatrzymala sie z bledem.
  echo Jesli port 3780 jest zajety, zamknij poprzednie okno Panelu OSP i uruchom start.bat ponownie.
)
pause
exit /b %EXITCODE%
