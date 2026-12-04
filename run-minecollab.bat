@echo off
chcp 65001 >nul
title MineCollab experiment
cd /d "%~dp0benchmarks\minecollab"
node tools\minecollab.js %*
echo.
echo Press any key to close this window.
pause >nul
