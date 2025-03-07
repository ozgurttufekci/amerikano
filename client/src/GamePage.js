import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { websocketService } from "./services/websocket";

function GamePage() {
    const { sessionId } = useParams();
    const navigate = useNavigate();
    const [gameState, setGameState] = useState({
        hand: [],
        discardPile: [],
        currentPlayer: "",
        currentRound: 1,
        scores: {},
        roundRules: "",
        handOpened: false,
        gamePhase: "draw",
        isYourTurn: false,
        canPlay: false
    });

    useEffect(() => {
        const storedName = localStorage.getItem("playerName");
        if (!storedName || !sessionId) {
            navigate("/");
            return;
        }

        websocketService.connect();

        const handleMessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                console.log("Received game message:", data);
                setGameState(data);
            } catch (error) {
                console.error("Error handling game message:", error);
            }
        };

        websocketService.addMessageListener(handleMessage);

        // Fetch initial game state
        websocketService.send({
            type: "fetch-game-state",
            sessionId,
            playerName: storedName
        });

        return () => {
            websocketService.removeMessageListener(handleMessage);
        };
    }, [sessionId, navigate]);

    const handleDrawCard = (fromDiscard = false) => {
        if (!gameState.isYourTurn || gameState.gamePhase !== 'draw') {
            alert("You can't draw a card now!");
            return;
        }

        const storedName = localStorage.getItem("playerName");
        websocketService.send({
            type: "draw-card",
            sessionId,
            playerName: storedName,
            fromDiscard
        });
    };

    const handlePlayCard = (cardIndex) => {
        if (!gameState.isYourTurn) {
            alert("It's not your turn!");
            return;
        }

        const storedName = localStorage.getItem("playerName");
        console.log('Playing card:', { cardIndex, playerName: storedName });
        
        websocketService.send({
            type: "play-card",
            sessionId,
            playerName: storedName,
            cardIndex
        });
    };

    return (
        <div style={{ 
            padding: '20px',
            maxWidth: '1200px',
            margin: '0 auto',
            fontFamily: 'Arial, sans-serif'
        }}>
            <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '20px'
            }}>
                <h1>Round {gameState.currentRound}</h1>
                <div style={{
                    backgroundColor: '#f0f0f0',
                    padding: '10px 20px',
                    borderRadius: '5px'
                }}>
                    <h3 style={{ margin: 0 }}>Round Rules: {gameState.roundRules}</h3>
                </div>
            </div>
            
            <div style={{
                backgroundColor: '#f8f9fa',
                padding: '15px',
                borderRadius: '8px',
                marginBottom: '20px'
            }}>
                <h3>Current Player: {gameState.currentPlayer}</h3>
                <p>Phase: {gameState.gamePhase === 'draw' ? 'Draw a card' : 'Discard a card'}</p>
                {gameState.isYourTurn && (
                    <p style={{ color: '#4CAF50', fontWeight: 'bold' }}>
                        {gameState.gamePhase === 'draw' 
                            ? "It's your turn! Draw a card." 
                            : "Choose a card to discard."}
                    </p>
                )}
            </div>

            <div style={{ marginBottom: '30px' }}>
                <h3>Your Hand ({gameState.hand.length} cards):</h3>
                <div style={{ 
                    display: 'flex', 
                    flexWrap: 'wrap', 
                    gap: '10px',
                    marginBottom: '20px'
                }}>
                    {gameState.hand.map((card, index) => (
                        <button
                            key={index}
                            onClick={() => handlePlayCard(index)}
                            disabled={!gameState.isYourTurn}
                            style={{
                                padding: '20px',
                                fontSize: '18px',
                                border: '1px solid #ccc',
                                borderRadius: '8px',
                                minWidth: '60px',
                                backgroundColor: gameState.isYourTurn ? 'white' : '#f0f0f0',
                                cursor: gameState.isYourTurn ? 'pointer' : 'not-allowed',
                                color: card.includes('♥') || card.includes('♦') ? 'red' : 'black'
                            }}
                        >
                            {card}
                        </button>
                    ))}
                </div>
            </div>

            <div style={{ marginBottom: '30px' }}>
                <h3>Discard Pile:</h3>
                {gameState.discardPile.length > 0 && (
                    <div 
                        onClick={() => gameState.gamePhase === 'draw' && handleDrawCard(true)}
                        style={{
                            padding: '20px',
                            border: '1px solid #ccc',
                            borderRadius: '8px',
                            width: 'fit-content',
                            fontSize: '18px',
                            backgroundColor: gameState.gamePhase === 'draw' && gameState.isYourTurn ? 'white' : '#f0f0f0',
                            cursor: gameState.gamePhase === 'draw' && gameState.isYourTurn ? 'pointer' : 'not-allowed',
                            color: gameState.discardPile[0].includes('♥') || gameState.discardPile[0].includes('♦') ? 'red' : 'black'
                        }}
                    >
                        {gameState.discardPile[0]}
                    </div>
                )}
            </div>

            {gameState.isYourTurn && gameState.gamePhase === 'draw' && (
                <button
                    onClick={() => handleDrawCard(false)}
                    style={{
                        padding: '10px 20px',
                        fontSize: '16px',
                        backgroundColor: '#4CAF50',
                        color: 'white',
                        border: 'none',
                        borderRadius: '5px',
                        cursor: 'pointer',
                        marginBottom: '20px'
                    }}
                >
                    Draw from Deck
                </button>
            )}

            <div>
                <h3>Scores:</h3>
                <ul style={{ 
                    listStyle: 'none', 
                    padding: 0,
                    display: 'flex',
                    gap: '20px'
                }}>
                    {Object.entries(gameState.scores).map(([player, score]) => (
                        <li key={player} style={{
                            padding: '10px 20px',
                            backgroundColor: '#f0f0f0',
                            borderRadius: '5px'
                        }}>
                            {player}: {score}
                        </li>
                    ))}
                </ul>
            </div>

            {!gameState.handOpened && (
                <div style={{ marginTop: '20px' }}>
                    <button
                        style={{
                            padding: '10px 20px',
                            fontSize: '16px',
                            backgroundColor: '#2196F3',
                            color: 'white',
                            border: 'none',
                            borderRadius: '5px',
                            cursor: 'pointer'
                        }}
                    >
                        Open Hand
                    </button>
                </div>
            )}
        </div>
    );
}

export default GamePage;
