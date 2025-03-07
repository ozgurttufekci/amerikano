import React, { useState } from "react";
import { useNavigate } from "react-router-dom";

const ws = new WebSocket("ws://localhost:8080");

function MainMenu() {
    const navigate = useNavigate();
    const [sessionId, setSessionId] = useState("");
    const [playerName, setPlayerName] = useState("");

    ws.onmessage = (message) => {
        const data = JSON.parse(message.data);

        if (data.type === "game-created") {
            localStorage.setItem("playerName", playerName);
            navigate(`/lobby/${data.sessionId}/${playerName}`);
        } else if (data.type === "game-joined") {
            localStorage.setItem("playerName", playerName);
            navigate(`/lobby/${sessionId}/${playerName}`);
        }
    };

    const createGame = () => {
        if (!playerName) {
            alert("Enter your name first!");
            return;
        }
        ws.send(JSON.stringify({ type: "create-game", playerName }));
    };

    const joinGame = () => {
        if (!sessionId || !playerName) {
            alert("Enter game ID and your name!");
            return;
        }
        ws.send(JSON.stringify({ type: "join-game", sessionId, playerName }));
    };

    return (
        <div>
            <h1>Card Game</h1>
            <input type="text" placeholder="Your Name" onChange={(e) => setPlayerName(e.target.value)} />

            <button onClick={createGame}>Create Game</button>

            <h2>Join Game</h2>
            <input type="text" placeholder="Game ID" onChange={(e) => setSessionId(e.target.value)} />
            <button onClick={joinGame}>Join</button>
        </div>
    );
}

export default MainMenu;
