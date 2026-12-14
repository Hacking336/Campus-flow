@echo off
setlocal EnableExtensions EnableDelayedExpansion
title CampusFlow - Stop Local Servers

cd /d "%~dp0"

set "API_PORT=4318"
set "WEB_PORT=3000"
set "DB_PORT=55432"

echo ============================================================
echo   CAMPUSFLOW - Stopping local development servers
echo ============================================================
echo.

set "FOUND=0"

call :stop_port %WEB_PORT% "Frontend"
call :stop_port %API_PORT% "Backend"
call :stop_port %DB_PORT% "Database"

if "%FOUND%"=="0" (
  echo [SKIP] Nothing was listening on ports %WEB_PORT%, %API_PORT% or %DB_PORT%
) else (
  echo.
  echo [OK] CampusFlow local servers stopped
)
echo.
pause
endlocal
goto :eof

rem :stop_port <port> <label> - stops only the PID listening on that port
:stop_port
set "KILLED=0"
for /f "tokens=5" %%P in ('netstat -ano -p tcp ^| findstr /i "LISTENING" ^| findstr /c:":%~1 "') do (
  if not "%%P"=="0" (
    echo [WAIT] Stopping %~2 on port %~1 ^(PID %%P^) ...
    taskkill /PID %%P /T /F >nul 2>&1
    if not errorlevel 1 (
      echo [OK] Stopped %~2 ^(PID %%P^)
      set "KILLED=1"
      set "FOUND=1"
    ) else (
      echo [ERROR] Could not stop PID %%P on port %~1 - close its window manually.
    )
  )
)
if "%KILLED%"=="0" echo [SKIP] Nothing running on port %~1
exit /b 0
