# Deployment Guide - Making Your Game Accessible from Anywhere

This guide will help you deploy your card game so it's reachable from anywhere on the internet.

## Option 1: Railway (Recommended - Easiest)

### Step 1: Prepare Your Repository
1. Make sure your code is in a GitHub repository
2. Ensure your `server/package.json` has the correct start script: `"start": "node server.js"`

### Step 2: Deploy to Railway
1. Go to [railway.app](https://railway.app) and sign up
2. Click "New Project" → "Deploy from GitHub repo"
3. Select your repository
4. Railway will automatically detect your Node.js app
5. Once deployed, you'll get a URL like `https://your-app-name.railway.app`

### Step 3: Update Client Configuration
1. Edit `client/src/config.js`
2. Replace the production websocketUrl with your Railway URL:
   ```javascript
   production: {
     websocketUrl: 'wss://your-app-name.railway.app'
   }
   ```

### Step 4: Deploy Client
1. Build your React app: `cd client && npm run build`
2. Deploy the `build` folder to a static hosting service like:
   - **Vercel**: Drag and drop the build folder
   - **Netlify**: Connect your GitHub repo and set build command to `npm run build`
   - **GitHub Pages**: Use the `gh-pages` package

## Option 2: Heroku

### Step 1: Prepare for Heroku
1. Create a `Procfile` in your root directory:
   ```
   web: cd server && npm start
   ```

2. Update `server/package.json` to include Node.js version:
   ```json
   {
     "engines": {
       "node": "18.x"
     }
   }
   ```

### Step 2: Deploy
1. Install Heroku CLI
2. Run: `heroku create your-app-name`
3. Run: `git push heroku main`
4. Your app will be available at `https://your-app-name.herokuapp.com`

## Option 3: DigitalOcean App Platform

1. Go to [DigitalOcean App Platform](https://www.digitalocean.com/products/app-platform)
2. Connect your GitHub repository
3. Configure as a Node.js app
4. Set the source directory to `server`
5. Deploy and get your URL

## Option 4: VPS (Virtual Private Server)

### Step 1: Set Up a VPS
1. Rent a VPS from providers like:
   - DigitalOcean ($5/month)
   - Linode ($5/month)
   - Vultr ($2.50/month)

### Step 2: Configure Your Server
1. SSH into your VPS
2. Install Node.js and npm
3. Clone your repository
4. Install dependencies: `cd server && npm install`
5. Set up a process manager like PM2:
   ```bash
   npm install -g pm2
   pm2 start server.js
   pm2 startup
   ```

### Step 3: Configure Domain and SSL
1. Point your domain to your VPS IP
2. Install Nginx as a reverse proxy
3. Configure SSL with Let's Encrypt

## Option 5: AWS/GCP/Azure

### AWS Elastic Beanstalk
1. Create an Elastic Beanstalk environment
2. Upload your code as a ZIP file
3. Configure environment variables
4. Deploy and get your URL

### Google Cloud Run
1. Create a Dockerfile for your server
2. Deploy to Cloud Run
3. Get your HTTPS URL

## Important Security Considerations

### 1. Environment Variables
Create a `.env` file in your server directory:
```
NODE_ENV=production
PORT=8080
```

### 2. CORS Configuration
Your server already has CORS enabled, but you might want to restrict it:
```javascript
app.use(cors({
  origin: ['https://your-frontend-domain.com'],
  credentials: true
}));
```

### 3. Rate Limiting
Consider adding rate limiting to prevent abuse:
```bash
npm install express-rate-limit
```

### 4. HTTPS/WSS
- Always use `wss://` (secure WebSocket) in production
- Most cloud platforms provide HTTPS automatically
- For VPS, use Let's Encrypt for free SSL certificates

## Testing Your Deployment

1. Deploy your server first
2. Update the client configuration with the new server URL
3. Deploy your client
4. Test the game from different devices/locations

## Troubleshooting

### Common Issues:
1. **WebSocket connection fails**: Check if your hosting provider supports WebSockets
2. **CORS errors**: Ensure your server CORS configuration allows your frontend domain
3. **Port issues**: Make sure your server uses `process.env.PORT` (most cloud platforms set this)
4. **Build errors**: Ensure all dependencies are in `package.json`

### Debug Steps:
1. Check server logs in your hosting platform
2. Test WebSocket connection using browser dev tools
3. Verify environment variables are set correctly
4. Test locally with production URLs

## Cost Comparison

- **Railway**: Free tier available, then $5/month
- **Heroku**: Free tier discontinued, $7/month minimum
- **DigitalOcean**: $5/month for basic droplet
- **Vercel/Netlify**: Free for static hosting
- **AWS/GCP**: Pay-as-you-go, can be very cheap for low traffic

## Recommendation

For beginners, I recommend **Railway** for the server and **Vercel** for the client. This combination is:
- Easy to set up
- Has good free tiers
- Provides automatic HTTPS
- Handles WebSockets well
- Offers good performance 