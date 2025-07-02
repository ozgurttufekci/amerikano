#!/bin/bash

# Deployment script for the card game
echo "🚀 Starting deployment process..."

# Check if we're in the right directory
if [ ! -f "server/server.js" ]; then
    echo "❌ Error: Please run this script from the project root directory"
    exit 1
fi

# Build the client
echo "📦 Building React client..."
cd client
npm run build
if [ $? -ne 0 ]; then
    echo "❌ Error: Client build failed"
    exit 1
fi
cd ..

echo "✅ Client built successfully!"

# Check if Railway CLI is installed
if ! command -v railway &> /dev/null; then
    echo "⚠️  Railway CLI not found. Please install it first:"
    echo "   npm install -g @railway/cli"
    echo ""
    echo "Or deploy manually following the DEPLOYMENT.md guide"
    exit 1
fi

# Deploy to Railway
echo "🚂 Deploying to Railway..."
cd server
railway up
if [ $? -ne 0 ]; then
    echo "❌ Error: Railway deployment failed"
    exit 1
fi
cd ..

echo "✅ Server deployed successfully!"
echo ""
echo "🎉 Deployment complete!"
echo ""
echo "Next steps:"
echo "1. Get your Railway URL from the Railway dashboard"
echo "2. Update client/src/config.js with your Railway URL"
echo "3. Deploy your client to Vercel/Netlify"
echo ""
echo "For detailed instructions, see DEPLOYMENT.md" 