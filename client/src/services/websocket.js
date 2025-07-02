import { currentConfig } from '../config.js';

class WebSocketService {
    constructor() {
        this.socket = null;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 5;
        this.messageListeners = new Set();
        this.connectionListeners = new Set();
        this.debug = true; // Enable debug mode
        this.isConnected = false;
        
        // Get server URL from configuration
        this.serverUrl = currentConfig.websocketUrl;
    }

    connect() {
        if (!this.socket || this.socket.readyState === WebSocket.CLOSED) {
            this.log("Creating new WebSocket connection...");
            this.socket = new WebSocket(this.serverUrl);
            
            this.socket.onopen = () => {
                this.log("WebSocket connection OPENED");
                this.reconnectAttempts = 0;
                this.isConnected = true;
                this.connectionListeners.forEach(listener => listener(true));
            };

            this.socket.onclose = () => {
                this.log("WebSocket connection CLOSED");
                this.isConnected = false;
                this.connectionListeners.forEach(listener => listener(false));
            };

            this.socket.onmessage = (event) => {
                this.log("RAW MESSAGE RECEIVED:", event.data);
                try {
                    const parsed = JSON.parse(event.data);
                    this.log("PARSED MESSAGE:", parsed);
                    
                    // Alert for debugging
                    if (this.debug) {
                        console.log("%c WebSocket Message Received", "background: #222; color: #bada55", parsed);
                    }

                    this.messageListeners.forEach(listener => {
                        try {
                            listener(event);
                        } catch (error) {
                            console.error("Listener error:", error);
                        }
                    });
                } catch (error) {
                    console.error("Parse error:", error);
                }
            };

            this.socket.onerror = (error) => {
                this.log("WebSocket ERROR:", error);
                document.title = "Error"; // Visual indicator
            };
        }
    }

    log(...args) {
        if (this.debug) {
            console.log("%c WebSocket:", "background: #007acc; color: white; padding: 2px 5px; border-radius: 3px", ...args);
        }
    }

    send(message) {
        console.log("WebSocket attempting to send message:", message); // Debug log
        if (this.socket && this.socket.readyState === WebSocket.OPEN) {
            try {
                const messageString = JSON.stringify(message);
                this.socket.send(messageString);
                console.log("WebSocket message sent successfully:", messageString); // Debug log
            } catch (error) {
                console.error("Error sending WebSocket message:", error);
            }
        } else {
            console.error("WebSocket not connected. Ready state:", this.socket?.readyState);
        }
    }

    addMessageListener(listener) {
        this.log("Adding message listener");
        this.messageListeners.add(listener);
        this.log("Current listener count:", this.messageListeners.size);
    }

    removeMessageListener(listener) {
        this.log("Removing message listener");
        this.messageListeners.delete(listener);
        this.log("Current listener count:", this.messageListeners.size);
    }

    addConnectionListener(listener) {
        this.connectionListeners.add(listener);
    }

    removeConnectionListener(listener) {
        this.connectionListeners.delete(listener);
    }

    getConnectionStatus() {
        return this.isConnected;
    }
}

// Create and export a single instance
export const websocketService = new WebSocketService();

// Add global access for debugging
window.websocketService = websocketService; 