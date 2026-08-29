@echo off
setlocal
cd /d "%~dp0.."

set "PM2_CMD=C:\Users\user\AppData\Roaming\npm\pm2.cmd"

if not exist "%PM2_CMD%" exit /b 1
if not exist ".pm2-logs" mkdir ".pm2-logs"

call "%PM2_CMD%" start ecosystem.config.cjs --only datacom-web,datacom-api >> ".pm2-logs\startup.log" 2>&1
exit /b %errorlevel%
