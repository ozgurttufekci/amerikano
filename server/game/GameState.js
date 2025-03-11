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
        const getValue = (card, aceHigh = false) => {
            const value = card.charAt(0);
            if (value === 'A') return aceHigh ? 14 : 1;
            if (value === 'J') return 11;
            if (value === 'Q') return 12;
            if (value === 'K') return 13;
            return card.startsWith('10') ? 10 : parseInt(value);
        };

        const getSuit = (card) => {
            if (card.startsWith('10')) return card.charAt(2);
            return card.charAt(1);
        };

        // Try both Ace values and use the one that forms a valid run if possible
        const trySort = (cards, aceHigh) => {
            return [...cards].sort((a, b) => {
                const valueA = getValue(a, aceHigh);
                const valueB = getValue(b, aceHigh);
                if (valueA === valueB) {
                    return getSuit(a).localeCompare(getSuit(b));
                }
                return valueA - valueB;
            });
        };

        // First try with Ace high
        const highSort = trySort(cards, true);
        if (this.isValidRun(highSort)) {
            // For Q,K,A runs, we want to display in ascending order (Q,K,A)
            const hasQKA = highSort.some(card => card.charAt(0) === 'Q') &&
                          highSort.some(card => card.charAt(0) === 'K') &&
                          highSort.some(card => card.charAt(0) === 'A');
            
            if (hasQKA) {
                // Sort in ascending order with Ace being highest
                return [...cards].sort((a, b) => {
                    const valueA = getValue(a, true);
                    const valueB = getValue(b, true);
                    if (valueA === valueB) {
                        return getSuit(a).localeCompare(getSuit(b));
                    }
                    return valueA - valueB;
                });
            }
            return highSort;
        }

        // If that doesn't work, try with Ace low
        const lowSort = trySort(cards, false);
        if (this.isValidRun(lowSort)) {
            return lowSort;
        }

        // If neither forms a valid run, default to Ace high
        return highSort;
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
            if (GameState.validateSet(combinedCards, combinedCards.length) || 
                GameState.validateRun(combinedCards, combinedCards.length)) {
                this.tableCards[targetHandIndex] = [...combinedCards];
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

        // Opening a new hand
        if (!this.openedHands.has(playerName)) {
            // Initial hand opening - must follow round rules
            const roundRule = GameState.ROUND_RULES[this.currentRound];
            if (!roundRule) {
                return {
                    success: false,
                    message: 'Invalid round'
                };
            }

            // Use the round-specific validation
            if (roundRule.validate.call(GameState, selectedCards)) {
                if (this.currentRound === 3) {
                    const firstThree = selectedCards.slice(0, 3);
                    const lastThree = selectedCards.slice(3);
                    
                    // Add as two separate hands
                    this.tableCards.push([...firstThree]);
                    this.tableCards.push([...lastThree]);
                } else {
                    this.tableCards.push([...selectedCards]);
                }
                
                this.hands[playerName] = remainingHand;
                this.openedHands.add(playerName);
                this.justOpenedInitialHand = true;
                
                return {
                    success: true,
                    message: 'Initial hand opened successfully'
                };
            }

            return {
                success: false,
                message: `Invalid hand: Selected cards do not form a valid ${roundRule.description}`
            };
        } else {
            // After initial hand - can open any valid set or run
            if (selectedCards.length < 3) {
                return {
                    success: false,
                    message: 'New hands must contain at least 3 cards'
                };
            }

            // Check if it's a valid set or run
            if (GameState.validateSet(selectedCards, selectedCards.length) || 
                GameState.validateRun(selectedCards, selectedCards.length)) {
                this.tableCards.push([...selectedCards]);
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

    validateAdditionalHand(selectedCards, targetHandIndex = null) {
        console.log('Validating additional hand:', selectedCards);
        if (targetHandIndex !== null) {
            console.log('Adding to existing hand at index:', targetHandIndex);
            console.log('Existing hand:', this.tableCards[targetHandIndex]);
            const combinedCards = [...this.tableCards[targetHandIndex], ...selectedCards];
            console.log('Combined cards:', combinedCards);
            
            // Check if it's a valid set
            const isSet = this.isValidSet(combinedCards);
            if (isSet) {
                console.log('Valid set formed with combined cards');
                return {
                    success: true,
                    message: 'Valid set formed'
                };
            }

            // Check if it's a valid run
            const isRun = this.isValidRun(combinedCards);
            if (isRun) {
                console.log('Valid run formed with combined cards');
                return {
                    success: true,
                    message: 'Valid run formed'
                };
            }

            console.log('Combined cards form neither a valid set nor run');
            return {
                success: false,
                message: 'Cards must form either a valid set or run'
            };
        }

        // Must have at least 3 cards for new hand
        if (selectedCards.length < 3) {
            console.log('New hand invalid: less than 3 cards');
            return {
                success: false,
                message: 'Additional hands must contain at least 3 cards'
            };
        }

        // Check if it's a valid set
        if (this.isValidSet(selectedCards)) {
            console.log('Valid set for new hand');
            return {
                success: true,
                message: 'Valid set opened'
            };
        }

        // Check if it's a valid run
        if (this.isValidRun(selectedCards)) {
            console.log('Valid run for new hand');
            return {
                success: true,
                message: 'Valid run opened'
            };
        }

        console.log('New hand forms neither a valid set nor run');
        return {
            success: false,
            message: 'Cards must form either a valid set (same value, different suits) or a valid run (consecutive values, same suit)'
        };
    }

    // Helper method to check if cards form a valid set
    isValidSet(cards) {
        console.log('Verifying set:', cards);
        if (cards.length < 3) {
            console.log('Set invalid: less than 3 cards');
            return false;
        }
        
        // Get the value of the first card
        const firstValue = cards[0].charAt(0);
        console.log('First card value:', firstValue);
        
        // Check if all cards have the same value but different suits
        const suits = new Set();
        for (const card of cards) {
            const value = card.charAt(0);
            const suit = card.charAt(1);
            
            // Handle 10 as a special case
            if (card.startsWith('10')) {
                if ('10' !== firstValue) {
                    console.log('Set invalid: 10 mismatch with', firstValue);
                    return false;
                }
                suits.add(card.charAt(2));
            } else {
                if (value !== firstValue) {
                    console.log('Set invalid: value mismatch', value, '≠', firstValue);
                    return false;
                }
                suits.add(suit);
            }
        }
        
        // Check if number of unique suits equals number of cards
        const isValid = suits.size === cards.length;
        console.log('Set validation result:', isValid, 'Unique suits:', Array.from(suits));
        return isValid;
    }

    isValidRun(cards) {
        console.log('Validating run:', cards);
        if (cards.length < 3) {
            console.log('Run invalid: less than 3 cards');
            return false;
        }
        
        // Get the suit of the first card
        const suit = cards[0].charAt(cards[0].startsWith('10') ? 2 : 1);
        console.log('Run suit:', suit);
        
        // Check if all cards have the same suit
        for (const card of cards) {
            const cardSuit = card.charAt(card.startsWith('10') ? 2 : 1);
            if (cardSuit !== suit) {
                console.log('Run invalid: suit mismatch', cardSuit, '≠', suit);
                return false;
            }
        }
        
        // Helper function to convert card values to numbers
        const getValues = (aceHigh) => {
            return cards.map(card => {
                if (card.startsWith('10')) return 10;
                const value = card.charAt(0);
                if (value === 'A') return aceHigh ? 14 : 1;
                if (value === 'J') return 11;
                if (value === 'Q') return 12;
                if (value === 'K') return 13;
                return parseInt(value);
            }).sort((a, b) => a - b);
        };

        // Try with Ace as low (1)
        const lowValues = getValues(false);
        console.log('Card values (Ace low):', lowValues);
        let isValidLow = true;
        for (let i = 1; i < lowValues.length; i++) {
            if (lowValues[i] !== lowValues[i-1] + 1) {
                console.log('Non-consecutive values found with Ace low:', lowValues[i-1], 'and', lowValues[i]);
                isValidLow = false;
                break;
            }
        }
        if (isValidLow) {
            console.log('Valid run found with Ace low');
            return true;
        }

        // Try with Ace as high (14)
        const highValues = getValues(true);
        console.log('Card values (Ace high):', highValues);
        let isValidHigh = true;
        for (let i = 1; i < highValues.length; i++) {
            if (highValues[i] !== highValues[i-1] + 1) {
                console.log('Non-consecutive values found with Ace high:', highValues[i-1], 'and', highValues[i]);
                isValidHigh = false;
                break;
            }
        }
        
        if (isValidHigh) {
            console.log('Valid run found with Ace high');
        } else {
            console.log('No valid run found with either Ace high or low');
        }
        return isValidHigh;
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
        console.log('Validating set:', cards, 'Expected size:', size);
        
        if (cards.length !== size) {
            console.log('Invalid set length:', cards.length, 'Expected:', size);
            return false;
        }
        
        // Check if all values are the same
        const values = cards.map(card => card.charAt(0));
        console.log('Card values:', values);
        
        const allSameValue = values.every(v => v === values[0]);
        if (!allSameValue) {
            console.log('Values are not all the same');
            return false;
        }
        
        // Check for duplicate suits
        const suits = cards.map(card => {
            // Handle 10 as a special case
            if (card.startsWith('10')) return card.charAt(2);
            return card.charAt(1);
        });
        console.log('Card suits:', suits);
        
        // If there are any duplicate suits, the set is invalid
        const uniqueSuits = new Set(suits);
        console.log('Unique suits:', Array.from(uniqueSuits));
        
        if (uniqueSuits.size !== cards.length) {
            console.log('Duplicate suits found');
            return false;
        }
        
        console.log('Valid set found');
        return true;
    }

    static validateRun(cards, size) {
        console.log('Validating run:', cards, 'Expected size:', size);
        
        if (cards.length !== size) {
            console.log('Invalid run length:', cards.length, 'Expected:', size);
            return false;
        }
        
        // Check if all cards have the same suit
        const suits = cards.map(card => card.charAt(card.startsWith('10') ? 2 : 1));
        console.log('Card suits:', suits);
        
        if (!suits.every(s => s === suits[0])) {
            console.log('Cards are not all the same suit');
            return false;
        }

        // Helper function to convert card values to numbers
        const getValues = (aceHigh) => {
            return cards.map(card => {
                if (card.startsWith('10')) return 10;
                const value = card.charAt(0);
                if (value === 'A') return aceHigh ? 14 : 1;
                if (value === 'J') return 11;
                if (value === 'Q') return 12;
                if (value === 'K') return 13;
                return parseInt(value);
            }).sort((a, b) => a - b);
        };

        // Try with Ace as low (1)
        const lowValues = getValues(false);
        console.log('Card values (Ace low):', lowValues);
        let isValidLow = true;
        for (let i = 1; i < lowValues.length; i++) {
            if (lowValues[i] !== lowValues[i-1] + 1) {
                console.log('Non-consecutive values found with Ace low:', lowValues[i-1], 'and', lowValues[i]);
                isValidLow = false;
                break;
            }
        }
        if (isValidLow) {
            console.log('Valid run found with Ace low');
            return true;
        }

        // Try with Ace as high (14)
        const highValues = getValues(true);
        console.log('Card values (Ace high):', highValues);
        let isValidHigh = true;
        for (let i = 1; i < highValues.length; i++) {
            if (highValues[i] !== highValues[i-1] + 1) {
                console.log('Non-consecutive values found with Ace high:', highValues[i-1], 'and', highValues[i]);
                isValidHigh = false;
                break;
            }
        }
        
        if (isValidHigh) {
            console.log('Valid run found with Ace high');
        } else {
            console.log('No valid run found with either Ace high or low');
        }
        return isValidHigh;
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
        console.log('Validating set and run combination for cards:', cards);
        if (cards.length !== 6) {
            console.log('Invalid length:', cards.length, 'Expected: 6');
            return false;
        }
        
        // Try both combinations: set+run and run+set
        const firstThree = cards.slice(0, 3);
        const lastThree = cards.slice(3);
        
        console.log('Trying first combination:');
        console.log('First three (potential set):', firstThree);
        console.log('Last three (potential run):', lastThree);
        
        // Check if it's a set followed by a run
        const isFirstSet = this.validateSet(firstThree, 3);
        const isLastRun = this.validateRun(lastThree, 3);
        console.log('First three as set:', isFirstSet);
        console.log('Last three as run:', isLastRun);
        
        if (isFirstSet && isLastRun) {
            console.log('Valid combination found: set followed by run');
            return true;
        }
        
        console.log('Trying second combination:');
        console.log('First three (potential run):', firstThree);
        console.log('Last three (potential set):', lastThree);
        
        // Check if it's a run followed by a set
        const isFirstRun = this.validateRun(firstThree, 3);
        const isLastSet = this.validateSet(lastThree, 3);
        console.log('First three as run:', isFirstRun);
        console.log('Last three as set:', isLastSet);
        
        if (isFirstRun && isLastSet) {
            console.log('Valid combination found: run followed by set');
            return true;
        }
        
        console.log('No valid combination found');
        return false;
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

    // Add new method to initialize game with specific round
    initializeGameWithRound(startingRound) {
        // Validate round number
        const round = Math.min(13, Math.max(1, startingRound));
        
        // Set the current round
        this.currentRound = round;
        
        // Initialize empty scores for skipped rounds
        this.players.forEach(player => {
            for (let i = 1; i < round; i++) {
                if (!this.scores[player][i]) {
                    this.scores[player][i] = 0;
                }
            }
        });
        
        // Initialize the game state
        this.initializeGame();
    }
}

module.exports = GameState;