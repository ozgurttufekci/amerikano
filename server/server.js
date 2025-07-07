const WebSocket = require("ws");
const express = require("express");
const cors = require("cors");
const GameState = require('./game/GameState');

const app = express();
app.use(cors());
const server = require("http").createServer(app);
const wss = new WebSocket.Server({ server });

// Store active games
const games = new Map();
const playerSessions = new Map();

function log(message, data) {
    console.log(message, JSON.stringify(data, null, 2));
}

// Move broadcastToGame outside the connection handler
function broadcastToGame(sessionId, message) {
    wss.clients.forEach((client) => {
        // Only broadcast to clients in the same game session
        if (client.readyState === WebSocket.OPEN && client.sessionId === sessionId) {
            client.send(JSON.stringify(message));
        }
    });
}

wss.on("connection", (ws) => {
    log("New WebSocket connection established");

    ws.on("message", (message) => {
        try {
            const data = JSON.parse(message);
            log("Server received message:", data);

            const { type, sessionId, playerName } = data;

            // Store the session ID and player name on the websocket connection
            ws.sessionId = sessionId;
            ws.playerName = playerName;

            switch (type) {
                case 'create-game':
                    handleCreateGame(ws, data);
                    break;
                case 'join-game':
                    handleJoinGame(ws, data);
                    break;
                case 'fetch-players':
                    handleFetchPlayers(ws, data);
                    break;
                case 'start-game':
                    handleStartGame(ws, data);
                    break;
                case 'fetch-game-state':
                    handleFetchGameState(ws, data);
                    break;
                case 'draw-card':
                    handleDrawCard(ws, data);
                    break;
                case 'play-card':
                    handlePlayCard(ws, data);
                    break;
                case 'discard-card':
                    handleDiscardCard(ws, data);
                    break;
                case 'open-hand':
                    handleOpenHand(ws, data);
                    break;
                case 'player-disconnected':
                    handlePlayerDisconnected(ws, data);
                    break;
                default:
                    log("Unhandled message type:", type);
            }
        } catch (error) {
            console.error("Error processing message:", error);
            ws.send(JSON.stringify({
                type: 'error',
                message: 'Internal server error'
            }));
        }
    });

    ws.on("error", (error) => {
        console.error("WebSocket error:", error);
    });

    ws.on("close", () => {
        log("Client disconnected");
        handlePlayerDisconnect(ws);
    });

    function sendPlayerListToAll(sessionId) {
        if (!games.get(sessionId)) return;

        const message = JSON.stringify({
            type: "game-joined",
            sessionId,
            players: games.get(sessionId).game.players,
            hostName: games.get(sessionId).host
        });

        wss.clients.forEach((client) => {
            // Only send to clients that are part of this specific game session
            if (client.readyState === WebSocket.OPEN && client.sessionId === sessionId) {
                client.send(message);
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

function handleCreateGame(ws, data) {
    log("Creating new game for player:", data);
    
    // Generate 4-character uppercase-only game ID
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let sessionId = '';
    for (let i = 0; i < 4; i++) {
        sessionId += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    const gameState = new GameState(sessionId, [data.playerName]);

    // Store game state
    games.set(sessionId, {
        state: gameState,
        connections: new Map([[data.playerName, ws]])
    });

    // Store player session
    playerSessions.set(ws, {
        sessionId,
        playerName: data.playerName
    });

    // Send success response
    const response = {
        type: 'game-created',
        success: true,
        sessionId,
        hostName: data.playerName,
        players: [data.playerName]
    };

    log("Sending game created response:", response);
    ws.send(JSON.stringify(response));

    // Send initial lobby state
    broadcastLobbyState(sessionId);
}

function handleJoinGame(ws, data) {
    log("Handling join game request:", data);
    
    const game = games.get(data.sessionId);
    if (!game || game.state.players.length >= 4 || game.state.started) {
        ws.send(JSON.stringify({
            type: 'join-game',
            success: false,
            message: 'Game not found or full'
        }));
        return;
    }

    // Add player to game
    game.state.players.push(data.playerName);
    game.connections.set(data.playerName, ws);
    
    // Initialize score for new player
    game.state.scores[data.playerName] = {};
    
    // Store player session
    playerSessions.set(ws, {
        sessionId: data.sessionId,
        playerName: data.playerName
    });

    // Send success response
    ws.send(JSON.stringify({
        type: 'join-game',
        success: true,
        sessionId: data.sessionId
    }));

    // Update all players with new lobby state
    broadcastLobbyState(data.sessionId);
}

function handleFetchPlayers(ws, data) {
    log("Handling fetch players request:", data);
    
    const game = games.get(data.sessionId);
    if (!game) {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Game not found'
        }));
        return;
    }

    // Send lobby state to requesting client
    ws.send(JSON.stringify({
        type: 'lobby-state',
        sessionId: data.sessionId,
        hostName: game.state.players[0],
        players: game.state.players
    }));
}

function handleStartGame(ws, data) {
    const game = games.get(data.sessionId);
    if (!game || game.state.players.length < 2) {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Cannot start game'
        }));
        return;
    }

    console.log('Starting game with players:', game.state.players);
    console.log('Current player index before start:', game.state.currentPlayerIndex);
    console.log('Current player before start:', game.state.getCurrentPlayer());

    // Initialize game with the specified starting round
    game.state.initializeGameWithRound(data.startingRound || 1);

    console.log('Current player index after start:', game.state.currentPlayerIndex);
    console.log('Current player after start:', game.state.getCurrentPlayer());

    // Send game started message to all players
    game.connections.forEach((playerWs) => {
        playerWs.send(JSON.stringify({ type: 'game-started' }));
    });

    // Broadcast initial game state
    broadcastGameState(data.sessionId);
}

function handleFetchGameState(ws, data) {
    const game = games.get(data.sessionId);
    if (!game) {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Game not found'
        }));
        return;
    }

    const gameState = game.state.getGameState(data.playerName);
    ws.send(JSON.stringify(gameState));
}

function handleDrawCard(ws, data) {
    const game = games.get(data.sessionId);
    if (!game) {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Game not found'
        }));
        return;
    }

    const success = game.state.drawCard(data.playerName, data.fromDiscard);
    if (success) {
        broadcastGameState(data.sessionId);
    } else {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Invalid draw action'
        }));
    }
}

function handlePlayCard(ws, data) {
    console.log('Handling play card:', data);
    
    const game = games.get(data.sessionId);
    if (!game) {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Game not found'
        }));
        return;
    }

    const success = game.state.discardCard(data.playerName, data.cardIndex);
    if (success) {
        broadcastGameState(data.sessionId);
    } else {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Invalid play action'
        }));
    }
}

function handleDiscardCard(ws, data) {
    const game = games.get(data.sessionId);
    if (!game) return;

    const result = game.state.discardCard(data.playerName, data.cardIndex);
    if (!result) return;

    // Check if the player won the round
    if (game.state.hands[data.playerName].length === 0) {
        // Send round completion message to all players
        const roundComplete = game.state.completeRound();
        broadcastToGame(data.sessionId, roundComplete);

        // Wait 5 seconds before starting next round
        setTimeout(() => {
            game.state.startNextRound();
            broadcastGameState(data.sessionId);
        }, 5000);
    } else {
        // Regular turn, just broadcast the game state
        broadcastGameState(data.sessionId);
    }
}

function handleOpenHand(ws, data) {
    const gameSession = games.get(data.sessionId);
    if (!gameSession) {
        ws.send(JSON.stringify({
            type: 'error',
            message: 'Game not found'
        }));
        return;
    }

    const validationResult = gameSession.state.validateOpenHand(
        data.playerName, 
        data.selectedCards,
        data.targetHandIndex
    );
    
    if (validationResult.success) {
        broadcastGameState(data.sessionId);
    } else {
        ws.send(JSON.stringify({
            type: 'error',
            message: `Invalid hand: ${validationResult.message}`
        }));
    }
}

function handlePlayerDisconnected(ws, data) {
    const { sessionId, playerName } = data;
    const gameSession = games.get(sessionId);
    
    if (gameSession) {
        // Remove the player's connection
        gameSession.connections.delete(playerName);
        
        // Check if player was host
        const wasHost = gameSession.state.players[0] === playerName;
        
        // Remove player from the game's player list
        gameSession.state.players = gameSession.state.players.filter(p => p !== playerName);
        
        if (gameSession.state.players.length === 0) {
            // If no players left, delete the game
            games.delete(sessionId);
        } else {
            // Notify remaining players about the disconnect
            gameSession.connections.forEach((playerWs) => {
                if (playerWs.readyState === WebSocket.OPEN) {
                    playerWs.send(JSON.stringify({
                        type: 'player-disconnected',
                        playerName: playerName,
                        wasHost: wasHost
                    }));
                }
            });
            
            // If host left, update game state and broadcast
            if (wasHost) {
                broadcastGameState(sessionId);
            }
            
            // Update lobby state for remaining players
            broadcastLobbyState(sessionId);
        }
    }
    
    // Clean up player session
    playerSessions.delete(ws);
}

function handlePlayerDisconnect(ws) {
    const playerSession = playerSessions.get(ws);
    if (!playerSession) return;

    const gameSession = games.get(playerSession.sessionId);
    if (gameSession) {
        gameSession.connections.delete(playerSession.playerName);
        const wasHost = playerSession.playerName === gameSession.state.players[0];
        gameSession.state.players = gameSession.state.players.filter(p => p !== playerSession.playerName);
        
        if (gameSession.state.players.length === 0) {
            games.delete(playerSession.sessionId);
        } else {
            // Notify remaining players about the disconnect
            gameSession.connections.forEach((playerWs) => {
                if (playerWs.readyState === WebSocket.OPEN) {
                    playerWs.send(JSON.stringify({
                        type: 'player-disconnected',
                        playerName: playerSession.playerName,
                        wasHost: wasHost
                    }));
                }
            });
            
            // Update host if current host left
            if (wasHost) {
                // The host left, so we don't need to shift since filter already removed them
                // Just broadcast the new state to everyone
                broadcastGameState(playerSession.sessionId);
            }
        }
    }

    playerSessions.delete(ws);
}

function broadcastGameState(sessionId) {
    const game = games.get(sessionId);
    if (!game) return;

    game.connections.forEach((ws, playerName) => {
        if (ws.readyState === WebSocket.OPEN) {
            const gameState = game.state.getGameState(playerName);
            ws.send(JSON.stringify(gameState));
        }
    });
}

function broadcastLobbyState(sessionId) {
    const gameSession = games.get(sessionId);
    if (!gameSession) return;

    const lobbyState = {
        type: 'lobby-state',
        sessionId: sessionId,
        hostName: gameSession.state.players[0],
        players: gameSession.state.players
    };

    log("Broadcasting lobby state:", lobbyState);
    
    // Send to all connected players
    gameSession.connections.forEach((ws) => {
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(lobbyState));
        }
    });
}

const PORT = process.env.PORT || 8080;

server.listen(PORT, () => {
    console.log(`WebSocket Server running on port ${PORT}`);
});
