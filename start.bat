@echo off
title CampusFlow Local Development
cd /d "%~dp0"

echo ==========================================
echo  CampusFlow Local Development Startup
echo ==========================================

echo.
echo [1] Starting API Server (port 4318)
echo [2] Starting Vite Dev Server (port 3000)
echo.

set /p choice="Enter choice (1 or 2, or press Enter for both): "

if "%choice%"=="1" goto start-api
if "%choice%"=="2" goto start-vite
if not defined choice goto start-both

:start-api
echo Starting API Server...
node server\index.js
goto eof

:start-vite
echo Starting Vite Dev Server...
npm run dev
goto eof

:start-both
echo.
echo Starting API Server (port 4318)...
start "API" cmd /k "node server\index.js"
echo.
echo Starting Vite Dev Server (port 3000)...
start "Vite" cmd /k "npm run dev"
echo.
echo ==========================================
echo  Open your browser at http://localhost:3000
echo ==========================================
timeout /t 3 >nul
echo Opening browser...
start "" http://localhost:3000
goto eof

:eof
echo.
echo Process finished.
pause