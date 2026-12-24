@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Zainstaluj Node.js LTS ze strony https://nodejs.org i uruchom ponownie.
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo Instalowanie zaleznosci...
  call npm install
  if errorlevel 1 (
    echo Nie udalo sie zainstalowac zaleznosci.
    pause
    exit /b 1
  )
)

echo Uruchamianie Panelu OSP...
start "" "http://localhost:3780"
node server\index.js
