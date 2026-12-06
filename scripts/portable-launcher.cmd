@echo off
rem 频谱条便携版启动入口。
rem 某些终端/IDE 会预置 ELECTRON_RUN_AS_NODE=1，那会让 Electron 退化成纯 Node
rem 并以退出码 0 静默退出（表现为"双击没反应"）。这里先清掉再启动。
setlocal
cd /d "%~dp0"
set ELECTRON_RUN_AS_NODE=
start "" "%~dp0SpectrumBars.exe" %*
