import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { websocketService } from "./services/websocket";

const ROUND_DESCRIPTIONS = {
    1: "1 set of 3",
    2: "1 run of 3",
    3: "1 set of 3 + 1 run of 3",
    4: "2 sets of 3",
    5: "2 runs of 3",
    6: "1 set of 4",
    7: "1 run of 4",
    8: "1 set of 4 + 1 run of 4",
    9: "2 sets of 4",
    10: "2 runs of 4",
    11: "1 run of 5",
    12: "2 runs of 5",
    13: "Finish from hand"
};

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
    const [disconnectedPlayer, setDisconnectedPlayer] = useState(null);
    const [sortType, setSortType] = useState('suit');
    const [lastDrawnCardIndex, setLastDrawnCardIndex] = useState(null);
    const [selectedCards, setSelectedCards] = useState([]);
    const [actionPhase, setActionPhase] = useState(null);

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
                
                if (data.type === 'player-disconnected') {
                    setDisconnectedPlayer(data);
                } else {
                    setGameState(data);
                    if (data.currentPlayer !== storedName) {
                        setLastDrawnCardIndex(null);
                    }
                }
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
        setLastDrawnCardIndex(gameState.hand.length);

        websocketService.send({
            type: "draw-card",
            sessionId,
            playerName: storedName,
            fromDiscard
        });
    };

    const handleCardSelect = (card, index) => {
        if (!gameState.isYourTurn) return;
        
        const originalIndex = gameState.hand.indexOf(card);
        if (selectedCards.includes(originalIndex)) {
            setSelectedCards(selectedCards.filter(i => i !== originalIndex));
        } else {
            setSelectedCards([...selectedCards, originalIndex]);
        }
    };

    const handleDiscard = () => {
        if (selectedCards.length !== 1) return;
        
        const storedName = localStorage.getItem("playerName");
        websocketService.send({
            type: 'discard-card',
            sessionId,
            playerName: storedName,
            cardIndex: selectedCards[0]
        });
        setSelectedCards([]);
    };

    const handleOpenHand = () => {
        const storedName = localStorage.getItem("playerName");
        websocketService.send({
            type: 'open-hand',
            sessionId,
            playerName: storedName,
            selectedCards: selectedCards.map(index => gameState.hand[index])
        });
        setSelectedCards([]);
        setActionPhase('discard');
    };

    useEffect(() => {
        if (gameState.gamePhase === 'play' && gameState.isYourTurn) {
            setActionPhase('discard');
        }
    }, [gameState.gamePhase, gameState.isYourTurn]);

    const sortHand = (cards, type) => {
        if (!cards) return [];
        
        const getValue = (card) => {
            if (card.startsWith('10')) return 9;  // 9 because we want it between 9 and J
            
            const value = card.charAt(0);
            const values = {
                '2': 1, '3': 2, '4': 3, '5': 4, '6': 5, 
                '7': 6, '8': 7, '9': 8,
                'J': 10, 'Q': 11, 'K': 12, 'A': 13
            };
            return values[value] || parseInt(value);
        };

        const getSuit = (card) => {
            if (card.startsWith('10')) return card.charAt(2);
            return card.charAt(1);
        };

        const suitOrder = {'♥': 0, '♠': 1, '♦': 2, '♣': 3};

        const sortedCards = [...cards];
        
        switch(type) {
            case 'number':
                sortedCards.sort((a, b) => {
                    const valueA = getValue(a);
                    const valueB = getValue(b);
                    if (valueA === valueB) {
                        return suitOrder[getSuit(a)] - suitOrder[getSuit(b)];
                    }
                    return valueA - valueB;
                });
                break;
            case 'suit':
                sortedCards.sort((a, b) => {
                    const suitA = getSuit(a);
                    const suitB = getSuit(b);
                    if (suitA === suitB) {
                        return getValue(a) - getValue(b);
                    }
                    return suitOrder[suitA] - suitOrder[suitB];
                });
                break;
            default:
                // Keep original order
                break;
        }
        return sortedCards;
    };

    return (
        <div style={{ 
            padding: '20px',
            maxWidth: '1400px',
            margin: '0 auto',
            fontFamily: 'Arial, sans-serif',
            display: 'flex',
            gap: '20px'
        }}>
            <div style={{ flex: '1' }}>
                <div style={{
                    marginBottom: '20px',
                    display: 'flex',
                    justifyContent: 'flex-start'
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
                </div>

                {disconnectedPlayer && (
                    <div style={{
                        backgroundColor: '#ff5252',
                        color: 'white',
                        padding: '15px',
                        borderRadius: '8px',
                        marginBottom: '20px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center'
                    }}>
                        <div>
                            <strong>{disconnectedPlayer.playerName}</strong> has disconnected.
                            {disconnectedPlayer.wasHost ? " (Host)" : ""}
                        </div>
                        <button
                            onClick={() => navigate('/')}
                            style={{
                                padding: '8px 16px',
                                backgroundColor: 'white',
                                color: '#ff5252',
                                border: 'none',
                                borderRadius: '4px',
                                cursor: 'pointer',
                                fontWeight: 'bold'
                            }}
                        >
                            Return to Menu
                        </button>
                    </div>
                )}

                <div style={{
                    marginBottom: '20px'
                }}>
                    <h1>Round {gameState?.currentRound || 1}</h1>
                    <h3 style={{ color: '#666', margin: '5px 0' }}>Playing as: {localStorage.getItem("playerName")}</h3>
                </div>

                <div style={{
                    backgroundColor: '#f8f9fa',
                    padding: '15px',
                    borderRadius: '8px',
                    marginBottom: '20px'
                }}>
                    <h3>Current Player: {gameState?.currentPlayer || ''}</h3>
                    <p>Phase: {gameState?.gamePhase === 'draw' ? 'Draw a card' : 'Discard a card'}</p>
                    {gameState?.isYourTurn && (
                        <p style={{ color: '#4CAF50', fontWeight: 'bold' }}>
                            {gameState.gamePhase === 'draw' 
                                ? "It's your turn! Draw a card." 
                                : "Choose a card to discard."}
                        </p>
                    )}
                </div>

                <div style={{ marginBottom: '30px' }}>
                    <div style={{
                        display: 'flex',
                        gap: '10px',
                        marginBottom: '10px',
                        alignItems: 'center'
                    }}>
                        <h3 style={{ margin: 0 }}>Sort by:</h3>
                        <button
                            onClick={() => setSortType('number')}
                            style={{
                                padding: '8px 16px',
                                fontSize: '14px',
                                backgroundColor: sortType === 'number' ? '#4CAF50' : '#f0f0f0',
                                color: sortType === 'number' ? 'white' : 'black',
                                border: 'none',
                                borderRadius: '4px',
                                cursor: 'pointer'
                            }}
                        >
                            Number
                        </button>
                        <button
                            onClick={() => setSortType('suit')}
                            style={{
                                padding: '8px 16px',
                                fontSize: '14px',
                                backgroundColor: sortType === 'suit' ? '#4CAF50' : '#f0f0f0',
                                color: sortType === 'suit' ? 'white' : 'black',
                                border: 'none',
                                borderRadius: '4px',
                                cursor: 'pointer'
                            }}
                        >
                            Suit
                        </button>
                    </div>

                    <h3>Your Hand ({gameState?.hand?.length || 0} cards):</h3>
                    <div style={{ 
                        display: 'flex', 
                        flexWrap: 'wrap', 
                        gap: '10px',
                        marginBottom: '20px'
                    }}>
                        {sortHand(gameState?.hand, sortType).map((card, index) => {
                            const originalIndex = gameState.hand.indexOf(card);
                            return (
                                <button
                                    key={index}
                                    onClick={() => handleCardSelect(card, index)}
                                    disabled={!gameState.isYourTurn}
                                    style={{
                                        padding: '20px',
                                        fontSize: '18px',
                                        border: selectedCards.includes(originalIndex) 
                                            ? '2px solid #4CAF50' 
                                            : '1px solid #ccc',
                                        borderRadius: '8px',
                                        minWidth: '60px',
                                        backgroundColor: originalIndex === lastDrawnCardIndex 
                                            ? '#fff3cd' 
                                            : selectedCards.includes(originalIndex)
                                                ? '#e8f5e9'
                                                : gameState.isYourTurn 
                                                    ? 'white' 
                                                    : '#f0f0f0',
                                        cursor: gameState.isYourTurn ? 'pointer' : 'not-allowed',
                                        color: card.includes('♥') || card.includes('♦') ? 'red' : 'black',
                                        transition: 'all 0.3s ease'
                                    }}
                                >
                                    {card}
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div style={{ marginBottom: '30px' }}>
                    <div style={{
                        display: 'flex',
                        gap: '20px',
                        flexWrap: 'wrap'  // Allow wrapping on smaller screens
                    }}>
                        <div>
                            <h3>Discard Pile:</h3>
                            <div 
                                onClick={() => gameState?.gamePhase === 'draw' && gameState?.discardPile?.length > 0 && handleDrawCard(true)}
                                style={{
                                    padding: '20px',
                                    border: '1px solid #ccc',
                                    borderRadius: '8px',
                                    width: 'fit-content',
                                    maxWidth: '120px', // Limit width to force text wrapping
                                    fontSize: '18px',
                                    backgroundColor: (gameState?.gamePhase === 'draw' && gameState?.isYourTurn && gameState?.discardPile?.length > 0) ? 'white' : '#f0f0f0',
                                    cursor: (gameState?.gamePhase === 'draw' && gameState?.isYourTurn && gameState?.discardPile?.length > 0) ? 'pointer' : 'not-allowed',
                                    color: gameState?.discardPile?.length > 0 && (gameState.discardPile[gameState.discardPile.length - 1].includes('♥') || gameState.discardPile[gameState.discardPile.length - 1].includes('♦')) ? 'red' : 'black',
                                    wordBreak: 'break-word' // Enable text wrapping
                                }}
                            >
                                {gameState?.discardPile?.length > 0 
                                    ? gameState.discardPile[gameState.discardPile.length - 1] 
                                    : 'Empty'}
                            </div>
                        </div>

                        <div>
                            <h3>Draw Pile:</h3>
                            <div 
                                onClick={() => gameState?.gamePhase === 'draw' && gameState?.isYourTurn && handleDrawCard(false)}
                                style={{
                                    padding: '20px',
                                    border: '1px solid #ccc',
                                    borderRadius: '8px',
                                    width: 'fit-content',
                                    maxWidth: '120px',
                                    fontSize: '18px',
                                    backgroundColor: (gameState?.gamePhase === 'draw' && gameState?.isYourTurn) ? 'white' : '#f0f0f0',
                                    cursor: (gameState?.gamePhase === 'draw' && gameState?.isYourTurn) ? 'pointer' : 'not-allowed',
                                    color: 'black',
                                    textAlign: 'center',
                                    wordBreak: 'break-word'
                                }}
                            >
                                Draw
                            </div>
                        </div>
                    </div>
                </div>

                <div>
                    <h3>Scores:</h3>
                    <ul style={{ 
                        listStyle: 'none', 
                        padding: 0,
                        display: 'flex',
                        gap: '20px'
                    }}>
                        {Object.entries(gameState?.scores || {}).map(([player, score]) => (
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

                <div style={{ marginBottom: '20px' }}>
                    {gameState?.isYourTurn && (
                        <div style={{
                            display: 'flex',
                            gap: '10px',
                            alignItems: 'center'
                        }}>
                            {!gameState.handOpened && (
                                <button
                                    onClick={handleOpenHand}
                                    disabled={selectedCards.length === 0}
                                    style={{
                                        padding: '10px 20px',
                                        fontSize: '16px',
                                        backgroundColor: selectedCards.length > 0 ? '#2196F3' : '#ccc',
                                        color: 'white',
                                        border: 'none',
                                        borderRadius: '5px',
                                        cursor: selectedCards.length > 0 ? 'pointer' : 'not-allowed',
                                        transition: 'background-color 0.3s ease'
                                    }}
                                >
                                    Open Hand ({selectedCards.length} cards selected)
                                </button>
                            )}
                            
                            {actionPhase === 'discard' && (
                                <button
                                    onClick={handleDiscard}
                                    disabled={selectedCards.length !== 1}
                                    style={{
                                        padding: '10px 20px',
                                        fontSize: '16px',
                                        backgroundColor: selectedCards.length === 1 ? '#4CAF50' : '#ccc',
                                        color: 'white',
                                        border: 'none',
                                        borderRadius: '5px',
                                        cursor: selectedCards.length === 1 ? 'pointer' : 'not-allowed',
                                        transition: 'background-color 0.3s ease'
                                    }}
                                >
                                    {selectedCards.length === 1 
                                        ? "Discard Selected Card" 
                                        : selectedCards.length === 0 
                                            ? "Select a Card to Discard"
                                            : "Select Only One Card to Discard"}
                                </button>
                            )}
                        </div>
                    )}
                </div>
            </div>

            <div style={{
                width: '300px',
                backgroundColor: '#f0f0f0',
                padding: '15px',
                borderRadius: '5px',
                alignSelf: 'flex-start',
                position: 'sticky',
                top: '20px'
            }}>
                <h3 style={{ margin: '0 0 10px 0' }}>Round Rules:</h3>
                <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '5px'
                }}>
                    {Object.entries(ROUND_DESCRIPTIONS).map(([round, description]) => (
                        <div
                            key={round}
                            style={{
                                padding: '5px 10px',
                                backgroundColor: Number(round) === gameState?.currentRound ? '#4CAF50' : 'transparent',
                                color: Number(round) === gameState?.currentRound ? 'white' : 'black',
                                borderRadius: '3px',
                                display: 'flex',
                                gap: '10px'
                            }}
                        >
                            <span style={{ minWidth: '25px' }}>{round}.</span>
                            <span>{description}</span>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

export default GamePage;
