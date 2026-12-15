@echo off
setlocal EnableExtensions EnableDelayedExpansion
title CampusFlow - Local Development

rem ============================================================
rem  CampusFlow one-click local launcher (Windows)
rem  Database : PostgreSQL on 127.0.0.1:55432 (folder .pgdata)
rem  API      : http://localhost:4318/api   (Express, server/main.js)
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
set "DB_PORT=55432"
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
  echo         Re-install Node.js - npm ships with it - and try again.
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
echo [OK] Node.js %NODE_RAW% detected - this project needs 22.5 or newer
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
if not exist "scripts\local-db.mjs" (
  echo [ERROR] This folder is the old version of CampusFlow: it has no local database.
  echo         Use the folder from the postgres-migration branch and run its start.bat.
  echo.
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
rem  3. VS Code extension that shows the live database
rem ------------------------------------------------------------
rem Installs the Microsoft "PostgreSQL" extension once, if VS Code is on PATH.
rem It is optional: the app runs without it.
where code >nul 2>&1
if errorlevel 1 (
  echo [SKIP] VS Code not found on PATH - the database extension is not installed
  goto extension_ok
)
code --list-extensions 2>nul | findstr /i /c:"ms-ossdata.vscode-pgsql" >nul 2>&1
if not errorlevel 1 (
  echo [OK] VS Code database extension already installed
  goto extension_ok
)
echo [WAIT] Installing the VS Code PostgreSQL extension ...
call code --install-extension ms-ossdata.vscode-pgsql >nul 2>&1
if errorlevel 1 (
  echo [WARN] Could not install the extension automatically.
  echo        In VS Code open Extensions, search "PostgreSQL" by Microsoft, and install it.
) else (
  echo [OK] VS Code PostgreSQL extension installed
  echo      In VS Code open the PostgreSQL panel and add this connection:
  echo      host 127.0.0.1  port %DB_PORT%  user postgres
  echo      password postgres  database campusflow
)

:extension_ok

rem ------------------------------------------------------------
rem  4. Local database (PostgreSQL, works with no internet)
rem ------------------------------------------------------------
rem The app needs PostgreSQL. When DATABASE_URL is not set, this starts the
rem database kept in .pgdata\ (port 55432) and lets the API use it.
if not defined DATABASE_URL (
  set "DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:%DB_PORT%/campusflow"
  set "LOCAL_DB=1"
) else (
  echo [OK] Using the DATABASE_URL from your environment
  set "LOCAL_DB="
)
if not defined LOCAL_DB (
  echo [SKIP] The local database is not needed - DATABASE_URL is already set
  goto database_ok
)

call :port_in_use %DB_PORT%
if "%BUSY%"=="1" (
  echo [SKIP] Database already running on port %DB_PORT% - reusing it
  goto database_ok
)

echo [WAIT] Starting the local database on port %DB_PORT% ...
start "CampusFlow Database (port %DB_PORT%)" /D "%~dp0" cmd /k npm run db:local
call :wait_port %DB_PORT% 90
if "%BUSY%"=="1" (
  echo [OK] Database running - %DATABASE_URL%
  goto database_ok
)

echo.
echo [ERROR] The database did not start within 90 seconds.
echo         Check the "CampusFlow Database" window for the real error.
echo         That window stays open so you can read it.
echo.
pause
exit /b 1

:database_ok

rem ------------------------------------------------------------
rem  5. Local-only environment (never the production Render API)
rem ------------------------------------------------------------
rem The Vite dev server proxies /api -> http://localhost:4318, so the
rem frontend uses the local backend as long as VITE_API_BASE is empty.
set "VITE_API_BASE="
set "VITE_BASE_PATH=/"
set "NODE_ENV="

rem ------------------------------------------------------------
rem  6. Backend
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
    echo         Close that program, or stop it, and run this file again.
    echo         Nothing was killed automatically.
    echo.
    pause
    exit /b 1
  )
) else (
  echo [WAIT] Starting backend on port %API_PORT% ...
  start "CampusFlow API (port %API_PORT%)" /D "%~dp0" cmd /k node server\main.js
  set "API_READY=0"
)

rem ------------------------------------------------------------
rem  7. Frontend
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
rem  8. Wait until both services answer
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
rem  9. Local API connection check (frontend proxy -> backend)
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
echo   Database      : PostgreSQL on 127.0.0.1:%DB_PORT% (folder .pgdata)
echo.
echo   Database login for VS Code: host 127.0.0.1  port %DB_PORT%
echo                               user postgres  password postgres
echo                               database campusflow
echo.
echo   Keep the "CampusFlow Database", "CampusFlow API" and
echo   "CampusFlow Frontend" windows open while you work.
echo   To stop everything, run stop.bat.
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

rem :wait_port <port> <seconds>  -> sets BUSY=1 when the port finally listens
:wait_port
set /a WAITED=0
:wait_port_loop
call :port_in_use %~1
if "!BUSY!"=="1" exit /b 0
set /a WAITED+=1
if %WAITED% GEQ %~2 exit /b 1
timeout /t 1 /nobreak >nul
goto wait_port_loop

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
