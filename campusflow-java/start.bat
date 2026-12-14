@echo off
setlocal EnableExtensions EnableDelayedExpansion
title CampusFlow Java - Local Development

rem ============================================================
rem  CampusFlow Java backend launcher (Windows)
rem  API : http://localhost:4318/api   (Spring Boot)
rem  Run from the campusflow-java folder. Works in VS Code terminal.
rem ============================================================

cd /d "%~dp0"
if errorlevel 1 (
  echo [ERROR] Could not open the project folder: "%~dp0"
  pause
  exit /b 1
)

set "API_PORT=4318"
set "API_HEALTH=http://localhost:%API_PORT%/api/health"

echo ============================================================
echo   CAMPUSFLOW JAVA - Local Development Startup
echo ============================================================
echo   Project : %CD%
echo   API     : http://localhost:%API_PORT%/api
echo ============================================================
echo.

rem ------------------------------------------------------------
rem  1. Find a JDK (21 or newer)
rem ------------------------------------------------------------
if not defined JAVA_HOME (
  if exist "C:\Program Files\Apache NetBeans\jdk\bin\java.exe" (
    set "JAVA_HOME=C:\Program Files\Apache NetBeans\jdk"
  )
)
if not defined JAVA_HOME (
  for /d %%D in ("C:\Program Files\Java\jdk*") do (
    if not defined JAVA_HOME if exist "%%D\bin\java.exe" set "JAVA_HOME=%%D"
  )
)
if not defined JAVA_HOME (
  for /d %%D in ("C:\Program Files\Eclipse Adoptium\jdk*") do (
    if not defined JAVA_HOME if exist "%%D\bin\java.exe" set "JAVA_HOME=%%D"
  )
)
if not defined JAVA_HOME (
  for /d %%D in ("C:\Program Files\Microsoft\jdk*") do (
    if not defined JAVA_HOME if exist "%%D\bin\java.exe" set "JAVA_HOME=%%D"
  )
)

rem If java is already on PATH, use it
where java >nul 2>&1
if not errorlevel 1 if not defined JAVA_HOME (
  for /f "delims=" %%J in ('where java') do set "JAVA_HOME=%%~dpJ.."
)

if not defined JAVA_HOME (
  echo [ERROR] No JDK found.
  echo         Install JDK 21+ or set JAVA_HOME, then run this file again.
  echo.
  pause
  exit /b 1
)

set "PATH=%JAVA_HOME%\bin;%PATH%"

rem Verify version
set "JAVA_VER="
for /f "tokens=3" %%v in ('java -version 2^>^&1 ^| findstr /i "version"') do set "JAVA_VER=%%v"
set "JAVA_VER=%JAVA_VER:"=%"
echo [OK] JDK: %JAVA_HOME% (%JAVA_VER%)

rem ------------------------------------------------------------
rem  2. Find Maven
rem ------------------------------------------------------------
if not defined MAVEN_HOME (
  if exist "C:\Program Files\Apache NetBeans\java\maven\bin\mvn.cmd" (
    set "MAVEN_HOME=C:\Program Files\Apache NetBeans\java\maven"
  )
)
where mvn >nul 2>&1
if not errorlevel 1 if not defined MAVEN_HOME (
  for /f "delims=" %%M in ('where mvn') do set "MAVEN_HOME=%%~dpM.."
)

if not defined MAVEN_HOME (
  echo [ERROR] Maven not found.
  echo         Install Maven or set MAVEN_HOME, then run this file again.
  echo.
  pause
  exit /b 1
)

set "PATH=%MAVEN_HOME%\bin;%PATH%"
echo [OK] Maven: %MAVEN_HOME%

rem ------------------------------------------------------------
rem  3. Force local port (override any inherited PORT env var)
rem ------------------------------------------------------------
set "PORT=%API_PORT%"
set "SERVER_PORT=%API_PORT%"

rem ------------------------------------------------------------
rem  4. Dependencies / build
rem ------------------------------------------------------------
if not exist "pom.xml" (
  echo [ERROR] pom.xml is missing from %CD%
  pause
  exit /b 1
)

set "JAR_FILE=target\campusflow-java-1.0-SNAPSHOT.jar"

if "%~1"=="" (
  if exist "%JAR_FILE%" (
    echo [OK] Built jar found - skipping build
    goto run_app
  )
)
echo [WAIT] Building the project (first run can take a minute)...
call mvn -B clean package -DskipTests
if errorlevel 1 (
  echo.
  echo [ERROR] Build failed. See the Maven output above.
  pause
  exit /b 1
)
echo [OK] Build succeeded

:run_app
if not exist "%JAR_FILE%" (
  echo [ERROR] Jar not found: %JAR_FILE%
  pause
  exit /b 1
)

rem ------------------------------------------------------------
rem  5. Start the app
rem ------------------------------------------------------------
echo [WAIT] Starting CampusFlow Java on port %API_PORT% ...
start "CampusFlow Java (port %API_PORT%)" /D "%~dp0" cmd /k java -Dserver.port=%API_PORT% -jar "%JAR_FILE%"

rem Wait for health
set /a WAITED=0
:wait_loop
curl -s -o nul --max-time 3 "%API_HEALTH%" >nul 2>&1
if not errorlevel 1 goto ready
set /a WAITED+=1
if %WAITED% GEQ 90 goto timeout
ping -n 2 127.0.0.1 >nul
goto wait_loop

:timeout
echo.
echo [ERROR] The app did not answer within 90 seconds.
echo         Check the "CampusFlow Java" window for the real error.
echo.
pause
exit /b 1

:ready
echo [OK] App started - %API_HEALTH%
echo.
echo ============================================================
echo   [OK] CampusFlow Java is ready
echo ============================================================
echo   API health : %API_HEALTH%
echo   Stop       : close the "CampusFlow Java" window, or run stop.bat
echo ============================================================
echo.
echo Opening %API_HEALTH% in your default browser...
start "" "%API_HEALTH%"
echo.
pause
endlocal
goto :eof
