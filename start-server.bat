@echo off
title florr.io server (localhost:8091)
cd /d D:\florrio-world
set WORLD_PREVIEW_PORT=8091
echo.
echo  Starting florr.io server...
echo  Game:  http://localhost:8091/
echo  Admin: http://localhost:8091/admin
echo.
node tools\client\serve.mjs
pause