@echo off
setlocal
cd /d "%~dp0"
set ELECTRON_RUN_AS_NODE=
if /i "%~1"=="--dev" goto dev
if /i "%~1"=="--selfcheck" goto selfcheck
node "scripts\launch.mjs" %*
if errorlevel 1 pause
goto :eof

:dev
node "scripts\launch.mjs" --dev
if errorlevel 1 pause
goto :eof

:selfcheck
node "scripts\launch.mjs" --check
pause
goto :eof
