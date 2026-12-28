@echo off
setlocal
if not "%~1"=="" (
  echo For command-line options, use node install.cjs --help
  exit /b 2
)
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js 18.18 or newer is required. Install the LTS from https://nodejs.org/
  pause
  exit /b 1
)
node.exe "%~dp0install.cjs"
if errorlevel 1 (
  echo Installation failed. Check the message above.
  pause
  exit /b 1
)
echo Open a new local Codex chat and choose $atelier-local.
pause
