@echo off
setlocal EnableExtensions
cd /d "%~dp0"

set "API_PORT=4318"

echo ============================================================
echo   CAMPUSFLOW JAVA - Stopping local server
echo ============================================================
echo.

set "FOUND=0"
for /f "tokens=5" %%P in ('netstat -ano -p tcp ^| findstr /i "LISTENING" ^| findstr /c:":%API_PORT% "') do (
  if not "%%P"=="0" (
    echo [WAIT] Stopping process on port %API_PORT% ^(PID %%P^) ...
    taskkill /PID %%P /T /F >nul 2>&1
    if not errorlevel 1 (
      echo [OK] Stopped PID %%P
      set "FOUND=1"
    ) else (
      echo [ERROR] Could not stop PID %%P
    )
  )
)

if "%FOUND%"=="0" (
  echo [SKIP] Nothing was listening on port %API_PORT%
) else (
  echo.
  echo [OK] CampusFlow Java stopped
)
echo.
pause
endlocal
