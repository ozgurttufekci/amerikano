import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { websocketService } from "./services/websocket";

function LobbyPage() {
    const { sessionId } = useParams();
    const navigate = useNavigate();
    const [players, setPlayers] = useState([]);
    const [hostName, setHostName] = useState("");
    const [isHost, setIsHost] = useState(false);

    useEffect(() => {
        const storedName = localStorage.getItem("playerName");
        if (!storedName || !sessionId) {
            navigate("/");
            return;
        }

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
            maxWidth: '800px',
            margin: '0 auto',
            padding: '20px',
            fontFamily: 'Arial, sans-serif'
        }}>
            <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '30px'
            }}>
                <button 
                    onClick={() => navigate("/")}
                    style={{
                        padding: '8px 16px',
                        fontSize: '14px',
                        cursor: 'pointer',
                        border: '1px solid #ccc',
                        borderRadius: '4px',
                        backgroundColor: '#f8f9fa'
                    }}
                >
                    ← Back to Menu
                </button>
                <div>
                    <h3 style={{ margin: '0' }}>Game ID: <span style={{ color: '#666' }}>{sessionId}</span></h3>
                </div>
            </div>

            <div style={{
                backgroundColor: '#fff',
                borderRadius: '8px',
                padding: '20px',
                boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
                marginBottom: '20px'
            }}>
                <h1 style={{ 
                    textAlign: 'center',
                    marginBottom: '20px',
                    color: '#333'
                }}>
                    Amerikano Lobby
                </h1>

                <div style={{
                    backgroundColor: '#f8f9fa',
                    padding: '15px',
                    borderRadius: '6px',
                    marginBottom: '20px'
                }}>
                    <h3 style={{ margin: '0 0 10px 0' }}>Host: {hostName}</h3>
                    <h3 style={{ margin: '0' }}>Players ({players.length}/4):</h3>
                </div>

                <div style={{ marginBottom: '30px' }}>
                    {players.length === 0 ? (
                        <p style={{ textAlign: 'center', color: '#666' }}>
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
                                    padding: '12px 15px',
                                    margin: '8px 0',
                                    backgroundColor: player === hostName ? '#e3f2fd' : '#f8f9fa',
                                    borderRadius: '6px',
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center'
                                }}>
                                    <span style={{ fontWeight: '500' }}>{player}</span>
                                    {player === hostName && (
                                        <span style={{
                                            fontSize: '14px',
                                            color: '#1976d2',
                                            backgroundColor: '#e3f2fd',
                                            padding: '4px 8px',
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
                    <div style={{ textAlign: 'center' }}>
                        <button
                            onClick={startGame}
                            disabled={players.length < 2}
                            style={{
                                padding: '12px 24px',
                                fontSize: '16px',
                                backgroundColor: players.length >= 2 ? '#4CAF50' : '#cccccc',
                                color: 'white',
                                border: 'none',
                                borderRadius: '6px',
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
