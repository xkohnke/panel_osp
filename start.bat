@echo off
setlocal
cd /d "%~dp0"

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
call npm install
if errorlevel 1 (
  echo Nie udalo sie zainstalowac zaleznosci npm.
  node -e "require('express'); require('multer'); require('qrcode')" >nul 2>nul
  if errorlevel 1 (
    pause
    exit /b 1
  )
  echo Uruchamiam aplikacje z juz zainstalowanymi pakietami.
)

call npm update --no-save --no-package-lock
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

echo Uruchamianie Panelu OSP...
start "" "http://localhost:3780"
node server\index.js
