import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { websocketService } from "./services/websocket";
import ConnectionStatus from './components/ConnectionStatus';

function MainMenu() {
    const navigate = useNavigate();
    const [playerName, setPlayerName] = useState("");
    const [gameId, setGameId] = useState("");
    const [isConnected, setIsConnected] = useState(false);

    useEffect(() => {
        const storedName = localStorage.getItem("playerName");
        if (storedName) {
            setPlayerName(storedName);
        }

        const handleConnectionChange = (connected) => {
            setIsConnected(connected);
        };

        websocketService.addConnectionListener(handleConnectionChange);
        websocketService.connect();

        // Handle messages
        const handleMessage = (event) => {
            const data = JSON.parse(event.data);
            console.log("MainMenu received message:", data);

            if (data.type === 'game-created' && data.success) {
                console.log("Game created, navigating to:", `/lobby/${data.sessionId}`);
                navigate(`/lobby/${data.sessionId}`);
            } else if (data.type === 'join-game' && data.success) {
                console.log("Game joined, navigating to:", `/lobby/${data.sessionId}`);
                navigate(`/lobby/${data.sessionId}`);
            }
        };

        websocketService.addMessageListener(handleMessage);

        return () => {
            websocketService.removeConnectionListener(handleConnectionChange);
            websocketService.removeMessageListener(handleMessage);
        };
    }, [navigate]);

    const createGame = () => {
        if (!playerName.trim()) {
            alert("Please enter your name");
            return;
        }

        localStorage.setItem("playerName", playerName);
        websocketService.send({
            type: "create-game",
            playerName: playerName
        });
    };

    const joinGame = () => {
        if (!playerName.trim() || !gameId.trim()) {
            alert("Please enter both your name and game ID");
            return;
        }

        localStorage.setItem("playerName", playerName);
        websocketService.send({
            type: "join-game",
            sessionId: gameId,
            playerName: playerName
        });
    };

    return (
        <div className="mobile-container" style={{
            padding: '20px',
            maxWidth: '600px',
            margin: '0 auto',
            fontFamily: 'Arial, sans-serif'
        }}>
            <div className="mobile-header" style={{
                display: 'flex',
                justifyContent: 'flex-end',
                marginBottom: '20px'
            }}>
                <ConnectionStatus isConnected={isConnected} />
            </div>

            <h1 className="mobile-text-large" style={{ textAlign: 'center', marginBottom: '30px' }}>Amerikano</h1>
            
            <div className="mobile-button-group" style={{ marginBottom: '20px' }}>
                <input
                    type="text"
                    placeholder="Enter your name"
                    value={playerName}
                    onChange={(e) => setPlayerName(e.target.value)}
                    className="mobile-full-width"
                    style={{ padding: '10px', marginRight: '10px' }}
                />
            </div>
            
            <div className="mobile-button-group" style={{ marginBottom: '20px' }}>
                <button 
                    onClick={createGame}
                    className="mobile-full-width"
                    style={{ padding: '10px 20px', marginRight: '10px' }}
                >
                    Create New Game
                </button>
            </div>
            
            <div className="mobile-button-group">
                <input
                    type="text"
                    placeholder="Enter game ID"
                    value={gameId}
                    onChange={(e) => setGameId(e.target.value)}
                    className="mobile-full-width"
                    style={{ padding: '10px', marginRight: '10px' }}
                />
                <button 
                    onClick={joinGame}
                    className="mobile-full-width"
                    style={{ padding: '10px 20px' }}
                >
                    Join Game
                </button>
            </div>
        </div>
    );
}

export default MainMenu;
