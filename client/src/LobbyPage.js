import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";

const ws = new WebSocket("ws://localhost:8080");

function LobbyPage() {
    const { sessionId } = useParams();
    const navigate = useNavigate();
    const [players, setPlayers] = useState([]);
    const [hostName, setHostName] = useState("");
    const [isHost, setIsHost] = useState(false);

    useEffect(() => {
        const storedName = localStorage.getItem("playerName");

        ws.onmessage = (message) => {
            const data = JSON.parse(message.data);

            if (data.type === "game-joined") {
                setPlayers(data.players);
                setHostName(data.hostName);

                if (storedName && storedName !== data.hostName) {
                    navigate(`/lobby/${sessionId}/${storedName}`);
                }
            } else if (data.type === "game-started") {
                navigate(`/game/${sessionId}`);
            }
        };

        ws.send(JSON.stringify({ 
            type: "fetch-players", 
            sessionId,
            playerName: storedName 
        }));

        setIsHost(storedName === hostName);
    }, [sessionId, navigate, hostName]);

    const startGame = () => {
        if (isHost) {
            const storedName = localStorage.getItem("playerName");
            ws.send(JSON.stringify({ 
                type: "start-game", 
                sessionId,
                playerName: storedName
            }));
        }
    };

    const goBack = () => {
        navigate("/");
    };

    return (
        <div>
            <button onClick={goBack}>⬅ Back</button>
            <h1>Lobby</h1>
            <p>Game ID: <strong>{sessionId}</strong></p>
            <p>Host: <strong>{hostName}</strong></p>
            <h3>Players:</h3>
            <ul>
                {players.map((p, index) => (
                    <li key={index}>{p}</li>
                ))}
            </ul>
            {isHost && <button onClick={startGame}>Start Game</button>}
        </div>
    );
}

export default LobbyPage;
