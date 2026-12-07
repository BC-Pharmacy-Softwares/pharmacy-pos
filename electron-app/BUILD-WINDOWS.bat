@echo off
echo ========================================
echo  Pharmacy POS — Windows Installer Build
echo ========================================
echo.

:: Check Node is installed
where node >nul 2>nul
if errorlevel 1 (
  echo ERROR: Node.js is not installed.
  echo Download from https://nodejs.org and install, then run this again.
  pause
  exit /b 1
)

:: ── The database engine ────────────────────────────────────────────────
:: lib\sql-wasm.js, lib\sql-wasm.wasm and lib\bcrypt.min.js are git-ignored,
:: so a fresh clone has none of them. Without them the installer builds and
:: INSTALLS perfectly happily and then opens on "sql.js not loaded. Run
:: setup.bat first." — an app with no database engine. The release workflow
:: has downloaded them since 1.4.9; this script never did, which is how a
:: local build of 2.1.63 shipped dead. Same URLs and versions as setup.bat
:: and .github/workflows/release.yml — change all three together.
echo [1/5] Checking the database engine (lib)...
if not exist ..\lib mkdir ..\lib
call :getlib "https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.2/sql-wasm.js"   "..\lib\sql-wasm.js"
if errorlevel 1 goto :libfail
call :getlib "https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.2/sql-wasm.wasm" "..\lib\sql-wasm.wasm"
if errorlevel 1 goto :libfail
call :getlib "https://cdnjs.cloudflare.com/ajax/libs/bcryptjs/2.4.3/bcrypt.min.js" "..\lib\bcrypt.min.js"
if errorlevel 1 goto :libfail

echo.
echo [2/5] Installing app dependencies...
call npm install
if errorlevel 1 (
  echo ERROR: npm install failed.
  pause
  exit /b 1
)

echo.
echo [3/5] Installing Clover bridge dependencies (bundled into the app)...
pushd ..\clover-local-pay
call npm install
if errorlevel 1 (
  echo ERROR: Clover bridge npm install failed.
  popd
  pause
  exit /b 1
)
popd

echo.
echo [4/5] Building Windows installer...
call npm run build
if errorlevel 1 (
  echo ERROR: Build failed.
  pause
  exit /b 1
)

:: Built is not the same as complete. Check the engine really reached the
:: packaged app rather than trusting the filters in package.json.
echo.
echo [5/5] Checking the packaged app...
if not exist "dist\win-unpacked\resources\app\lib\sql-wasm.wasm" (
  echo ERROR: the installer was built WITHOUT the database engine.
  echo        dist\win-unpacked\resources\app\lib\sql-wasm.wasm is missing,
  echo        so the app would open on "sql.js not loaded". Do not share this build.
  pause
  exit /b 1
)
echo       OK - the database engine is in the package.

echo.
echo Done!
echo.
echo Installer is in:  electron-app\dist\
echo File to share:    Pharmacy POS Setup ^<version^>.exe  (see the dist folder)
echo                   NOT PharmacyPOS-Portable.exe - that runs the new version
echo                   without upgrading the installed one.
echo.
pause
goto :eof

:: ── Download one file if it is not already here ────────────────────────
:getlib
if exist %~2 (
  echo       have %~nx2
  exit /b 0
)
echo       downloading %~nx2 ...
where curl >nul 2>nul
if not errorlevel 1 (
  curl -fsSL %~1 -o %~2
  if not errorlevel 1 exit /b 0
)
powershell -NoProfile -ExecutionPolicy Bypass -Command "Invoke-WebRequest -Uri '%~1' -OutFile '%~2'" >nul 2>nul
if errorlevel 1 exit /b 1
if not exist %~2 exit /b 1
exit /b 0

:libfail
echo.
echo ERROR: could not download the database engine into the lib folder.
echo        Check this PC's internet connection, or run setup.bat in the
echo        project root, then run this script again.
pause
exit /b 1
