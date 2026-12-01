@echo off
setlocal
set "OPEN_FLAG="
echo %CMDCMDLINE% | find /i "/c" >nul && if "%~1"=="" set "OPEN_FLAG=--open"
node --disable-warning=ExperimentalWarning "%~dp0app\server\dist\index.js" %OPEN_FLAG% %*
if not "%errorlevel%"=="0" (
  echo %CMDCMDLINE% | find /i "/c" >nul && pause
)
