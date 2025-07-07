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
    const [victoryState, setVictoryState] = useState({ show: false, winner: null });
    const [countdown, setCountdown] = useState(5);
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
        players: [],
        otherPlayersHandSizes: {}
    });
    const [sortType, setSortType] = useState('suit');
    const [lastDrawnCardIndex, setLastDrawnCardIndex] = useState(null);
    const [selectedCards, setSelectedCards] = useState([]);
    const [disconnectedPlayer, setDisconnectedPlayer] = useState(null);
    const [isConnected, setIsConnected] = useState(websocketService.getConnectionStatus());
    const [draggedCard, setDraggedCard] = useState(null);
    const [dragOverIndex, setDragOverIndex] = useState(null);
    const [customOrder, setCustomOrder] = useState([]);

    useEffect(() => {
        const storedName = localStorage.getItem("playerName");
        if (!storedName || !sessionId) {
            navigate("/");
            return;
        }

        const handleConnectionChange = (connected) => {
            console.log("Connection status changed:", connected);
            setIsConnected(connected);
        };

        websocketService.addConnectionListener(handleConnectionChange);
        
        setIsConnected(websocketService.getConnectionStatus());
        
        websocketService.connect();

        const handleMessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                const storedName = localStorage.getItem("playerName");
                console.log("Received game message:", data);
                
                if (data.type === 'error') {
                    setErrorMessage(data.message);
                    setSelectedCards([]);
                } else if (data.type === 'player-disconnected') {
                    setDisconnectedPlayer(data);
                } else if (data.type === 'round-complete') {
                    setVictoryState({ 
                        show: true, 
                        winner: data.winner
                    });
                    setCountdown(5);
                    setGameState(prevState => ({
                        ...prevState,
                        scores: data.scores,
                        currentRound: data.currentRound
                    }));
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

        websocketService.send({
            type: "fetch-game-state",
            sessionId,
            playerName: storedName
        });

        return () => {
            websocketService.removeMessageListener(handleMessage);
            websocketService.removeConnectionListener(handleConnectionChange);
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

    useEffect(() => {
        if (victoryState.show && countdown > 0) {
            const timer = setTimeout(() => {
                setCountdown(countdown - 1);
            }, 1000);
            return () => clearTimeout(timer);
        } else if (countdown === 0) {
            setVictoryState({ show: false, winner: null });
            setCountdown(5);
        }
    }, [victoryState.show, countdown]);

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

    const handleOpenHand = (targetHandIndex = null) => {
        if (gameState.gamePhase === 'draw') {
            setErrorMessage("You must draw a card before opening a hand");
            return;
        }

        if (targetHandIndex === null) {
            if (selectedCards.length < 3) {
                setErrorMessage("Select at least 3 cards to open a hand");
                return;
            }
        }

        if (selectedCards.length === gameState.hand.length) {
            setErrorMessage("You must keep at least one card in your hand");
            return;
        }

        if (!gameState.handOpened && targetHandIndex !== null) {
            setErrorMessage("You must open your initial hand before adding to other hands");
            return;
        }
        
        const storedName = localStorage.getItem("playerName");
        websocketService.send({
            type: 'open-hand',
            sessionId,
            playerName: storedName,
            selectedCards: selectedCards.map(index => gameState.hand[index]),
            ...(targetHandIndex !== null && { targetHandIndex })
        });
        setSelectedCards([]);
    };

    const sortHand = (cards, type) => {
        if (!cards || !Array.isArray(cards)) return [];
        
        const cardsWithIndices = cards.map((card, index) => ({
            card,
            originalIndex: index
        }));
        
        const getValue = (cardStr) => {
            if (!cardStr) return 0;
            if (cardStr === 'R') return 999; // Joker gets highest value to be sorted to end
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
            if (!cardStr) return '♠';
            if (cardStr === 'R') return '🃏'; // Joker gets special suit
            if (cardStr.startsWith('10')) return cardStr.charAt(2);
            return cardStr.charAt(1);
        };

        const suitOrder = {'♥': 0, '♠': 1, '♦': 2, '♣': 3, '🃏': 4}; // Joker suit gets highest value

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
            case 'custom':
                if (customOrder.length > 0) {
                    return customOrder.map(index => ({
                        card: cards[index],
                        originalIndex: index
                    }));
                }
                return cardsWithIndices;
            default:
                break;
        }
        return cardsWithIndices;
    };

    const calculateTotalScore = (scores, playerName) => {
        return Object.values(scores[playerName] || {}).reduce((sum, score) => sum + (score || 0), 0);
    };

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
        // Refresh the page after a short delay to ensure navigation completes
        setTimeout(() => {
            window.location.reload();
        }, 100);
    };

    const getExpectedCardCount = (round) => {
        switch (round) {
            case 1: return 3;
            case 2: return 3;
            case 3: return 6;
            case 4: return 6;
            case 5: return 6;
            case 6: return 4;
            case 7: return 4;
            case 8: return 8;
            case 9: return 8;
            case 10: return 8;
            case 11: return 5;
            case 12: return 10;
            case 13: return 13;
            default: return 0;
        }
    };

    const getHighlightStyle = (isActive) => {
        return isActive ? {
            backgroundColor: '#f0f0f0',
            boxShadow: '0 0 14px rgba(74, 175, 80, 0.6)',
            border: '2px solid #4CAF50',
            transform: 'scale(1.018)',
            transition: 'all 0.3s ease'
        } : {
            backgroundColor: '#f0f0f0',
            border: '1px solid #ccc',
            transition: 'all 0.3s ease'
        };
    };

    const getHighlightStyleClockwise = (isActive) => {
        return isActive ? {
            backgroundColor: '#f0f0f0',
            boxShadow: '0 0 14px rgba(74, 175, 80, 0.6)',
            border: '2px solid #4CAF50',
            transform: 'rotate(90deg) scale(1.018)',
            transition: 'all 0.3s ease'
        } : {
            backgroundColor: '#f0f0f0',
            border: '1px solid #ccc',
            transform: 'rotate(90deg)',
            transition: 'all 0.3s ease'
        };
    };

    const getHighlightStyleCounterclockwise = (isActive) => {
        return isActive ? {
            backgroundColor: '#f0f0f0',
            boxShadow: '0 0 14px rgba(74, 175, 80, 0.6)',
            border: '2px solid #4CAF50',
            transform: 'rotate(-90deg) scale(1.018)',
            transition: 'all 0.3s ease'
        } : {
            backgroundColor: '#f0f0f0',
            border: '1px solid #ccc',
            transform: 'rotate(-90deg)',
            transition: 'all 0.3s ease'
        };
    };



    const getRotatedPositions = () => {
        const storedName = localStorage.getItem("playerName");
        const playerIndex = gameState.players.indexOf(storedName);
        if (playerIndex === -1) return [];
        
        const rotated = [...gameState.players.slice(playerIndex + 1), 
                        ...gameState.players.slice(0, playerIndex)];
        
        rotated.push(storedName);
        
        while (rotated.length < 4) {
            rotated.unshift(null);
        }
        
        return rotated;
    };

    // Helper function to determine if we can add cards to hands
    const canAddToHands = () => {
        return gameState?.isYourTurn && 
               gameState?.gamePhase !== 'draw' && 
               gameState.handOpened &&
               selectedCards.length > 0;
    };

    // Helper function to determine if we can open initial hand
    const canOpenInitialHand = () => {
        return gameState?.isYourTurn && 
               gameState?.gamePhase !== 'draw' && 
               !gameState.handOpened &&
               (selectedCards || []).length === getExpectedCardCount(gameState.currentRound);
    };

    // Helper function to determine if we can open new hand
    const canOpenNewHand = () => {
        return gameState?.isYourTurn && 
               gameState?.gamePhase !== 'draw' && 
               gameState.handOpened &&
               (selectedCards || []).length >= 3;
    };

    // Add these new functions for drag and drop
    const handleDragStart = (e, index) => {
        if (sortType !== 'custom') return;
        setDraggedCard(index);
    };

    const handleDragOver = (e, index) => {
        if (sortType !== 'custom') return;
        e.preventDefault();
        setDragOverIndex(index);
    };

    const handleDrop = (e, dropIndex) => {
        if (sortType !== 'custom') return;
        e.preventDefault();
        
        if (draggedCard === null || draggedCard === dropIndex) return;
        
        // Create new order based on the drag and drop
        const currentOrder = customOrder.length > 0 ? customOrder : gameState.hand.map((_, i) => i);
        const newOrder = [...currentOrder];
        const draggedIndex = newOrder.indexOf(draggedCard);
        
        newOrder.splice(draggedIndex, 1);
        newOrder.splice(dropIndex, 0, draggedCard);
        
        setCustomOrder(newOrder);
        setDraggedCard(null);
        setDragOverIndex(null);
    };

    // Add this helper function
    const displayCard = (card) => {
        return card === 'R' ? '🃏' : card;
    };

    return (
        <div style={{ padding: '18px', position: 'relative' }}>
            {errorMessage && (
                <div className="mobile-error" style={{
                    position: 'fixed',
                    top: '18px',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    zIndex: 1000,
                    backgroundColor: '#ffebee',
                    color: '#c62828',
                    padding: '11px 18px',
                    borderRadius: '4px',
                    boxShadow: '0 4px 6px rgba(0,0,0,0.1)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    minWidth: '270px',
                    maxWidth: '80%',
                    animation: 'slideDown 0.3s ease-out'
                }}>
                    <span style={{ 
                        flex: 1,
                        marginRight: '11px',
                        fontSize: '14px'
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
                            fontSize: '18px',
                            padding: '0 7px',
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

            {disconnectedPlayer && (
                <div className="mobile-disconnect" style={{
                    backgroundColor: '#ff5252',
                    color: 'white',
                    padding: '14px',
                    borderRadius: '7px',
                    marginBottom: '18px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: '14px'
                }}>
                    <div>
                        <strong>{disconnectedPlayer.playerName}</strong> has disconnected.
                        {disconnectedPlayer.wasHost ? " (Host)" : ""}
                    </div>
                    <button
                        onClick={handleReturnToMenu}
                        className="mobile-full-width"
                        style={{
                            padding: '7px 14px',
                            backgroundColor: 'white',
                            color: '#ff5252',
                            border: 'none',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            fontWeight: 'bold',
                            fontSize: '13px'
                        }}
                    >
                        Return to Menu
                    </button>
                </div>
            )}

            {victoryState.show && (
                <div style={{
                    position: 'fixed',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    backgroundColor: 'rgba(0, 0, 0, 0.7)',
                    display: 'flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                    zIndex: 1000,
                    animation: 'fadeIn 0.3s ease-in'
                }}>
                    <div className="mobile-victory-modal" style={{
                        backgroundColor: 'white',
                        padding: '30px',
                        borderRadius: '10px',
                        textAlign: 'center',
                        boxShadow: '0 4px 6px rgba(0, 0, 0, 0.1)',
                        animation: 'scaleIn 0.3s ease-out'
                    }}>
                        <h2 className="mobile-text-large" style={{ 
                            margin: '0 0 20px 0',
                            color: '#4CAF50',
                            fontSize: '24px'
                        }}>
                            {victoryState.winner === localStorage.getItem("playerName") 
                                ? '🎉 You Won! 🎉' 
                                : `🎉 ${victoryState.winner} Won! 🎉`}
                        </h2>
                        <p className="mobile-text-medium" style={{ 
                            fontSize: '18px',
                            color: '#666',
                            margin: '0'
                        }}>
                            Next round starting in {countdown} seconds...
                        </p>
                    </div>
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

                    @keyframes pulse {
                        0% {
                            transform: scale(1);
                            opacity: 1;
                        }
                        50% {
                            transform: scale(1.2);
                            opacity: 0.8;
                        }
                        100% {
                            transform: scale(1);
                            opacity: 1;
                        }
                    }

                    @keyframes fadeIn {
                        from { opacity: 0; }
                        to { opacity: 1; }
                    }

                    @keyframes scaleIn {
                        from { transform: scale(0.8); opacity: 0; }
                        to { transform: scale(1); opacity: 1; }
                    }
                `}
            </style>

            <div className="mobile-container" style={{ 
                padding: '2px',
                maxWidth: '1440px',
                margin: '0 auto',
                fontFamily: 'Arial, sans-serif',
                display: 'flex',
                gap: '2px'
            }}>
                <div style={{
                    flex: '1',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px'
                }}>
                    <div className="mobile-nav" style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px',
                        backgroundColor: '#f8f9fa',
                        borderRadius: '7px'
                    }}>
                        <div className="mobile-stack" style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                            <button 
                                onClick={handleReturnToMenu}
                                className="mobile-back-button"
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
                            
                            <div style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '5px',
                                padding: '5px 11px',
                                borderRadius: '14px',
                                backgroundColor: isConnected ? '#e8f5e9' : '#ffebee',
                                color: isConnected ? '#2e7d32' : '#c62828',
                                fontSize: '13px',
                                fontWeight: '500',
                                transition: 'all 0.3s ease'
                            }}>
                                <div style={{
                                    width: '7px',
                                    height: '7px',
                                    borderRadius: '50%',
                                    backgroundColor: isConnected ? '#2e7d32' : '#c62828',
                                    animation: isConnected ? 'pulse 2s infinite' : 'none'
                                }} />
                                {isConnected ? 'Connected' : 'Disconnected'}
                            </div>
                        </div>

                        <div className="mobile-game-info" style={{ textAlign: 'center' }}>
                            <h2 className="mobile-text-large" style={{ margin: '0', fontSize: '20px' }}>
                                Round {gameState?.currentRound || 1}: {ROUND_DESCRIPTIONS[gameState?.currentRound || 1] || ''}
                            </h2>
                            <p className="mobile-text-medium" style={{ margin: '2px 0', color: '#666', fontSize: '13px' }}>Playing as: {localStorage.getItem("playerName")}</p>
                            <p className="mobile-text-medium" style={{ margin: '2px 0', fontSize: '13px' }}>
                                Current Player: {gameState?.currentPlayer || ''} 
                                ({gameState?.gamePhase === 'draw' ? 'Draw Phase' : 'Play Phase'})
                            </p>
                        </div>

                        <div style={{ width: '90px' }}></div>
                    </div>

                    <div className="mobile-game-grid" style={{ 
                        display: 'grid',
                        gridTemplateColumns: '80px 4fr 80px',
                        gridTemplateRows: 'auto 1fr auto',
                        gap: '2px'
                    }}>
                        <div></div>

                        <div style={{ position: 'relative', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                            <div style={{
                                textAlign: 'center',
                                padding: '5px',
                                borderRadius: '4px',
                                minWidth: '120px',
                                backgroundColor: 'transparent',
                                ...getHighlightStyle(getRotatedPositions()[0] && getRotatedPositions()[0] === gameState.currentPlayer)
                            }}>
                                {getRotatedPositions()[0] ? (
                                    <>
                                        <div style={{ fontWeight: 'bold' }}>{getRotatedPositions()[0]}</div>
                                        <div>{gameState?.otherPlayersHandSizes?.[getRotatedPositions()[0]] || 0} cards</div>
                                    </>
                                ) : (
                                    <div style={{ color: '#666', fontStyle: 'italic' }}>No player</div>
                                )}
                            </div>
                        </div>

                        <div></div>

                        <div style={{ position: 'relative', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                            <div style={{
                                textAlign: 'center',
                                padding: '5px',
                                borderRadius: '4px',
                                fontSize: '12px',
                                minWidth: '120px',
                                backgroundColor: 'transparent',
                                ...getHighlightStyleClockwise(getRotatedPositions()[1] && getRotatedPositions()[1] === gameState.currentPlayer)
                            }}>
                                {getRotatedPositions()[1] ? (
                                    <>
                                        <div style={{ fontWeight: 'bold' }}>{getRotatedPositions()[1]}</div>
                                        <div>{gameState?.otherPlayersHandSizes?.[getRotatedPositions()[1]] || 0} cards</div>
                                    </>
                                ) : (
                                    <div style={{ color: '#666', fontStyle: 'italic' }}>No player</div>
                                )}
                            </div>
                        </div>

                        <div className="mobile-table" style={{
                            padding: '18px',
                            backgroundColor: '#f0f8ff',
                            borderRadius: '7px',
                            minHeight: '270px',
                            display: 'flex',
                            flexDirection: 'column'
                        }}>
                            <h3 className="mobile-text-medium" style={{ margin: '0 0 9px 0', textAlign: 'center', fontSize: '16px' }}>Table</h3>
                            <div 
                                onClick={() => {
                                    if (canOpenInitialHand() || canOpenNewHand()) {
                                        handleOpenHand();
                                    }
                                }}
                                style={{ 
                                    flex: 1,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '15px',
                                    padding: '15px',
                                    backgroundColor: (() => {
                                        if (selectedCards.length === 0) return '#fff';
                                        if (canOpenInitialHand()) return '#e8f5e9'; // Light green for initial hand
                                        if (canOpenNewHand()) return '#e3f2fd'; // Light blue for new hand
                                        return '#fff';
                                    })(),
                                    borderRadius: '8px',
                                    border: (() => {
                                        if (selectedCards.length === 0) return '1px solid #ccc';
                                        if (canOpenInitialHand()) return '2px dashed #4CAF50'; // Green for initial hand
                                        if (canOpenNewHand()) return '2px dashed #2196F3'; // Blue for new hand
                                        return '1px solid #ccc';
                                    })(),
                                    cursor: (canOpenInitialHand() || canOpenNewHand()) ? 'pointer' : 'default',
                                    transition: 'all 0.2s ease'
                                }}
                            >
                                {(gameState?.tableCards || []).length > 0 ? (
                                    <div style={{
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '15px',
                                        width: '100%'
                                    }}>
                                        {gameState.tableCards.map((hand, handIndex) => (
                                            <div 
                                                key={`hand-${handIndex}`}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    if (canAddToHands()) {
                                                        handleOpenHand(handIndex);
                                                    }
                                                }}
                                                style={{
                                                    display: 'flex',
                                                    flexWrap: 'nowrap',
                                                    gap: '10px',
                                                    padding: '5px',
                                                    backgroundColor: (() => {
                                                        if (selectedCards.length === 0) return 'rgba(255, 255, 255, 0.5)';
                                                        if (canAddToHands()) return '#e3f2fd'; // Light blue when can add
                                                        return 'rgba(255, 255, 255, 0.5)';
                                                    })(),
                                                    borderRadius: '4px',
                                                    border: (() => {
                                                        if (selectedCards.length === 0) return '1px solid transparent';
                                                        if (canAddToHands()) return '2px dashed #2196F3';
                                                        return '1px solid transparent';
                                                    })(),
                                                    cursor: canAddToHands() ? 'pointer' : 'default',
                                                    transition: 'all 0.2s ease',
                                                    position: 'relative',
                                                    // Add hover effect
                                                    '&:hover': canAddToHands() ? {
                                                        backgroundColor: '#bbdefb',
                                                        transform: 'translateY(-2px)'
                                                    } : {}
                                                }}
                                            >
                                                {/* Overlay message when hovering */}
                                                {canAddToHands() && (
                                                    <div style={{
                                                        position: 'absolute',
                                                        top: '-20px',
                                                        left: '50%',
                                                        transform: 'translateX(-50%)',
                                                        backgroundColor: 'rgba(33, 150, 243, 0.9)',
                                                        color: 'white',
                                                        padding: '2px 8px',
                                                        borderRadius: '4px',
                                                        fontSize: '12px',
                                                        opacity: 0,
                                                        transition: 'opacity 0.2s',
                                                        ':hover': {
                                                            opacity: 1
                                                        }
                                                    }}>
                                                        Click to add cards
                                                    </div>
                                                )}
                                                {hand.map((card, cardIndex) => (
                                                    <div
                                                        key={`card-${handIndex}-${cardIndex}`}
                                                        className="mobile-hand-card"
                                                        style={{
                                                            padding: '20px',
                                                            fontSize: '18px',
                                                            border: '1px solid #ccc',
                                                            borderRadius: '8px',
                                                            backgroundColor: 'white',
                                                            color: card.includes('♥') || card.includes('♦') ? 'red' : 'black',
                                                            width: '60px',
                                                            textAlign: 'center',
                                                            boxSizing: 'border-box',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            justifyContent: 'center'
                                                        }}
                                                    >
                                                        {displayCard(card)}
                                                    </div>
                                                ))}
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
                                        {selectedCards.length > 0 && (canOpenInitialHand() || canOpenNewHand())
                                            ? 'Click here to open selected cards'
                                            : 'No opened hands yet'}
                                    </div>
                                )}
                            </div>
                        </div>

                        <div style={{ position: 'relative', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                            <div style={{
                                textAlign: 'center',
                                padding: '5px',
                                borderRadius: '4px',
                                fontSize: '12px',
                                minWidth: '120px',
                                backgroundColor: 'transparent',
                                ...getHighlightStyleCounterclockwise(getRotatedPositions()[2] && getRotatedPositions()[2] === gameState.currentPlayer)
                            }}>
                                {getRotatedPositions()[2] ? (
                                    <>
                                        <div style={{ fontWeight: 'bold' }}>{getRotatedPositions()[2]}</div>
                                        <div>{gameState?.otherPlayersHandSizes?.[getRotatedPositions()[2]] || 0} cards</div>
                                    </>
                                ) : (
                                    <div style={{ color: '#666', fontStyle: 'italic' }}>No player</div>
                                )}
                            </div>
                        </div>

                        <div></div>

                        <div style={{ position: 'relative' }}>
                            <div style={{
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '15px',
                                padding: '20px',
                                borderRadius: '8px',
                                ...getHighlightStyle(gameState?.isYourTurn)
                            }}>
                                <div className="mobile-button-group" style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    gap: '20px'
                                }}>
                                    <div style={{ flex: 1 }}>
                                        <h3 className="mobile-text-medium">Draw Pile</h3>
                                        <div 
                                            onClick={() => gameState?.gamePhase === 'draw' && gameState?.isYourTurn && handleDrawCard(false)}
                                            className="mobile-card"
                                            style={{
                                                padding: '20px',
                                                border: '1px solid #ccc',
                                                borderRadius: '8px',
                                                textAlign: 'center',
                                                backgroundColor: (gameState?.gamePhase === 'draw' && gameState?.isYourTurn) ? 'white' : '#f0f0f0',
                                                cursor: (gameState?.gamePhase === 'draw' && gameState?.isYourTurn) ? 'pointer' : 'not-allowed'
                                            }}
                                        >
                                            Draw
                                        </div>
                                    </div>

                                    <div style={{ flex: 1 }}>
                                        <h3 className="mobile-text-medium">Discard Pile</h3>
                                        <div 
                                            onClick={() => {
                                                if (gameState?.gamePhase === 'draw' && gameState?.isYourTurn && gameState?.discardPile?.length > 0) {
                                                    handleDrawCard(true);
                                                } else if (gameState?.gamePhase === 'play' && gameState?.isYourTurn) {
                                                    handleDiscard(false);
                                                }
                                            }}
                                            className="mobile-card"
                                            style={{
                                                padding: '20px',
                                                border: selectedCards.length === 1 && gameState?.gamePhase === 'play' && gameState?.isYourTurn
                                                    ? '2px dashed #4CAF50'
                                                    : '1px solid #ccc',
                                                borderRadius: '8px',
                                                textAlign: 'center',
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
                                                color: (() => {
                                                    const topCard = gameState?.discardPile?.[gameState.discardPile.length - 1];
                                                    return topCard && (topCard.includes('♥') || topCard.includes('♦')) ? 'red' : 'black';
                                                })(),
                                                width: '60px',
                                                boxSizing: 'border-box',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center'
                                            }}
                                        >
                                            {gameState?.discardPile?.length > 0 
                                                ? displayCard(gameState.discardPile[gameState.discardPile.length - 1])
                                                : 'Empty'}
                                        </div>
                                    </div>
                                </div>

                                <div className="mobile-button-group" style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '10px'
                                }}>
                                    <h3 className="mobile-text-medium" style={{ margin: 0 }}>Sort by:</h3>
                                    
                                    {/* Desktop buttons */}
                                    <div className="desktop-sort-buttons" style={{
                                        display: 'flex',
                                        gap: '8px'
                                    }}>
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
                                        <button
                                            onClick={() => setSortType('custom')}
                                            style={{
                                                padding: '8px 16px',
                                                fontSize: '14px',
                                                backgroundColor: sortType === 'custom' ? '#4CAF50' : '#f0f0f0',
                                                color: sortType === 'custom' ? 'white' : 'black',
                                                border: 'none',
                                                borderRadius: '4px',
                                                cursor: 'pointer'
                                            }}
                                        >
                                            Custom
                                        </button>
                                    </div>
                                    
                                    {/* Mobile dropdown */}
                                    <div className="mobile-sort-dropdown" style={{
                                        display: 'none'
                                    }}>
                                        <select
                                            value={sortType}
                                            onChange={(e) => setSortType(e.target.value)}
                                            style={{
                                                padding: '8px 12px',
                                                fontSize: '14px',
                                                border: '1px solid #ccc',
                                                borderRadius: '4px',
                                                backgroundColor: 'white',
                                                cursor: 'pointer',
                                                minWidth: '120px'
                                            }}
                                        >
                                            <option value="number">Number</option>
                                            <option value="suit">Suit</option>
                                            <option value="custom">Custom</option>
                                        </select>
                                    </div>
                                </div>

                                <div>
                                    <h3 className="mobile-text-medium">Your Hand ({(gameState?.hand || []).length || 0} cards):</h3>
                                    <div className="mobile-hand" style={{ 
                                        display: 'flex', 
                                        flexWrap: 'wrap', 
                                        gap: '10px',
                                        position: 'relative'
                                    }}>
                                        {sortHand(gameState?.hand || [], sortType).map(({ card, originalIndex }, displayIndex) => (
                                            <div 
                                                key={`${card}-${originalIndex}`} 
                                                style={{ 
                                                    display: 'flex', 
                                                    alignItems: 'center',
                                                    position: 'relative'
                                                }}
                                            >
                                                {sortType === 'custom' && dragOverIndex === displayIndex && (
                                                    <div
                                                        style={{
                                                            position: 'absolute',
                                                            left: '-5px',
                                                            height: '70px',
                                                            width: '2px',
                                                            backgroundColor: '#2196F3',
                                                            transition: 'all 0.2s ease',
                                                            zIndex: 1
                                                        }}
                                                    />
                                                )}
                                                <button
                                                    draggable={sortType === 'custom'}
                                                    onDragStart={(e) => handleDragStart(e, originalIndex)}
                                                    onDragOver={(e) => handleDragOver(e, displayIndex)}
                                                    onDrop={(e) => handleDrop(e, displayIndex)}
                                                    onClick={() => handleCardSelect(card, originalIndex)}
                                                    disabled={!gameState?.isYourTurn}
                                                    className="mobile-card"
                                                    style={{
                                                        padding: '20px',
                                                        fontSize: '18px',
                                                        border: selectedCards.includes(originalIndex) 
                                                            ? '2px solid #4CAF50' 
                                                            : '1px solid #ccc',
                                                        borderRadius: '8px',
                                                        width: '60px',
                                                        backgroundColor: originalIndex === lastDrawnCardIndex 
                                                            ? '#fff3cd' 
                                                            : selectedCards.includes(originalIndex)
                                                                ? '#e8f5e9'
                                                                : gameState?.isYourTurn 
                                                                    ? 'white' 
                                                                    : '#f0f0f0',
                                                        cursor: sortType === 'custom' ? 'move' : (gameState?.isYourTurn ? 'pointer' : 'not-allowed'),
                                                        color: card.includes('♥') || card.includes('♦') ? 'red' : 'black',
                                                        transition: 'all 0.3s ease',
                                                        position: 'relative',
                                                        boxSizing: 'border-box',
                                                        margin: '1px',
                                                        height: '70px',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center'
                                                    }}
                                                >
                                                    {displayCard(card)}
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                                {gameState?.isYourTurn && (
                                <div style={{
                                    position: 'absolute',
                                    bottom: '-23px',
                                    left: '50%',
                                    transform: 'translateX(-50%)',
                                    color: '#666',
                                    fontSize: '13px',
                                    fontStyle: 'italic',
                                    whiteSpace: 'nowrap',
                                    backgroundColor: 'white',
                                    padding: '4px 7px',
                                    borderRadius: '4px'
                                }}>
                                    {gameState.gamePhase === 'draw' 
                                        ? 'Draw a card before opening a hand'
                                        : selectedCards.length === 0
                                            ? !gameState.handOpened
                                                ? `Select ${getExpectedCardCount(gameState.currentRound)} cards to open initial hand`
                                                : 'Select 3+ cards to open new hand or add to existing hands'
                                            : !gameState.handOpened
                                                ? selectedCards.length === getExpectedCardCount(gameState.currentRound)
                                                    ? 'Click highlighted area to open initial hand'
                                                    : `Select exactly ${getExpectedCardCount(gameState.currentRound)} cards to open initial hand`
                                                : selectedCards.length >= 3
                                                    ? 'Click highlighted areas to open new hand or add to existing hands'
                                                    : 'Select at least 3 cards to continue'}
                                </div>)}                     
                            </div>                           
                        </div>
                        
                        <div></div>
                    </div>
                </div>

                <div className="mobile-scores" style={{
                    width: '270px',
                    backgroundColor: '#f0f0f0',
                    padding: '14px',
                    borderRadius: '5px',
                    alignSelf: 'flex-start',
                    position: 'sticky',
                    top: '18px',
                    maxHeight: 'calc(90vh - 36px)',
                    overflowY: 'auto'
                }}>
                    <h3 className="mobile-text-medium" style={{ margin: '0 0 9px 0', fontSize: '16px' }}>Round Rules & Scores:</h3>
                    <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '5px'
                    }}>
                        <div className="mobile-score-row" style={{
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

                        {Object.entries(ROUND_DESCRIPTIONS || {}).map(([round, description]) => (
                            <div
                                key={round}
                                className="mobile-round-rules"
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

                        <div
                            className="mobile-score-row"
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
