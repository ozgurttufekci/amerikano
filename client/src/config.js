// Configuration for different environments
const config = {
  development: {
    websocketUrl: 'ws://localhost:8080'
  },
  production: {
    // Railway deployment URL - Railway handles port mapping automatically
    websocketUrl: 'wss://amerikano-production.up.railway.app'
  }
};

// Get current environment
const environment = process.env.NODE_ENV || 'development';

// Export the appropriate configuration
export const currentConfig = config[environment]; 