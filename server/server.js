const WebSocket = require("ws");
const express = require("express");
const cors = require("cors");

const app = express();
app.use(cors());
const server = require("http").createServer(app);
const wss = new WebSocket.Server({ server });

let games = {}; // Stores active games

wss.on("connection", (ws) => {
    console.log("New WebSocket connection established");

    ws.on("message", (message) => {
        const data = JSON.parse(message);
        console.log("Server received message:", data);  // Log all incoming messages

        const { type, sessionId, playerName } = data;

        // Store the session ID and player name on the websocket connection
        ws.sessionId = sessionId;
        ws.playerName = playerName;

        if (type === "create-game") {
            const newSessionId = Math.random().toString(36).substr(2, 6);
            games[newSessionId] = { players: [playerName], host: playerName, started: false };
            ws.send(JSON.stringify({ type: "game-created", sessionId: newSessionId, hostName: playerName }));
        } else if (type === "join-game") {
            if (games[sessionId]) {
                if (!games[sessionId].players.includes(playerName)) {
                    games[sessionId].players.push(playerName);
                }
                sendPlayerListToAll(sessionId);
            } else {
                ws.send(JSON.stringify({ type: "error", message: "Game not found" }));
            }
        } else if (type === "fetch-players") {
            if (games[sessionId]) {
                ws.send(JSON.stringify({
                    type: "game-joined",
                    sessionId,
                    players: games[sessionId].players,
                    hostName: games[sessionId].host  // Send correct host
                }));
            }
        } else if (type === "start-game") {
            if (games[sessionId]) {
                // Initialize game state
                games[sessionId].started = true;
                games[sessionId].deck = createDeck();
                games[sessionId].discardPile = [];
                games[sessionId].playerHands = {};
                games[sessionId].currentPlayerIndex = 0;

                // Deal cards to each player
                games[sessionId].players.forEach(player => {
                    games[sessionId].playerHands[player] = dealCards(games[sessionId].deck, 7);
                });

                // Send initial game state to all players
                games[sessionId].players.forEach(player => {
                    const gameState = {
                        type: "game-started",
                        hand: games[sessionId].playerHands[player],
                        discardPile: games[sessionId].discardPile,
                        currentPlayer: games[sessionId].players[games[sessionId].currentPlayerIndex]
                    };
                    
                    wss.clients.forEach(client => {
                        if (client.readyState === WebSocket.OPEN && 
                            client.sessionId === sessionId && 
                            client.playerName === player) {
                            client.send(JSON.stringify(gameState));
                        }
                    });
                });
            }
        } else if (type === "fetch-game-state") {
            console.log("Fetching game state for session:", sessionId);
            console.log("Current games:", games);  // Log all games
            
            if (games[sessionId] && games[sessionId].started) {
                console.log("Game found and started");
                console.log("Player hands:", games[sessionId].playerHands);
                
                const gameState = {
                    type: "game-started",
                    hand: games[sessionId].playerHands[playerName] || [],
                    discardPile: games[sessionId].discardPile,
                    currentPlayer: games[sessionId].players[games[sessionId].currentPlayerIndex]
                };
                console.log("Sending game state:", gameState);
                ws.send(JSON.stringify(gameState));
            } else {
                console.log("Game not found or not started. SessionId:", sessionId);
                console.log("Games object:", games);
            }
        }
    });

    ws.on("error", (error) => {
        console.error("WebSocket error:", error);
    });

    ws.on("close", () => {
        console.log("Client disconnected");
    });

    function sendPlayerListToAll(sessionId) {
        if (!games[sessionId]) return;

        const message = JSON.stringify({
            type: "game-joined",
            sessionId,
            players: games[sessionId].players,
            hostName: games[sessionId].host
        });

        wss.clients.forEach((client) => {
            // Only send to clients that are part of this specific game session
            if (client.readyState === WebSocket.OPEN && client.sessionId === sessionId) {
                client.send(message);
            }
        });
    }

    function broadcastToGame(sessionId, message) {
        wss.clients.forEach((client) => {
            // Only broadcast to clients in the same game session
            if (client.readyState === WebSocket.OPEN && client.sessionId === sessionId) {
                client.send(JSON.stringify(message));
            }
        });
    }

    function createDeck() {
        const suits = ['♠', '♣', '♥', '♦'];
        const values = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
        const deck = [];
        
        for (let suit of suits) {
            for (let value of values) {
                deck.push(`${value}${suit}`);
            }
        }
        
        // Shuffle the deck
        return deck.sort(() => Math.random() - 0.5);
    }

    function dealCards(deck, count) {
        return deck.splice(0, count);
    }
});

server.listen(8080, () => {
    console.log("WebSocket Server running on port 8080");
});
