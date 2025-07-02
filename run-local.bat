@echo off
echo 🎮 Starting Card Game locally...
echo.

REM Check if we're in the right directory
if not exist "server\server.js" (
    echo ❌ Error: Please run this script from the project root directory
    pause
    exit /b 1
)

echo 📦 Installing server dependencies...
cd server
if not exist "node_modules" (
    npm install
)
cd ..

echo 📦 Installing client dependencies...
cd client
if not exist "node_modules" (
    npm install
)
cd ..

echo.
echo 🚀 Starting server on port 8080...
start "Card Game Server" cmd /k "cd server && npm start"

REM Wait a moment for server to start
timeout /t 3 /nobreak >nul

echo 🌐 Starting React client on port 3000...
start "Card Game Client" cmd /k "cd client && npm start"

echo.
echo ✅ Both server and client are starting...
echo.
echo 📱 Your game will be available at:
echo    http://localhost:3000
echo.
echo 🔌 WebSocket server running on:
echo    ws://localhost:8080
echo.
echo Press any key to close this window...
pause >nul 