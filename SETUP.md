# Setup Guide - Installing Node.js

You need to install Node.js before you can run the game locally.

## Step 1: Install Node.js

### Option A: Download from Official Website (Recommended)
1. **Go to [nodejs.org](https://nodejs.org)**
2. **Download the LTS version** (Long Term Support - recommended for most users)
3. **Run the installer** and follow the installation wizard
4. **Restart your computer** after installation

### Option B: Using Chocolatey (if you have it)
```bash
choco install nodejs
```

### Option C: Using Winget (Windows 10/11)
```bash
winget install OpenJS.NodeJS
```

## Step 2: Verify Installation

Open a **new** Command Prompt or PowerShell and run:
```bash
node --version
npm --version
```

You should see something like:
```
v18.17.0
9.6.7
```

## Step 3: Run the Game

Once Node.js is installed:

### Quick Method:
1. **Double-click `run-local.bat`** in your project folder
2. **Wait for installation** (first time will take longer)
3. **Open browser** to `http://localhost:3000`

### Manual Method:
1. **Open Command Prompt** in your project folder
2. **Run:** `cd server && npm install && npm start`
3. **Open new Command Prompt** in your project folder
4. **Run:** `cd client && npm install && npm start`
5. **Open browser** to `http://localhost:3000`

## Troubleshooting

### "npm is not recognized" Error
- **Restart your computer** after installing Node.js
- **Open a new Command Prompt** (don't use the old one)
- **Check if Node.js is in your PATH:**
  ```bash
  echo %PATH%
  ```
  Should include something like: `C:\Program Files\nodejs\`

### "Access Denied" Error
- **Run Command Prompt as Administrator**
- **Or install Node.js for current user only**

### "Port already in use" Error
- **Close other applications** that might be using ports 3000 or 8080
- **Or kill the processes:**
  ```bash
  netstat -ano | findstr :3000
  taskkill /PID <PID> /F
  ```

### Installation Takes Forever
- **Check your internet connection**
- **Try using a different network** (mobile hotspot)
- **Clear npm cache:** `npm cache clean --force`

## What Node.js Does

Node.js is a JavaScript runtime that allows you to:
- **Run JavaScript on your computer** (not just in browsers)
- **Use npm** to install and manage packages
- **Run web servers** (like your game server)
- **Build modern web applications**

## Alternative: Use Node Version Manager (Advanced)

If you need multiple Node.js versions:
1. **Install nvm-windows** from [github.com/coreybutler/nvm-windows](https://github.com/coreybutler/nvm-windows)
2. **Install Node.js:** `nvm install 18.17.0`
3. **Use Node.js:** `nvm use 18.17.0`

## Next Steps

After installing Node.js:
1. **Run the game locally** using the guides above
2. **Test multiplayer** with friends on your network
3. **Deploy to the internet** when ready

## Need Help?

- **Node.js Documentation:** [nodejs.org/docs](https://nodejs.org/docs)
- **npm Documentation:** [docs.npmjs.com](https://docs.npmjs.com)
- **Common Issues:** [github.com/nodejs/node/issues](https://github.com/nodejs/node/issues) 