@echo off
setlocal
chcp 65001 >nul 2>&1

set "DOUBLE_CLICK="
if "%~1"=="" (
  if /i "%CMDCMDLINE:"=#%"=="%COMSPEC% /c ##%~f0# #" set "DOUBLE_CLICK=1"
  if /i "%CMDCMDLINE:"=#%"=="#%COMSPEC%# /c ##%~f0# #" set "DOUBLE_CLICK=1"
)

where node >nul 2>&1
if errorlevel 1 (
  echo 找不到 Node.js，Sakkan 需要 Node.js 22 以上版本。>&2
  goto :fail
)

node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  echo 目前的 Node.js 版本過舊，Sakkan 需要 Node.js 22 以上版本。>&2
  goto :fail
)

set "ENTRY=%~dp0app\server\dist\index.js"
if not exist "%ENTRY%" (
  echo 找不到編譯後的伺服器檔案（app\server\dist\index.js）。>&2
  echo 請先在 app/ 目錄執行 pnpm install ^&^& pnpm build>&2
  goto :fail
)

set "OPEN_FLAG="
if defined DOUBLE_CLICK set "OPEN_FLAG=--open"
node --disable-warning=ExperimentalWarning "%ENTRY%" %OPEN_FLAG% %*
set "EXIT_CODE=%errorlevel%"
if not "%EXIT_CODE%"=="0" goto :fail_code
exit /b 0

:fail
set "EXIT_CODE=1"
:fail_code
if defined DOUBLE_CLICK pause
exit /b %EXIT_CODE%
