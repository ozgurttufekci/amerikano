# Local Development Guide

This guide will help you run your card game locally for development and testing.

## Quick Start (Windows)

1. **Double-click `run-local.bat`** in your project folder
2. **Wait for both servers to start**
3. **Open your browser** to `http://localhost:3000`
4. **Start playing!**

## Quick Start (Mac/Linux)

1. **Open terminal** in your project folder
2. **Run:** `chmod +x run-local.sh && ./run-local.sh`
3. **Open your browser** to `http://localhost:3000`
4. **Start playing!**

## Manual Setup

If you prefer to run things manually:

### Step 1: Start the Server

```bash
cd server
npm install
npm start
```

You should see: `WebSocket Server running on port 8080`

### Step 2: Start the Client (in a new terminal)

```bash
cd client
npm install
npm start
```

You should see: `Local: http://localhost:3000`

### Step 3: Test the Game

1. **Open** `http://localhost:3000` in your browser
2. **Create a game** or **join an existing one**
3. **Test with multiple browser tabs** to simulate multiple players

## Testing Multiplayer Locally

### Method 1: Multiple Browser Tabs
1. Open `http://localhost:3000` in one tab
2. Create a game and note the session ID
3. Open `http://localhost:3000` in another tab
4. Join the game using the session ID

### Method 2: Different Browsers
1. Open the game in Chrome
2. Open the game in Firefox or Edge
3. Create/join games between different browsers

### Method 3: Mobile Testing
1. Find your computer's IP address:
   - Windows: `ipconfig` in CMD
   - Mac/Linux: `ifconfig` in terminal
2. On your phone, go to `http://YOUR_IP:3000`
   - Example: `http://192.168.1.100:3000`
3. Make sure your phone is on the same WiFi network

## Troubleshooting

### Port Already in Use
If you get "port already in use" errors:

**For port 8080 (server):**
```bash
# Windows
netstat -ano | findstr :8080
taskkill /PID <PID> /F

# Mac/Linux
lsof -ti:8080 | xargs kill -9
```

**For port 3000 (client):**
```bash
# Windows
netstat -ano | findstr :3000
taskkill /PID <PID> /F

# Mac/Linux
lsof -ti:3000 | xargs kill -9
```

### WebSocket Connection Issues
1. **Check browser console** for errors
2. **Verify server is running** on port 8080
3. **Check firewall settings** - allow Node.js
4. **Try refreshing the page**

### Dependencies Issues
If you get module not found errors:
```bash
# In server directory
rm -rf node_modules package-lock.json
npm install

# In client directory
rm -rf node_modules package-lock.json
npm install
```

## Development Tips

### Hot Reloading
- **Client changes** will automatically reload in the browser
- **Server changes** require restarting the server (Ctrl+C, then `npm start`)

### Debugging
- **Client logs:** Open browser DevTools (F12)
- **Server logs:** Check the terminal where you ran `npm start`
- **WebSocket messages:** Check the browser console for WebSocket logs

### Making Changes
1. **Edit files** in your code editor
2. **Save changes**
3. **Test immediately** - client changes auto-reload
4. **Restart server** if you changed server code

## Stopping the Servers

### If using the scripts:
- **Windows:** Close the command prompt windows
- **Mac/Linux:** Press `Ctrl+C` in the terminal

### If running manually:
- **Server:** Press `Ctrl+C` in the server terminal
- **Client:** Press `Ctrl+C` in the client terminal

## Next Steps

Once everything works locally:
1. **Test with friends** on your local network
2. **Deploy to the internet** using the `DEPLOYMENT.md` guide
3. **Share your game** with the world! 