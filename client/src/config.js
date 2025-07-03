// Configuration for different environments
const config = {
  development: {
    websocketUrl: 'ws://localhost:8080'
  },
  production: {
    // Replace this with your actual production URL when deployed
    websocketUrl: 'wss://amerikano-production.up.railway.app'
  }
};

// Get current environment
const environment = process.env.NODE_ENV || 'development';

// Export the appropriate configuration
export const currentConfig = config[environment]; 