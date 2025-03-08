class WebSocketService {
    constructor() {
        this.ws = null;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 5;
        this.messageListeners = new Set();
        this.debug = true; // Enable debug mode
    }

    connect() {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.log("WebSocket already connected");
            return this.ws;
        }

        this.log("Creating new WebSocket connection...");
        this.ws = new WebSocket("ws://localhost:8080");

        this.ws.onopen = () => {
            this.log("WebSocket connection OPENED");
            document.title = "Connected"; // Visual indicator
            this.reconnectAttempts = 0;
        };

        this.ws.onmessage = (event) => {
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

        this.ws.onclose = () => {
            this.log("WebSocket connection CLOSED");
            document.title = "Disconnected"; // Visual indicator
        };

        this.ws.onerror = (error) => {
            this.log("WebSocket ERROR:", error);
            document.title = "Error"; // Visual indicator
        };

        return this.ws;
    }

    log(...args) {
        if (this.debug) {
            console.log("%c WebSocket:", "background: #007acc; color: white; padding: 2px 5px; border-radius: 3px", ...args);
        }
    }

    send(message) {
        console.log("WebSocket attempting to send message:", message); // Debug log
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            try {
                const messageString = JSON.stringify(message);
                this.ws.send(messageString);
                console.log("WebSocket message sent successfully:", messageString); // Debug log
            } catch (error) {
                console.error("Error sending WebSocket message:", error);
            }
        } else {
            console.error("WebSocket not connected. Ready state:", this.ws?.readyState);
        }
    }

    addMessageListener(callback) {
        this.log("Adding message listener");
        this.messageListeners.add(callback);
        this.log("Current listener count:", this.messageListeners.size);
    }

    removeMessageListener(callback) {
        this.log("Removing message listener");
        this.messageListeners.delete(callback);
        this.log("Current listener count:", this.messageListeners.size);
    }
}

// Create and export a single instance
export const websocketService = new WebSocketService();

// Add global access for debugging
window.websocketService = websocketService; 