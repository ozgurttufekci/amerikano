#!/bin/bash

echo "🎮 Starting Card Game locally..."
echo ""

# Check if we're in the right directory
if [ ! -f "server/server.js" ]; then
    echo "❌ Error: Please run this script from the project root directory"
    exit 1
fi

# Function to cleanup background processes
cleanup() {
    echo ""
    echo "🛑 Stopping all processes..."
    kill $SERVER_PID $CLIENT_PID 2>/dev/null
    exit 0
}

# Set up signal handlers
trap cleanup SIGINT SIGTERM

# Install server dependencies if needed
echo "📦 Installing server dependencies..."
cd server
if [ ! -d "node_modules" ]; then
    npm install
fi
cd ..

# Install client dependencies if needed
echo "📦 Installing client dependencies..."
cd client
if [ ! -d "node_modules" ]; then
    npm install
fi
cd ..

echo ""
echo "🚀 Starting server on port 8080..."
cd server
npm start &
SERVER_PID=$!
cd ..

# Wait a moment for server to start
sleep 2

echo "🌐 Starting React client on port 3000..."
cd client
npm start &
CLIENT_PID=$!
cd ..

echo ""
echo "✅ Both server and client are starting..."
echo ""
echo "📱 Your game will be available at:"
echo "   http://localhost:3000"
echo ""
echo "🔌 WebSocket server running on:"
echo "   ws://localhost:8080"
echo ""
echo "Press Ctrl+C to stop both servers"
echo ""

# Wait for both processes
wait 