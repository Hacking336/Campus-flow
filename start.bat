@echo off
setlocal EnableExtensions EnableDelayedExpansion
title CampusFlow - Local Development

rem ============================================================
rem  CampusFlow one-click local launcher (Windows)
rem  API      : http://localhost:4318/api   (Express, server/index.js)
rem  Frontend : http://localhost:3000       (Vite dev server)
rem ============================================================

rem --- Always run from the folder that contains this file (spaces safe)
cd /d "%~dp0"
if errorlevel 1 (
  echo [ERROR] Could not open the project folder: "%~dp0"
  pause
  exit /b 1
)

set "API_PORT=4318"
set "WEB_PORT=3000"
set "API_HEALTH=http://localhost:%API_PORT%/api/health"
set "WEB_URL=http://localhost:%WEB_PORT%/"

echo ============================================================
echo   CAMPUSFLOW - Local Development Startup
echo ============================================================
echo   Project : %CD%
echo   API     : http://localhost:%API_PORT%/api
echo   Website : %WEB_URL%
echo ============================================================
echo.

rem ------------------------------------------------------------
rem  1. Node.js / npm
rem ------------------------------------------------------------
where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js was not found on PATH.
  echo         Install Node.js 22.5 or newer from https://nodejs.org/
  echo.
  pause
  exit /b 1
)
where npm >nul 2>&1
if errorlevel 1 (
  echo [ERROR] npm was not found on PATH.
  echo         Re-install Node.js (npm ships with it) and try again.
  echo.
  pause
  exit /b 1
)

set "NODE_RAW="
for /f "delims=" %%v in ('node -v 2^>nul') do set "NODE_RAW=%%v"
if not defined NODE_RAW (
  echo [ERROR] Could not read the Node.js version.
  pause
  exit /b 1
)
set "NODE_VER=%NODE_RAW:v=%"
for /f "tokens=1,2 delims=." %%a in ("%NODE_VER%") do (
  set "NODE_MAJOR=%%a"
  set "NODE_MINOR=%%b"
)
if not defined NODE_MAJOR set "NODE_MAJOR=0"
if not defined NODE_MINOR set "NODE_MINOR=0"

rem package.json requires node >= 22.5
if %NODE_MAJOR% LSS 22 goto node_too_old
if %NODE_MAJOR% EQU 22 if %NODE_MINOR% LSS 5 goto node_too_old
echo [OK] Node.js %NODE_RAW% detected (project requires >= 22.5)
goto node_ok

:node_too_old
echo [ERROR] Node.js %NODE_RAW% is too old. This project needs 22.5 or newer.
echo         Download it from https://nodejs.org/ and run this file again.
echo.
pause
exit /b 1

:node_ok

rem ------------------------------------------------------------
rem  2. Dependencies (install only when something is missing)
rem ------------------------------------------------------------
set "NEED_INSTALL=0"
if not exist "package.json" (
  echo [ERROR] package.json is missing from %CD%
  pause
  exit /b 1
)
if not exist "node_modules\vite\bin\vite.js" set "NEED_INSTALL=1"
if not exist "node_modules\express\package.json" set "NEED_INSTALL=1"
if not exist "node_modules\cors\package.json" set "NEED_INSTALL=1"
if not exist "node_modules\react\package.json" set "NEED_INSTALL=1"

if "%NEED_INSTALL%"=="0" (
  echo [OK] Dependencies already installed
  goto deps_ok
)

echo [WAIT] Dependencies are missing - installing them now...
if exist "package-lock.json" (
  call npm ci
) else (
  call npm install
)
if errorlevel 1 (
  echo.
  echo [ERROR] Dependency installation failed. See the npm output above.
  pause
  exit /b 1
)
echo [OK] Dependencies installed
goto deps_ok

:deps_ok

rem ------------------------------------------------------------
rem  3. Local-only environment (never the production Render API)
rem ------------------------------------------------------------
rem The Vite dev server proxies /api -> http://localhost:4318, so the
rem frontend uses the local backend as long as VITE_API_BASE is empty.
set "VITE_API_BASE="
set "VITE_BASE_PATH=/"
set "NODE_ENV="

rem ------------------------------------------------------------
rem  4. Backend
rem ------------------------------------------------------------
call :port_in_use %API_PORT%
if "%BUSY%"=="1" (
  call :http_ok "%API_HEALTH%"
  if "!HTTP_OK!"=="1" (
    echo [SKIP] Backend already running on port %API_PORT% - reusing it
    set "API_READY=1"
  ) else (
    echo [ERROR] Port %API_PORT% is already in use by another program,
    echo         and it is not answering %API_HEALTH%
    echo         Close that program (or stop it) and run this file again.
    echo         Nothing was killed automatically.
    echo.
    pause
    exit /b 1
  )
) else (
  echo [WAIT] Starting backend on port %API_PORT% ...
  start "CampusFlow API (port %API_PORT%)" /D "%~dp0" cmd /k node server\index.js
  set "API_READY=0"
)

rem ------------------------------------------------------------
rem  5. Frontend
rem ------------------------------------------------------------
call :port_in_use %WEB_PORT%
if "%BUSY%"=="1" (
  call :http_ok "%WEB_URL%"
  if "!HTTP_OK!"=="1" (
    echo [SKIP] Frontend already running on port %WEB_PORT% - reusing it
    set "WEB_READY=1"
  ) else (
    echo [ERROR] Port %WEB_PORT% is already in use by another program,
    echo         and it is not serving %WEB_URL%
    echo         Close that program and run this file again.
    echo         Nothing was killed automatically.
    echo.
    pause
    exit /b 1
  )
) else (
  echo [WAIT] Starting frontend on port %WEB_PORT% ...
  start "CampusFlow Frontend (port %WEB_PORT%)" /D "%~dp0" cmd /k npm run dev:frontend
  set "WEB_READY=0"
)

rem ------------------------------------------------------------
rem  6. Wait until both services answer
rem ------------------------------------------------------------
if "%API_READY%"=="0" (
  call :wait_http "%API_HEALTH%" 45
  if "!HTTP_OK!"=="1" (
    echo [OK] Backend started - %API_HEALTH%
  ) else (
    echo.
    echo [ERROR] The backend did not answer within 45 seconds.
    echo         Check the "CampusFlow API" window for the real error.
    echo         That window stays open so you can read it.
    echo.
    pause
    exit /b 1
  )
)

if "%WEB_READY%"=="0" (
  call :wait_http "%WEB_URL%" 90
  if "!HTTP_OK!"=="1" (
    echo [OK] Frontend started - %WEB_URL%
  ) else (
    echo.
    echo [ERROR] The frontend did not answer within 90 seconds.
    echo         Check the "CampusFlow Frontend" window for the real error.
    echo         That window stays open so you can read it.
    echo.
    pause
    exit /b 1
  )
)

rem ------------------------------------------------------------
rem  7. Local API connection check (frontend proxy -> backend)
rem ------------------------------------------------------------
call :http_ok "http://localhost:%WEB_PORT%/api/health"
if "!HTTP_OK!"=="1" (
  echo [OK] Frontend is using the local backend - http://localhost:%WEB_PORT%/api/health
) else (
  echo [WARN] The frontend is up but http://localhost:%WEB_PORT%/api/health did not answer.
  echo        The browser may still work; check the two service windows if API calls fail.
)

echo.
echo ============================================================
echo   [OK] CampusFlow is ready
echo ============================================================
echo   Website       : %WEB_URL%
echo   Backend health: %API_HEALTH%
echo.
echo   Keep the "CampusFlow API" and "CampusFlow Frontend" windows
echo   open while you work. Close them to stop the servers.
echo   To stop everything from here, run stop.bat.
echo ============================================================
echo.
echo Opening %WEB_URL% in your default browser...
start "" "%WEB_URL%"
echo.
pause
endlocal

goto :eof

rem ============================================================
rem  Subroutines
rem ============================================================

rem :port_in_use <port>  -> sets BUSY=1 when a TCP listener exists
:port_in_use
set "BUSY=0"
for /f "delims=" %%L in ('netstat -ano -p tcp ^| findstr /i "LISTENING" ^| findstr /c:":%~1 "') do set "BUSY=1"
exit /b 0

rem :http_ok <url>  -> sets HTTP_OK=1 when the URL answers 2xx/3xx/4xx
:http_ok
set "HTTP_OK=0"
where curl >nul 2>&1
if errorlevel 1 goto :http_ok_ps
curl -s -o nul --max-time 5 "%~1" >nul 2>&1
if not errorlevel 1 set "HTTP_OK=1"
exit /b 0

:http_ok_ps
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 '%~1'; if ($r.StatusCode -lt 500) { exit 0 } else { exit 1 } } catch { if ($_.Exception.Response) { exit 0 } else { exit 1 } }" >nul 2>&1
if not errorlevel 1 set "HTTP_OK=1"
exit /b 0

rem :wait_http <url> <seconds>  -> sets HTTP_OK=1 when the URL finally answers
:wait_http
set /a WAITED=0
:wait_http_loop
call :http_ok "%~1"
if "!HTTP_OK!"=="1" exit /b 0
set /a WAITED+=1
if %WAITED% GEQ %~2 exit /b 1
timeout /t 1 /nobreak >nul
goto wait_http_loop
