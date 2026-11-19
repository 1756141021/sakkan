@echo off
node "%~dp0app\server\dist\index.js" --env "%CD%" %*
