import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { websocketService } from "./services/websocket";
import ConnectionStatus from './components/ConnectionStatus';

function LobbyPage() {
    const { sessionId } = useParams();
    const navigate = useNavigate();
    const [players, setPlayers] = useState([]);
    const [hostName, setHostName] = useState("");
    const [isHost, setIsHost] = useState(false);
    const [isConnected, setIsConnected] = useState(websocketService.getConnectionStatus());

    useEffect(() => {
        const storedName = localStorage.getItem("playerName");
        if (!storedName || !sessionId) {
            navigate("/");
            return;
        }

        const handleConnectionChange = (connected) => {
            setIsConnected(connected);
        };

        websocketService.addConnectionListener(handleConnectionChange);
        websocketService.connect();

        const handleMessage = (event) => {
            const data = JSON.parse(event.data);

            switch (data.type) {
                case 'lobby-state':
                case 'game-created':
                    setPlayers(data.players || []);
                    setHostName(data.hostName || "");
                    setIsHost(storedName === data.hostName);
                    break;
                case 'game-started':
                    navigate(`/game/${sessionId}`);
                    break;
                default:
                    break;
            }
        };

        websocketService.addMessageListener(handleMessage);
        
        // Fetch initial lobby state
        websocketService.send({
            type: "fetch-players",
            sessionId,
            playerName: storedName
        });

        return () => {
            websocketService.removeMessageListener(handleMessage);
            websocketService.removeConnectionListener(handleConnectionChange);
        };
    }, [sessionId, navigate]);

    const startGame = () => {
        if (!isHost) return;
        const storedName = localStorage.getItem("playerName");
        websocketService.send({
            type: "start-game",
            sessionId,
            playerName: storedName
        });
    };

    return (
        <div style={{
            padding: '18px',
            maxWidth: '720px',
            margin: '0 auto',
            fontFamily: 'Arial, sans-serif'
        }}>
            <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '27px'
            }}>
                <button 
                    onClick={() => navigate("/")}
                    style={{
                        padding: '7px 14px',
                        fontSize: '13px',
                        cursor: 'pointer',
                        border: '1px solid #ccc',
                        borderRadius: '4px',
                        backgroundColor: '#f8f9fa'
                    }}
                >
                    ← Back to Menu
                </button>
                <ConnectionStatus isConnected={isConnected} />
            </div>

            <div style={{
                backgroundColor: '#fff',
                borderRadius: '7px',
                padding: '18px',
                boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
                marginBottom: '18px'
            }}>
                <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '18px',
                    marginBottom: '18px'
                }}>
                    <h1 style={{ 
                        margin: 0,
                        color: '#333',
                        fontSize: '27px'
                    }}>
                        Amerikano Lobby
                    </h1>
                    <div style={{
                        padding: '7px 11px',
                        backgroundColor: '#f8f9fa',
                        borderRadius: '4px',
                        fontSize: '13px',
                        color: '#666'
                    }}>
                        Game ID: {sessionId}
                    </div>
                </div>

                <div style={{
                    backgroundColor: '#f8f9fa',
                    padding: '14px',
                    borderRadius: '5px',
                    marginBottom: '18px'
                }}>
                    <h3 style={{ 
                        margin: '0 0 9px 0',
                        fontSize: '16px'
                    }}>Host: {hostName}</h3>
                    <h3 style={{ 
                        margin: '0',
                        fontSize: '16px'
                    }}>Players ({players.length}/4):</h3>
                </div>

                <div style={{ marginBottom: '30px' }}>
                    {players.length === 0 ? (
                        <p style={{ 
                            textAlign: 'center', 
                            color: '#666',
                            fontSize: '14px'
                        }}>
                            Waiting for players to join...
                        </p>
                    ) : (
                        <ul style={{ 
                            listStyle: 'none',
                            padding: 0,
                            margin: 0
                        }}>
                            {players.map((player, index) => (
                                <li key={index} style={{
                                    padding: '11px 14px',
                                    margin: '7px 0',
                                    backgroundColor: player === hostName ? '#e3f2fd' : '#f8f9fa',
                                    borderRadius: '5px',
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center'
                                }}>
                                    <span style={{ 
                                        fontWeight: '500',
                                        fontSize: '14px'
                                    }}>{player}</span>
                                    {player === hostName && (
                                        <span style={{
                                            fontSize: '13px',
                                            color: '#1976d2',
                                            backgroundColor: '#e3f2fd',
                                            padding: '4px 7px',
                                            borderRadius: '4px'
                                        }}>
                                            Host
                                        </span>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>

                {isHost && (
                    <div style={{ textAlign: 'center', marginTop: '18px' }}>
                        <button
                            onClick={startGame}
                            disabled={players.length < 2}
                            style={{
                                padding: '11px 22px',
                                fontSize: '14px',
                                backgroundColor: players.length >= 2 ? '#4CAF50' : '#cccccc',
                                color: 'white',
                                border: 'none',
                                borderRadius: '5px',
                                cursor: players.length >= 2 ? 'pointer' : 'not-allowed',
                                transition: 'background-color 0.3s'
                            }}
                        >
                            {players.length >= 2 ? 'Start Game' : 'Waiting for Players...'}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}

export default LobbyPage;
