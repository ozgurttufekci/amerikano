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
    const [errorMessage, setErrorMessage] = useState(null);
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
        canPlay: false,
        tableCards: [],
        players: []
    });
    const [disconnectedPlayer, setDisconnectedPlayer] = useState(null);
    const [sortType, setSortType] = useState('suit');
    const [lastDrawnCardIndex, setLastDrawnCardIndex] = useState(null);
    const [selectedCards, setSelectedCards] = useState([]);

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
                
                if (data.type === 'error') {
                    setErrorMessage(data.message);
                    setSelectedCards([]);
                } else if (data.type === 'player-disconnected') {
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

    useEffect(() => {
        if (errorMessage) {
            const timer = setTimeout(() => {
                setErrorMessage(null);
            }, 5000);
            return () => clearTimeout(timer);
        }
    }, [errorMessage]);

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

    const handleCardSelect = (card, originalIndex) => {
        if (!gameState.isYourTurn) return;
        
        if (selectedCards.includes(originalIndex)) {
            setSelectedCards(selectedCards.filter(i => i !== originalIndex));
        } else {
            setSelectedCards([...selectedCards, originalIndex]);
        }
    };

    const handleDiscard = (fromButton = false) => {
        if (selectedCards.length !== 1) {
            if (fromButton) {
                setErrorMessage("Select exactly one card to discard");
            }
            return;
        }
        
        const storedName = localStorage.getItem("playerName");
        websocketService.send({
            type: 'discard-card',
            sessionId,
            playerName: storedName,
            cardIndex: selectedCards[0]
        });
        setSelectedCards([]);
    };

    const handleOpenHand = (fromButton = false) => {
        if (gameState.gamePhase === 'draw') {
            setErrorMessage("You must draw a card before opening a hand");
            return;
        }

        if (selectedCards.length < 3) {
            if (fromButton) {
                setErrorMessage("Select at least 3 cards to open a hand");
            }
            return;
        }

        // Check if this would leave the player with no cards
        if (selectedCards.length === gameState.hand.length) {
            setErrorMessage("You must keep at least one card in your hand");
            return;
        }
        
        const storedName = localStorage.getItem("playerName");
        websocketService.send({
            type: 'open-hand',
            sessionId,
            playerName: storedName,
            selectedCards: selectedCards.map(index => gameState.hand[index])
        });
        setSelectedCards([]);
    };

    const sortHand = (cards, type) => {
        if (!cards || !Array.isArray(cards)) return [];
        
        // Create array of objects with card and original index
        const cardsWithIndices = cards.map((card, index) => ({
            card,
            originalIndex: index
        }));
        
        const getValue = (cardStr) => {
            if (!cardStr) return 0;
            if (cardStr.startsWith('10')) return 9;
            
            const value = cardStr.charAt(0);
            const values = {
                '2': 1, '3': 2, '4': 3, '5': 4, '6': 5, 
                '7': 6, '8': 7, '9': 8,
                'J': 10, 'Q': 11, 'K': 12, 'A': 13
            };
            return values[value] || parseInt(value);
        };

        const getSuit = (cardStr) => {
            if (!cardStr) return '♠';  // default suit for invalid cards
            if (cardStr.startsWith('10')) return cardStr.charAt(2);
            return cardStr.charAt(1);
        };

        const suitOrder = {'♥': 0, '♠': 1, '♦': 2, '♣': 3};

        switch(type) {
            case 'number':
                cardsWithIndices.sort((a, b) => {
                    const valueA = getValue(a.card);
                    const valueB = getValue(b.card);
                    if (valueA === valueB) {
                        return suitOrder[getSuit(a.card)] - suitOrder[getSuit(b.card)];
                    }
                    return valueA - valueB;
                });
                break;
            case 'suit':
                cardsWithIndices.sort((a, b) => {
                    const suitA = getSuit(a.card);
                    const suitB = getSuit(b.card);
                    if (suitA === suitB) {
                        return getValue(a.card) - getValue(b.card);
                    }
                    return suitOrder[suitA] - suitOrder[suitB];
                });
                break;
            default:
                // Keep original order
                break;
        }
        return cardsWithIndices;
    };

    // Add a helper function to calculate total score
    const calculateTotalScore = (scores, playerName) => {
        return Object.values(scores[playerName] || {}).reduce((sum, score) => sum + (score || 0), 0);
    };

    // Only handle beforeunload for browser/tab close
    useEffect(() => {
        const handleBeforeUnload = (e) => {
            const storedName = localStorage.getItem("playerName");
            if (storedName) {
                websocketService.send({
                    type: 'player-disconnected',
                    sessionId,
                    playerName: storedName,
                    wasHost: (gameState?.players || [])[0] === storedName
                });
            }
        };

        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, [sessionId, gameState?.players]);

    const handleReturnToMenu = () => {
        const storedName = localStorage.getItem("playerName");
        if (storedName) {
            websocketService.send({
                type: 'player-disconnected',
                sessionId,
                playerName: storedName,
                wasHost: (gameState?.players || [])[0] === storedName
            });
        }
        navigate('/');
    };

    const getExpectedCardCount = (round) => {
        switch (round) {
            case 1: return 3;  // 1 set of 3
            case 2: return 3;  // 1 run of 3
            case 3: return 6;  // 1 set of 3 + 1 run of 3
            case 4: return 6;  // 2 sets of 3
            case 5: return 6;  // 2 runs of 3
            case 6: return 4;  // 1 set of 4
            case 7: return 4;  // 1 run of 4
            case 8: return 8;  // 1 set of 4 + 1 run of 4
            case 9: return 8;  // 2 sets of 4
            case 10: return 8; // 2 runs of 4
            case 11: return 5; // 1 run of 5
            case 12: return 10; // 2 runs of 5
            case 13: return 13; // Finish from hand
            default: return 0;
        }
    };

    return (
        <div style={{ padding: '20px', position: 'relative' }}>
            {errorMessage && (
                <div style={{
                    position: 'fixed',
                    top: '20px',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    zIndex: 1000,
                    backgroundColor: '#ffebee',
                    color: '#c62828',
                    padding: '12px 20px',
                    borderRadius: '4px',
                    boxShadow: '0 4px 6px rgba(0,0,0,0.1)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    minWidth: '300px',
                    maxWidth: '80%',
                    animation: 'slideDown 0.3s ease-out'
                }}>
                    <span style={{ 
                        flex: 1,
                        marginRight: '12px'
                    }}>
                        {errorMessage}
                    </span>
                    <button
                        onClick={() => setErrorMessage(null)}
                        style={{
                            background: 'none',
                            border: 'none',
                            color: '#c62828',
                            cursor: 'pointer',
                            fontSize: '20px',
                            padding: '0 8px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center'
                        }}
                        aria-label="Close error message"
                    >
                        ×
                    </button>
                </div>
            )}

            <style>
                {`
                    @keyframes slideDown {
                        from {
                            transform: translate(-50%, -100%);
                            opacity: 0;
                        }
                        to {
                            transform: translate(-50%, 0);
                            opacity: 1;
                        }
                    }
                `}
            </style>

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
                            onClick={handleReturnToMenu}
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
                                onClick={handleReturnToMenu}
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

                        <h3>Your Hand ({(gameState?.hand || []).length || 0} cards):</h3>
                        <div style={{ 
                            display: 'flex', 
                            flexWrap: 'wrap', 
                            gap: '10px',
                            marginBottom: '20px'
                        }}>
                            {sortHand(gameState?.hand || [], sortType).map(({ card, originalIndex }) => (
                                <button
                                    key={`${card}-${originalIndex}`}
                                    onClick={() => handleCardSelect(card, originalIndex)}
                                    disabled={!gameState?.isYourTurn}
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
                                                : gameState?.isYourTurn 
                                                    ? 'white' 
                                                    : '#f0f0f0',
                                        cursor: gameState?.isYourTurn ? 'pointer' : 'not-allowed',
                                        color: card.includes('♥') || card.includes('♦') ? 'red' : 'black',
                                        transition: 'all 0.3s ease',
                                        position: 'relative'
                                    }}
                                >
                                    {card}
                                    {process.env.NODE_ENV === 'development' && (
                                        <small style={{
                                            position: 'absolute',
                                            bottom: '2px',
                                            right: '2px',
                                            fontSize: '8px',
                                            opacity: 0.5
                                        }}>
                                            {originalIndex}
                                        </small>
                                    )}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div style={{ 
                        display: 'flex', 
                        gap: '20px',
                        marginBottom: '20px'
                    }}>
                        {/* Left side: Discard and Draw piles */}
                        <div style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '20px',
                            minWidth: '120px'  // Ensure minimum width for the piles
                        }}>
                            <div>
                                <h3>Discard Pile:</h3>
                                <div 
                                    onClick={() => {
                                        if (gameState?.gamePhase === 'draw' && gameState?.isYourTurn && gameState?.discardPile?.length > 0) {
                                            handleDrawCard(true);
                                        } else if (gameState?.gamePhase === 'play' && gameState?.isYourTurn) {
                                            handleDiscard(false);
                                        }
                                    }}
                                    style={{
                                        padding: '20px',
                                        border: selectedCards.length === 1 && gameState?.gamePhase === 'play' && gameState?.isYourTurn
                                            ? '2px dashed #4CAF50'
                                            : '1px solid #ccc',
                                        borderRadius: '8px',
                                        width: 'fit-content',
                                        maxWidth: '120px',
                                        fontSize: '18px',
                                        backgroundColor: (() => {
                                            if (gameState?.gamePhase === 'draw' && gameState?.isYourTurn && gameState?.discardPile?.length > 0) {
                                                return '#fff3cd';
                                            } else if (gameState?.gamePhase === 'play' && gameState?.isYourTurn && selectedCards.length === 1) {
                                                return '#e8f5e9';
                                            }
                                            return '#f0f0f0';
                                        })(),
                                        cursor: (() => {
                                            if ((gameState?.gamePhase === 'draw' && gameState?.isYourTurn && gameState?.discardPile?.length > 0) ||
                                                (gameState?.gamePhase === 'play' && gameState?.isYourTurn && selectedCards.length === 1)) {
                                                return 'pointer';
                                            }
                                            return 'not-allowed';
                                        })(),
                                        color: gameState?.discardPile?.length > 0 && 
                                            (gameState.discardPile[gameState.discardPile.length - 1].includes('♥') || 
                                             gameState.discardPile[gameState.discardPile.length - 1].includes('♦')) 
                                            ? 'red' : 'black',
                                        wordBreak: 'break-word',
                                        transition: 'all 0.3s ease',
                                        position: 'relative'
                                    }}
                                >
                                    {gameState?.discardPile?.length > 0 
                                        ? gameState.discardPile[gameState.discardPile.length - 1] 
                                        : 'Empty'}
                                    
                                    {gameState?.gamePhase === 'play' && gameState?.isYourTurn && selectedCards.length === 1 && (
                                        <div style={{
                                            position: 'absolute',
                                            top: '-25px',
                                            left: '50%',
                                            transform: 'translateX(-50%)',
                                            color: '#4CAF50',
                                            fontSize: '14px',
                                            whiteSpace: 'nowrap'
                                        }}>
                                            Click to discard
                                        </div>
                                    )}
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

                        {/* Right side: Table (Opened Hands) */}
                        <div style={{ flex: 1 }}>
                            <h3>Table (Opened Hands):</h3>
                            <div 
                                onClick={() => {
                                    if (gameState?.isYourTurn && gameState?.gamePhase !== 'draw' && (selectedCards || []).length >= 3) {
                                        handleOpenHand(false);
                                    }
                                }}
                                style={{ 
                                    display: 'flex', 
                                    flexWrap: 'wrap', 
                                    gap: '10px',
                                    padding: '15px',
                                    backgroundColor: (() => {
                                        if (gameState?.isYourTurn && gameState?.gamePhase !== 'draw' && (selectedCards || []).length >= 3) {
                                            return gameState.handOpened 
                                                ? '#e3f2fd'
                                                : '#e8f5e9';
                                        }
                                        return '#f0f8ff';
                                    })(),
                                    borderRadius: '8px',
                                    minHeight: '100px',
                                    border: gameState?.isYourTurn && gameState?.gamePhase !== 'draw' && (selectedCards || []).length >= 3
                                        ? '2px dashed #2196F3'
                                        : '1px solid #ccc',
                                    cursor: gameState?.isYourTurn && gameState?.gamePhase !== 'draw' && (selectedCards || []).length >= 3 
                                        ? 'pointer' 
                                        : 'default',
                                    transition: 'all 0.3s ease',
                                    position: 'relative'
                                }}
                            >
                                {/* Existing table cards content */}
                                {(gameState?.tableCards || []).length > 0 ? (
                                    <div style={{
                                        display: 'flex',
                                        flexWrap: 'wrap',
                                        gap: '10px',
                                        width: '100%'
                                    }}>
                                        {(gameState?.tableCards || []).map((card, index) => (
                                            <div
                                                key={index}
                                                style={{
                                                    padding: '20px',
                                                    fontSize: '18px',
                                                    border: '1px solid #ccc',
                                                    borderRadius: '8px',
                                                    backgroundColor: 'white',
                                                    color: card.includes('♥') || card.includes('♦') ? 'red' : 'black',
                                                    zIndex: 1
                                                }}
                                            >
                                                {card}
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <div style={{ 
                                        width: '100%', 
                                        textAlign: 'center', 
                                        color: '#666',
                                        padding: '20px',
                                        fontStyle: 'italic'
                                    }}>
                                        {gameState?.isYourTurn && (selectedCards || []).length >= 3
                                            ? 'Click here to open selected cards'
                                            : 'No opened hands yet'}
                                    </div>
                                )}

                                {/* Helper text */}
                                {gameState?.isYourTurn && (
                                    <div style={{
                                        position: 'absolute',
                                        bottom: '-25px',
                                        left: '50%',
                                        transform: 'translateX(-50%)',
                                        color: '#666',
                                        fontSize: '14px',
                                        fontStyle: 'italic',
                                        whiteSpace: 'nowrap',
                                        backgroundColor: 'white',
                                        padding: '4px 8px',
                                        borderRadius: '4px'
                                    }}>
                                        {gameState.gamePhase === 'draw' 
                                            ? 'Draw a card before opening a hand'
                                            : gameState.handOpened 
                                                ? 'Select 3+ cards to open any valid set or run'
                                                : `Select ${getExpectedCardCount(gameState.currentRound)} cards to open initial hand`}
                                    </div>
                                )}
                            </div>
                        </div>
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
                    <h3 style={{ margin: '0 0 10px 0' }}>Round Rules & Scores:</h3>
                    <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '5px'
                    }}>
                        {/* Add player names as column headers */}
                        <div style={{
                            padding: '5px 10px',
                            borderBottom: '2px solid #dee2e6',
                            marginBottom: '5px',
                            display: 'flex',
                            gap: '10px',
                            alignItems: 'center'
                        }}>
                            <span style={{ minWidth: '25px' }}></span>
                            <span style={{ flex: 1 }}>Round</span>
                            <div style={{ 
                                display: 'flex', 
                                gap: '8px',
                                marginLeft: 'auto'
                            }}>
                                {Object.keys(gameState?.scores || {}).map((player) => (
                                    <span 
                                        key={player}
                                        style={{ 
                                            minWidth: '30px',
                                            textAlign: 'center',
                                            fontWeight: 'bold',
                                            color: player === localStorage.getItem("playerName") ? '#2196F3' : '#333'
                                        }}
                                    >
                                        {player.slice(0, 3)}
                                    </span>
                                ))}
                            </div>
                        </div>

                        {/* Existing round scores */}
                        {Object.entries(ROUND_DESCRIPTIONS || {}).map(([round, description]) => (
                            <div
                                key={round}
                                style={{
                                    padding: '5px 10px',
                                    backgroundColor: Number(round) === gameState?.currentRound ? '#4CAF50' : 'transparent',
                                    color: Number(round) === gameState?.currentRound ? 'white' : 'black',
                                    borderRadius: '3px',
                                    display: 'flex',
                                    gap: '10px',
                                    alignItems: 'center'
                                }}
                            >
                                <span style={{ minWidth: '25px' }}>{round}.</span>
                                <span style={{ flex: 1 }}>{description}</span>
                                <div style={{ 
                                    display: 'flex', 
                                    gap: '8px',
                                    marginLeft: 'auto'
                                }}>
                                    {Object.entries(gameState?.scores || {}).map(([player, scores]) => (
                                        <span 
                                            key={player}
                                            style={{ 
                                                color: scores[round] ? '#dc3545' : Number(round) === gameState?.currentRound ? 'inherit' : '#666',
                                                minWidth: '30px',
                                                textAlign: 'right',
                                                fontWeight: scores[round] ? 'bold' : 'normal'
                                            }}
                                        >
                                            {scores[round] || '-'}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        ))}

                        {/* Total row */}
                        <div
                            style={{
                                padding: '5px 10px',
                                borderTop: '2px solid #dee2e6',
                                marginTop: '5px',
                                display: 'flex',
                                gap: '10px',
                                alignItems: 'center',
                                fontWeight: 'bold'
                            }}
                        >
                            <span style={{ minWidth: '25px' }}>Σ</span>
                            <span style={{ flex: 1 }}>Total</span>
                            <div style={{ 
                                display: 'flex', 
                                gap: '8px',
                                marginLeft: 'auto'
                            }}>
                                {Object.entries(gameState?.scores || {}).map(([player, _]) => (
                                    <span 
                                        key={player}
                                        style={{ 
                                            color: calculateTotalScore(gameState?.scores, player) > 0 ? '#dc3545' : 'inherit',
                                            minWidth: '30px',
                                            textAlign: 'right'
                                        }}
                                    >
                                        {calculateTotalScore(gameState?.scores, player)}
                                    </span>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default GamePage;
