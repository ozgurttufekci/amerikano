# Quick Deployment Guide (5 minutes)

This is the fastest way to get your game online using Railway + Vercel.

## Step 1: Deploy Server (2 minutes)

1. **Go to [Railway.app](https://railway.app)** and sign up with GitHub
2. **Click "New Project"** → "Deploy from GitHub repo"
3. **Select your repository**
4. **Wait for deployment** - Railway will automatically detect your Node.js app
5. **Copy your URL** - it will look like `https://your-app-name.railway.app`

## Step 2: Update Client (1 minute)

1. **Edit `client/src/config.js`**
2. **Replace the production URL** with your Railway URL:
   ```javascript
   production: {
     websocketUrl: 'wss://your-actual-railway-url.railway.app'
   }
   ```

## Step 3: Deploy Client (2 minutes)

1. **Go to [Vercel.com](https://vercel.com)** and sign up with GitHub
2. **Click "New Project"** → Import your repository
3. **Configure the build settings:**
   - Framework Preset: `Create React App`
   - Root Directory: `client`
   - Build Command: `npm run build`
   - Output Directory: `build`
4. **Click "Deploy"**

## Done! 🎉

Your game is now accessible from anywhere at your Vercel URL!

## Testing

1. Open your Vercel URL on your phone
2. Open it on a friend's computer
3. Create a game and share the session ID
4. Have your friend join from their device

## Troubleshooting

- **WebSocket connection fails**: Make sure you used `wss://` (not `ws://`) in the config
- **CORS errors**: Railway handles this automatically
- **Build fails**: Check that all dependencies are in `package.json`

## Cost

- **Railway**: Free tier (500 hours/month)
- **Vercel**: Free tier (unlimited)
- **Total**: $0/month for low traffic 
