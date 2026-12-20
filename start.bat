@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Discord AI Bot
if not exist node_modules (
  echo Εγκατάσταση πακέτων...
  call npm install
)
start "" http://localhost:3000
node src\index.js
pause
