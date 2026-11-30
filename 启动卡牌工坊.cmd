@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "NODE="
where node >nul 2>nul && set "NODE=node"
if not defined NODE if exist "%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" set "NODE=%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
if not defined NODE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"

if not defined NODE (
  echo.
  echo 未找到 Node.js。
  echo 你仍然可以直接双击 dist\卡牌工坊.html 使用单文件离线版。
  echo 或用任意静态服务器托管当前文件夹。
  echo.
  pause
  exit /b 1
)

start "Card Forge Server" /min "%NODE%" server.mjs
timeout /t 1 /nobreak >nul
start "" "http://127.0.0.1:4173/"
exit /b 0
