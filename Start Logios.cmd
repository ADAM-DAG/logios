@echo off
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
  py -3 logios.py
) else (
  python -c "import sys; sys.exit(sys.version_info < (3,9))" >nul 2>nul
  if errorlevel 1 (
    echo Install Python 3.9 or newer from https://www.python.org/downloads/ and reopen this file.
    pause
    exit /b 1
  )
  python logios.py
)
if errorlevel 1 pause
