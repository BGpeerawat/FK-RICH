@echo off
title StockSignal Pro - Live Trading Dashboard
cd /d "%~dp0"
echo Starting StockSignal Pro at http://localhost:3456 ...
start "" http://localhost:3456
node server/index.mjs
pause
