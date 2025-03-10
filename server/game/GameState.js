class GameState {
    constructor(sessionId, players) {
        this.sessionId = sessionId;
        this.players = players;
        this.currentRound = 1;
        this.scores = {};
        this.players.forEach(player => this.scores[player] = {});
        this.currentPlayerIndex = 0;
        this.deck = [];
        this.discardPile = [];
        this.hands = {};
        this.openedHands = new Set();
        this.gamePhase = "draw"; // draw, play, discard
        this.tableCards = []; // Initialize as empty array instead of object
        this.justOpenedInitialHand = false;
        this.initializeGame();
    }

    static ROUND_RULES = {
        1: { description: "1 set of 3", validate: (cards) => this.validateOneSetOfThree(cards) },
        2: { description: "1 run of 3", validate: (cards) => this.validateOneRunOfThree(cards) },
        3: { description: "1 set of 3 + 1 run of 3", validate: (cards) => this.validateSetAndRun(cards) },
        4: { description: "2 sets of 3", validate: (cards) => this.validateTwoSetsOfThree(cards) },
        5: { description: "2 runs of 3", validate: (cards) => this.validateTwoRunsOfThree(cards) },
        6: { description: "1 set of 4", validate: (cards) => this.validateOneSetOfFour(cards) },
        7: { description: "1 run of 4", validate: (cards) => this.validateOneRunOfFour(cards) },
        8: { description: "1 set of 4 + 1 run of 4", validate: (cards) => this.validateSetAndRunOfFour(cards) },
        9: { description: "2 sets of 4", validate: (cards) => this.validateTwoSetsOfFour(cards) },
        10: { description: "2 runs of 4", validate: (cards) => this.validateTwoRunsOfFour(cards) },
        11: { description: "1 run of 5", validate: (cards) => this.validateOneRunOfFive(cards) },
        12: { description: "2 runs of 5", validate: (cards) => this.validateTwoRunsOfFive(cards) },
        13: { description: "Finish from hand", validate: (cards) => this.validateFinishFromHand(cards) }
    };

    initializeGame() {
        this.deck = this.createDeck();
        this.shuffleDeck();
        this.dealCards();
        this.discardPile = [this.deck.pop()];
        this.justOpenedInitialHand = false;
    }

    createDeck() {
        const suits = ['♥', '♦', '♣', '♠'];
        const values = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
        const deck = [];
        
        for (let i = 0; i < 2; i++) {
            for (let suit of suits) {
                for (let value of values) {
                    deck.push(`${value}${suit}`);
                }
            }
        }
        return deck;
    }

    shuffleDeck() {
        for (let i = this.deck.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [this.deck[i], this.deck[j]] = [this.deck[j], this.deck[i]];
        }
    }

    dealCards() {
        this.hands = {};
        this.players.forEach(player => {
            this.hands[player] = this.deck.splice(0, 13);
        });
    }

    getCurrentPlayer() {
        return this.players[this.currentPlayerIndex];
    }

    nextTurn() {
        this.currentPlayerIndex = (this.currentPlayerIndex + 1) % this.players.length;
        this.gamePhase = "draw";
    }

    drawCard(playerName, fromDiscard = false) {
        if (this.getCurrentPlayer() !== playerName || this.gamePhase !== "draw") {
            return false;
        }

        const card = fromDiscard ? this.discardPile.pop() : this.deck.pop();
        
        if (!fromDiscard && this.deck.length === 0) {
            const topCard = this.discardPile.pop();
            this.deck = this.discardPile;
            this.discardPile = [topCard];
            this.shuffleDeck();
        }

        this.hands[playerName].push(card);
        this.gamePhase = "play";
        return true;
    }

    discardCard(playerName, cardIndex) {
        if (this.getCurrentPlayer() !== playerName || this.gamePhase !== "play") {
            return false;
        }

        const card = this.hands[playerName].splice(cardIndex, 1)[0];
        this.discardPile.push(card);
        this.gamePhase = "draw";
        
        // Reset the justOpenedInitialHand flag when discarding
        this.justOpenedInitialHand = false;

        if (this.hands[playerName].length === 0) {
            this.completeRound();
            return true;
        }

        this.nextTurn();
        return true;
    }

    // Add this helper method to sort cards
    sortCards(cards) {
        // Helper to get numeric value of a card
        const getCardValue = (card) => {
            if (card.startsWith('10')) return 10;
            const value = card.charAt(0);
            if (value === 'A') return 1;
            if (value === 'J') return 11;
            if (value === 'Q') return 12;
            if (value === 'K') return 13;
            return parseInt(value);
        };

        // Helper to get suit value (♥=0, ♠=1, ♦=2, ♣=3)
        const getSuitValue = (card) => {
            const suit = card.startsWith('10') ? card.charAt(2) : card.charAt(1);
            switch (suit) {
                case '♥': return 0;
                case '♠': return 1;
                case '♦': return 2;
                case '♣': return 3;
                default: return 4;
            }
        };

        // First check if it's a run (all same suit)
        const firstSuit = getSuitValue(cards[0]);
        const isRun = cards.every(card => getSuitValue(card) === firstSuit);

        if (isRun) {
            // Sort by value for runs
            return cards.sort((a, b) => getCardValue(a) - getCardValue(b));
        } else {
            // For sets, sort by suit (♥, ♠, ♦, ♣)
            return cards.sort((a, b) => getSuitValue(a) - getSuitValue(b));
        }
    }

    validateOpenHand(playerName, selectedCards, targetHandIndex = null) {
        if (this.gamePhase === 'draw') {
            return {
                success: false,
                message: 'You must draw a card before opening a hand'
            };
        }

        // If player just opened their initial hand, they must discard
        if (this.justOpenedInitialHand) {
            return {
                success: false,
                message: 'You must discard after opening your initial hand'
            };
        }

        // Create a copy of the hand to work with
        let remainingHand = [...this.hands[playerName]];
        // Remove exactly one instance of each selected card
        for (const selectedCard of selectedCards) {
            const cardIndex = remainingHand.indexOf(selectedCard);
            if (cardIndex === -1) {
                return {
                    success: false,
                    message: 'Selected cards are not in your hand'
                };
            }
            remainingHand.splice(cardIndex, 1);
        }
        
        if (remainingHand.length === 0) {
            return {
                success: false,
                message: 'You must keep at least one card in your hand'
            };
        }

        // Check if this is the initial hand opening
        if (!this.openedHands.has(playerName)) {
            // Initial hand opening - must follow the current round rules
            const rule = GameState.ROUND_RULES[this.currentRound];
            if (!rule) {
                return {
                    success: false,
                    message: 'Invalid round rules'
                };
            }

            // Check if the number of cards matches the rule requirement
            const expectedCards = this.getExpectedCardCount(this.currentRound);
            if (selectedCards.length !== expectedCards) {
                return {
                    success: false,
                    message: `Wrong number of cards. Round ${this.currentRound} requires ${expectedCards} cards (${rule.description})`
                };
            }

            if (rule.validate(selectedCards)) {
                this.openedHands.add(playerName);
                // Add the initial hand as a new array in tableCards
                this.tableCards.push(this.sortCards([...selectedCards]));
                // Update the hand to the remaining cards
                this.hands[playerName] = remainingHand;
                // Set the flag that initial hand was just opened
                this.justOpenedInitialHand = true;
                return {
                    success: true,
                    message: 'Initial hand opened successfully. You must discard a card now.'
                };
            }

            return {
                success: false,
                message: `Selected cards do not form a valid ${rule.description}`
            };
        } else {
            // Adding to existing hand
            if (targetHandIndex !== null) {
                if (targetHandIndex < 0 || targetHandIndex >= this.tableCards.length) {
                    return {
                        success: false,
                        message: 'Invalid target hand'
                    };
                }

                // Combine selected cards with the target hand
                const combinedCards = [...this.tableCards[targetHandIndex], ...selectedCards];
                
                // Check if combined cards form a valid set or run
                if (this.isValidSet(combinedCards) || this.isValidRun(combinedCards)) {
                    // Update the target hand with the combined cards
                    this.tableCards[targetHandIndex] = this.sortCards(combinedCards);
                    // Update the player's hand
                    this.hands[playerName] = remainingHand;
                    return {
                        success: true,
                        message: 'Cards added to existing hand successfully'
                    };
                }

                return {
                    success: false,
                    message: 'Combined cards must form a valid set or run'
                };
            }

            // Opening a new hand (not initial hand)
            if (selectedCards.length < 3) {
                return {
                    success: false,
                    message: 'New hands must contain at least 3 cards'
                };
            }

            // Validate new hand
            if (this.isValidSet(selectedCards) || this.isValidRun(selectedCards)) {
                this.tableCards.push(this.sortCards([...selectedCards]));
                this.hands[playerName] = remainingHand;
                return {
                    success: true,
                    message: 'New hand opened successfully'
                };
            }

            return {
                success: false,
                message: 'Cards must form either a valid set or run'
            };
        }
    }

    validateAdditionalHand(selectedCards) {
        // Must have at least 3 cards
        if (selectedCards.length < 3) {
            return {
                success: false,
                message: 'Additional hands must contain at least 3 cards'
            };
        }

        // Check if it's a valid set
        if (this.isValidSet(selectedCards)) {
            return {
                success: true,
                message: 'Valid set opened'
            };
        }

        // Check if it's a valid run
        if (this.isValidRun(selectedCards)) {
            return {
                success: true,
                message: 'Valid run opened'
            };
        }

        return {
            success: false,
            message: 'Cards must form either a valid set (same value, different suits) or a valid run (consecutive values, same suit)'
        };
    }

    // Helper method to check if cards form a valid set
    isValidSet(cards) {
        // All cards must have the same value
        const values = cards.map(card => card.charAt(0));
        if (!values.every(v => v === values[0])) {
            return false;
        }

        // All suits must be different
        const suits = cards.map(card => card.startsWith('10') ? card.charAt(2) : card.charAt(1));
        const uniqueSuits = new Set(suits);
        return uniqueSuits.size === cards.length;
    }

    // Helper method to check if cards form a valid run
    isValidRun(cards) {
        // All cards must be of the same suit
        const suits = cards.map(card => card.startsWith('10') ? card.charAt(2) : card.charAt(1));
        if (!suits.every(s => s === suits[0])) {
            return false;
        }

        // Get the values, with Ace being 1 initially
        const getCardValue = (card) => {
            if (card.startsWith('10')) return 10;
            const value = card.charAt(0);
            if (value === 'A') return 1;
            if (value === 'J') return 11;
            if (value === 'Q') return 12;
            if (value === 'K') return 13;
            return parseInt(value);
        };

        // Try with Ace as 1
        let values = cards.map(getCardValue).sort((a, b) => a - b);
        let isValidLowAce = true;
        for (let i = 1; i < values.length; i++) {
            if (values[i] !== values[i-1] + 1) {
                isValidLowAce = false;
                break;
            }
        }
        if (isValidLowAce) return true;

        // Try with Ace as 14 (high)
        values = cards.map(card => {
            const value = getCardValue(card);
            return value === 1 ? 14 : value;  // Convert Ace from 1 to 14
        }).sort((a, b) => a - b);

        // Check if values are consecutive
        for (let i = 1; i < values.length; i++) {
            if (values[i] !== values[i-1] + 1) {
                return false;
            }
        }

        return true;
    }
    

    // Helper method to determine the expected number of cards for each round
    getExpectedCardCount(round) {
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
    }

    completeRound() {
        // Store who won this round
        const winner = this.players.find(player => this.hands[player].length === 0);
        
        // Calculate scores
        this.players.forEach(player => {
            if (this.hands[player].length > 0) {
                this.scores[player][this.currentRound] = this.calculateHandScore(this.hands[player]);
            } else {
                this.scores[player][this.currentRound] = 0;
            }
        });

        // Send round completion message first
        return {
            type: 'round-complete',
            winner: winner,
            currentRound: this.currentRound,
            nextRound: this.currentRound + 1,
            scores: this.scores
        };
    }

    startNextRound() {
        this.currentRound++;
        if (this.currentRound <= 13) {
            this.tableCards = []; // Reset to empty array
            this.openedHands.clear();
            this.initializeGame();
        }
    }

    calculateHandScore(hand) {
        return hand.reduce((score, card) => {
            const value = card.charAt(0);
            if (value === 'A') return score + 11;
            if (value === 'J' || value === 'Q' || value === 'K' || value === '1') return score + 10;
            return score + parseInt(value);
        }, 0);
    }

    static validateSet(cards, size) {
        if (cards.length !== size) return false;
        
        // Check if all values are the same
        const values = cards.map(card => card.charAt(0));
        if (!values.every(v => v === values[0])) return false;
        
        // Check for duplicate suits
        const suits = cards.map(card => {
            // Handle 10 as a special case
            if (card.startsWith('10')) return card.charAt(2);
            return card.charAt(1);
        });
        
        // If there are any duplicate suits, the set is invalid
        const uniqueSuits = new Set(suits);
        if (uniqueSuits.size !== cards.length) {
            return false;
        }
        
        return true;
    }

    static validateRun(cards, size) {
        if (cards.length !== size) return false;
        const values = cards.map(card => {
            const value = card.charAt(0);
            if (value === 'A') return 1;
            if (value === 'J') return 11;
            if (value === 'Q') return 12;
            if (value === 'K') return 13;
            return parseInt(value);
        }).sort((a, b) => a - b);

        for (let i = 1; i < values.length; i++) {
            if (values[i] !== values[i-1] + 1) return false;
        }
        return true;
    }

    static validateOneSetOfThree(cards) {
        if (cards.length !== 3) return false;
        return this.validateSet(cards, 3);
    }

    static validateOneRunOfThree(cards) {
        if (cards.length !== 3) return false;
        return this.validateRun(cards, 3);
    }

    static validateSetAndRun(cards) {
        if (cards.length !== 5) return false;
        const set = cards.slice(0, 3);
        const run = cards.slice(3);
        return this.validateSet(set, 3) && this.validateRun(run, 4);
    }

    static validateTwoSetsOfThree(cards) {
        if (cards.length !== 6) return false;
        const set1 = cards.slice(0, 3);
        const set2 = cards.slice(3);
        return this.validateSet(set1, 3) && this.validateSet(set2, 3);
    }

    static validateTwoRunsOfThree(cards) {
        if (cards.length !== 6) return false;
        const run1 = cards.slice(0, 3);
        const run2 = cards.slice(3);
        return this.validateRun(run1, 3) && this.validateRun(run2, 3);
    }

    static validateOneSetOfFour(cards) {
        if (cards.length !== 4) return false;
        return this.validateSet(cards, 4);
    }

    static validateOneRunOfFour(cards) {
        if (cards.length !== 4) return false;
        return this.validateRun(cards, 4);
    }

    static validateSetAndRunOfFour(cards) {
        if (cards.length !== 5) return false;
        const set = cards.slice(0, 3);
        const run = cards.slice(3);
        return this.validateSet(set, 3) && this.validateRun(run, 4);
    }

    static validateTwoSetsOfFour(cards) {
        if (cards.length !== 8) return false;
        const set1 = cards.slice(0, 4);
        const set2 = cards.slice(4);
        return this.validateSet(set1, 4) && this.validateSet(set2, 4);
    }

    static validateTwoRunsOfFour(cards) {
        if (cards.length !== 8) return false;
        const run1 = cards.slice(0, 4);
        const run2 = cards.slice(4);
        return this.validateRun(run1, 4) && this.validateRun(run2, 4);
    }

    static validateOneRunOfFive(cards) {
        if (cards.length !== 5) return false;
        return this.validateRun(cards, 5);
    }

    static validateTwoRunsOfFive(cards) {
        if (cards.length !== 10) return false;
        const run1 = cards.slice(0, 5);
        const run2 = cards.slice(5);
        return this.validateRun(run1, 5) && this.validateRun(run2, 5);
    }

    static validateFinishFromHand(cards) {
        if (cards.length !== 13) return false;
        return true; // Assuming any 13 cards are valid for this rule
    }

    getGameState(playerName) {
        // Create an object with hand sizes for all players except the current player
        const otherPlayersHandSizes = {};
        this.players.forEach(player => {
            if (player !== playerName) {
                otherPlayersHandSizes[player] = this.hands[player]?.length || 0;
            }
        });

        return {
            currentRound: this.currentRound,
            currentPlayer: this.getCurrentPlayer(),
            hand: this.hands[playerName],
            discardPile: this.discardPile,
            scores: this.scores,
            roundRules: GameState.ROUND_RULES[this.currentRound].description,
            tableCards: this.tableCards, // Now sends array of arrays directly
            handOpened: this.openedHands.has(playerName),
            gamePhase: this.gamePhase,
            isYourTurn: this.getCurrentPlayer() === playerName,
            players: this.players,
            otherPlayersHandSizes
        };
    }
}

module.exports = GameState;