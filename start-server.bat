@echo off
rem One-click local Minecraft 1.21.11 server for steveX (offline mode, port 25565).
rem No parenthesized blocks: the project path contains "(py)", which breaks them.
cd /d "%~dp0server"
if not exist server.jar goto nojar
title steveX Minecraft Server
java -Xms1G -Xmx2G -jar server.jar nogui
pause
exit /b
:nojar
echo server.jar not found in "%CD%"
pause
exit /b 1
