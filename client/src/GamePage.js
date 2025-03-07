import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

function GamePage() {
    const { sessionId } = useParams();
    const [playerHand, setPlayerHand] = useState([]);
    const [discardPile, setDiscardPile] = useState([]);
    const [currentPlayer, setCurrentPlayer] = useState("");
    const [playerTurn, setPlayerTurn] = useState(false);
    const [ws, setWs] = useState(null);

    useEffect(() => {
        console.log("GamePage mounted");
        const storedName = localStorage.getItem("playerName");
        console.log("Player name:", storedName);
        console.log("Session ID:", sessionId);

        // Create WebSocket connection
        const websocket = new WebSocket("ws://localhost:8080");

        websocket.onopen = () => {
            console.log("WebSocket connected");
            // Fetch game state once connected
            websocket.send(JSON.stringify({
                type: "fetch-game-state",
                sessionId,
                playerName: storedName
            }));
        };

        websocket.onmessage = (event) => {
            console.log("Received message:", event.data);
            const data = JSON.parse(event.data);
            
            if (data.type === "game-started") {
                console.log("Setting game state:", data);
                setPlayerHand(data.hand);
                setDiscardPile(data.discardPile);
                setCurrentPlayer(data.currentPlayer);
                setPlayerTurn(data.currentPlayer === storedName);
            }
        };

        websocket.onerror = (error) => {
            console.error("WebSocket error:", error);
        };

        websocket.onclose = () => {
            console.log("WebSocket disconnected");
        };

        setWs(websocket);

        // Cleanup on unmount
        return () => {
            console.log("GamePage unmounting");
            websocket.close();
        };
    }, [sessionId]);

    // Log render
    console.log("Rendering GamePage with state:", {
        playerHand,
        discardPile,
        currentPlayer,
        playerTurn
    });

    return (
        <div>
            <h1>Game Room: {sessionId}</h1>
            <h2>Current Player: {currentPlayer || "Loading..."}</h2>
            {playerTurn ? <p>Your Turn</p> : <p>Waiting for {currentPlayer || "..."}</p>}
            
            <h3>Your Hand ({playerHand.length} cards):</h3>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                {playerHand.map((card, index) => (
                    <button 
                        key={index} 
                        onClick={() => {
                            console.log("Clicked card:", card);
                            // Add discard logic here
                        }}
                        style={{ 
                            padding: '20px', 
                            fontSize: '18px',
                            margin: '5px',
                            minWidth: '60px'
                        }}
                    >
                        {card}
                    </button>
                ))}
            </div>

            <h3>Discard Pile:</h3>
            <p>{discardPile.length > 0 ? discardPile[discardPile.length - 1] : "Empty"}</p>

            {playerTurn && (
                <button 
                    onClick={() => {
                        console.log("Draw card clicked");
                        // Add draw logic here
                    }}
                    style={{
                        padding: '10px 20px',
                        fontSize: '16px',
                        marginTop: '20px'
                    }}
                >
                    Draw Card
                </button>
            )}
        </div>
    );
}

export default GamePage;
