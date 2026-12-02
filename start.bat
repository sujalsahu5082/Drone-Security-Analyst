@echo off
setlocal
cd /d "%~dp0"

echo Starting Drone Security Analyst Backend (port 8000)...
start "Drone Security Backend" cmd /k "cd /d "%~dp0backend" && venv\Scripts\uvicorn.exe main:app --reload"

echo Starting Drone Security Analyst Frontend (port 5173)...
start "Drone Security Frontend" cmd /k "cd /d "%~dp0frontend" && npm.cmd run dev"

echo.
echo Both servers are starting in separate windows:
echo   Backend:  http://localhost:8000
echo   Frontend: http://localhost:5173
echo.
timeout /t 3 /nobreak >nul
start "" "http://localhost:5173"
