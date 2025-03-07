class WebSocketService {
    constructor() {
        this.ws = null;
        this.connect();
    }

    connect() {
        this.ws = new WebSocket("ws://localhost:8080");
        this.ws.onopen = () => {
            console.log("WebSocket Connected");
        };
        this.ws.onerror = (error) => {
            console.log("WebSocket Error:", error);
        };
    }

    send(message) {
        if (this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify(message));
        } else {
            console.log("WebSocket is not connected");
        }
    }
}

export default new WebSocketService(); 