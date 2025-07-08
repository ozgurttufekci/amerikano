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
        this.justOpenedInitialHand = null; // Track which player just opened their initial hand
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
        this.justOpenedInitialHand = null;
    }

    createDeck() {
        const suits = ['♥', '♦', '♣', '♠'];
        const values = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
        const deck = [];
        
        // Create two standard decks
        for (let i = 0; i < 2; i++) {
            for (let suit of suits) {
                for (let value of values) {
                    deck.push(`${value}${suit}`);
                }
            }
        }

        // Add 4 jokers using 'R' as internal representation
        for (let i = 0; i < 4; i++) {
            deck.push('R');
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
        // Reset the justOpenedInitialHand flag when turn changes
        this.justOpenedInitialHand = null;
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
        this.justOpenedInitialHand = null;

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
        if (this.justOpenedInitialHand === playerName) {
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

        // If targetHandIndex is provided, we're adding to an existing hand
        if (targetHandIndex !== null) {
            console.log('Adding cards to existing hand at index:', targetHandIndex);
            const targetSet = this.tableCards[targetHandIndex];
            const combinedCards = [...targetSet, ...selectedCards];
            
            // Check if the combined cards form a valid set or run
            if (GameState.validateSet(combinedCards, combinedCards.length) || 
                GameState.validateRun(combinedCards, combinedCards.length)) {
                
                // Update the existing set with sorted combined cards
                const sortedCombinedCards = this.sortCards(combinedCards);
                this.tableCards[targetHandIndex] = sortedCombinedCards;
                this.hands[playerName] = remainingHand;
                
                return {
                    success: true,
                    message: 'Cards added to existing hand successfully'
                };
            } else {
                return {
                    success: false,
                    message: 'Cards must form a valid set or run when combined with the existing hand'
                };
            }
        }

        // If targetHandIndex is null, we're opening a new hand
        // Check if this is the player's initial hand opening
        const isInitialHand = !this.openedHands.has(playerName);
        
        if (isInitialHand) {
            // For initial hand opening, validate against round-specific rules
            const roundRule = GameState.ROUND_RULES[this.currentRound];
            if (roundRule && roundRule.validate) {
                const isValidForRound = roundRule.validate(selectedCards);
                if (!isValidForRound) {
                    return {
                        success: false,
                        message: `Initial hand must follow round ${this.currentRound} rules: ${roundRule.description}`
                    };
                }
            }
        }
        
        // First check for complete set with joker case
        const jokers = selectedCards.filter(card => card === 'R').length;
        const nonJokerCards = selectedCards.filter(card => card !== 'R');
        
        if (jokers > 0 && nonJokerCards.length > 0) {
            const firstCard = nonJokerCards[0];
            const value = firstCard.startsWith('10') ? '10' : firstCard.charAt(0);
            const suits = new Set(nonJokerCards.map(card => 
                card.charAt(card.startsWith('10') ? 2 : 1)
            ));
            
            // Check if we have a complete set (all suits of same value)
            if (suits.size === 4 && nonJokerCards.every(card => 
                (card.startsWith('10') && value === '10') || (!card.startsWith('10') && card.charAt(0) === value))) {
                console.log('Complete set found with joker, rewarding joker to player');
                
                // Add only non-joker cards to table (sorted)
                const sortedNonJokerCards = this.sortCards([...nonJokerCards]);
                this.tableCards.push(sortedNonJokerCards);
                
                // Remove selected cards from hand but add joker back
                this.hands[playerName] = remainingHand;
                this.hands[playerName].push('R');
                
                // Check if this is the initial hand before marking as opened
                const isInitialHand = !this.openedHands.has(playerName);
                // Mark hand as opened
                this.openedHands.add(playerName);
                // Only set justOpenedInitialHand if this is the initial hand
                if (isInitialHand) {
                    this.justOpenedInitialHand = playerName;
                }
                
                return {
                    success: true,
                    message: 'New hand opened successfully with joker reward'
                };
            }
        }

        // If not a complete set with joker, proceed with normal validation
        if (GameState.validateSet(selectedCards, selectedCards.length) || 
            GameState.validateRun(selectedCards, selectedCards.length)) {
            // Sort the cards before adding to table
            const sortedCards = this.sortCards([...selectedCards]);
            this.tableCards.push(sortedCards);
            this.hands[playerName] = remainingHand;
            
            // Check if this is the initial hand before marking as opened
            const isInitialHand = !this.openedHands.has(playerName);
            // Mark hand as opened
            this.openedHands.add(playerName);
            // Only set justOpenedInitialHand if this is the initial hand
            if (isInitialHand) {
                this.justOpenedInitialHand = playerName;
            }
            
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
        
        // Filter out jokers first
        const jokers = cards.filter(card => card === 'R').length;
        const nonJokerCards = cards.filter(card => card !== 'R');
        
        // All jokers is valid
        if (nonJokerCards.length === 0) {
            console.log('Set valid: all jokers');
            return true;
        }
        
        // Get the value of the first non-joker card
        const firstCard = nonJokerCards[0];
        const value = firstCard.startsWith('10') ? '10' : firstCard.charAt(0);
        const suits = new Set(nonJokerCards.map(card => 
            card.charAt(card.startsWith('10') ? 2 : 1)
        ));
        
        // Check if non-joker cards form a complete set
        if (suits.size === nonJokerCards.length && nonJokerCards.every(card => 
            (card.startsWith('10') && value === '10') || (!card.startsWith('10') && card.charAt(0) === value))) {
            console.log('Found complete set with extra joker, should trigger joker reward instead');
            return false;
        }
        
        const isValid = suits.size === nonJokerCards.length;
        console.log('Set validation result:', isValid, 'Unique suits:', Array.from(suits), 'Jokers:', jokers);
        return isValid;
    }

    isValidRun(cards) {
        if (cards.length < 3) return false;
        
        // Filter out jokers (R) and count them
        const jokers = cards.filter(card => card === 'R').length;
        const nonJokerCards = cards.filter(card => card !== 'R');
        
        // All jokers is valid
        if (nonJokerCards.length === 0) return true;
        
        // Get the suit of the first non-joker card
        const suit = nonJokerCards[0].charAt(nonJokerCards[0].startsWith('10') ? 2 : 1);
        
        // Check if all non-joker cards have the same suit
        for (const card of nonJokerCards) {
            const cardSuit = card.charAt(card.startsWith('10') ? 2 : 1);
            if (cardSuit !== suit) return false;
        }
        
        // Helper function to convert card values to numbers
        const getValues = (aceHigh) => {
            return nonJokerCards.map(card => {
                if (card.startsWith('10')) return 10;
                const value = card.charAt(0);
                if (value === 'A') return aceHigh ? 14 : 1;
                if (value === 'J') return 11;
                if (value === 'Q') return 12;
                if (value === 'K') return 13;
                return parseInt(value);
            }).sort((a, b) => a - b);
        };

        // Try both Ace positions
        const validateSequence = (values) => {
            let jokersNeeded = 0;
            for (let i = 1; i < values.length; i++) {
                jokersNeeded += values[i] - values[i-1] - 1;
            }
            return jokersNeeded <= jokers;
        };

        return validateSequence(getValues(false)) || validateSequence(getValues(true));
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
            if (card === 'R') return score + 25; // Joker value
            const value = card.charAt(0);
            if (value === 'A') return score + 11;
            if (value === 'J' || value === 'Q' || value === 'K' || value === '1') return score + 10;
            return score + parseInt(value);
        }, 0);
    }

    static validateSet(cards, size) {
        console.log('Validating set:', cards, 'Expected size:', size);

        // First check if we have a complete set (all 4 suits) plus a joker
        const jokers = cards.filter(card => card === 'R').length;
        const nonJokerCards = cards.filter(card => card !== 'R');
        
        if (jokers > 0) {
            // Check if non-joker cards form a complete set
            const firstCard = nonJokerCards[0];
            const value = firstCard.startsWith('10') ? '10' : firstCard.charAt(0);
            const suits = new Set(nonJokerCards.map(card => 
                card.charAt(card.startsWith('10') ? 2 : 1)
            ));
            
            if (suits.size === 4 && nonJokerCards.every(card => 
                (card.startsWith('10') && value === '10') || (!card.startsWith('10') && card.charAt(0) === value))) {
                console.log('Found complete set with extra joker, should trigger joker reward instead');
                return false;
            }
        }

        // Base case: if we've validated all cards needed
        if (size === 0) {
            console.log('Size is 0, validation successful');
            return true;
        }
        if (cards.length < size) {
            console.log('Not enough cards:', cards.length, 'Need:', size);
            return false;
        }

        // Find first joker
        const jokerIndex = cards.findIndex(card => card === 'R');
        console.log('Checking for joker:', jokerIndex !== -1 ? 'Found at index ' + jokerIndex : 'Not found');
        
        // If we found a joker, remove it and validate the rest with reduced size
        if (jokerIndex !== -1) {
            const remainingCards = [...cards];
            remainingCards.splice(jokerIndex, 1);
            console.log('Removing joker and recursively validating remaining cards:', remainingCards, 'New size:', size - 1);
            return this.validateSet(remainingCards, size - 1);
        }

        // No jokers, proceed with normal set validation
        // Get the value of the first card, handling 10 specially
        const firstCard = cards[0];
        const firstValue = firstCard.startsWith('10') ? '10' : firstCard.charAt(0);
        console.log('No jokers found, checking set with first value:', firstValue);
        
        const suits = new Set();

        // Check all cards have same value but different suits
        for (const card of cards) {
            if (card.startsWith('10')) {
                if (firstValue !== '10') {
                    console.log('Value mismatch with 10:', { cardValue: '10', firstValue });
                    return false;
                }
                suits.add(card.charAt(2));
            } else {
                const value = card.charAt(0);
                if (value !== firstValue) {
                    console.log('Value mismatch:', { cardValue: value, firstValue });
                    return false;
                }
                suits.add(card.charAt(1));
            }
        }

        const isValid = suits.size === cards.length;
        console.log('Set validation result:', isValid, 'Unique suits:', Array.from(suits), 'Jokers:', jokers);
        return isValid;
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

        const currentPlayer = this.getCurrentPlayer();
        const isYourTurn = currentPlayer === playerName;
        
        console.log('getGameState debug:', {
            playerName,
            currentPlayer,
            isYourTurn,
            players: this.players,
            currentPlayerIndex: this.currentPlayerIndex
        });

        return {
            currentRound: this.currentRound,
            currentPlayer: currentPlayer,
            hand: this.hands[playerName],
            discardPile: this.discardPile,
            scores: this.scores,
            roundRules: GameState.ROUND_RULES[this.currentRound].description,
            tableCards: this.tableCards, // Now sends array of arrays directly
            handOpened: this.openedHands.has(playerName),
            gamePhase: this.gamePhase,
            isYourTurn: isYourTurn,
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

    // Add this helper method to check if a card can replace a joker in a set
    canReplaceJokerInSet(existingSet, newCard) {
        console.log('Checking if card can replace joker:', { existingSet, newCard });
        
        // If no joker in the set, can't replace
        if (!existingSet.includes('R')) {
            console.log('No joker found in set, cannot replace');
            return false;
        }

        // Get the value we're looking for
        const nonJokerCards = existingSet.filter(card => card !== 'R');
        const targetValue = nonJokerCards[0].charAt(0);
        console.log('Target value from existing set:', targetValue);
        
        // Check if new card matches the value
        const newValue = newCard.charAt(0);
        if (newCard.startsWith('10')) {
            if (targetValue !== '10') {
                console.log('Value mismatch for 10:', { targetValue, newValue });
                return false;
            }
        } else if (newValue !== targetValue) {
            console.log('Value mismatch:', { targetValue, newValue });
            return false;
        }

        // Check if this suit isn't already in the set
        const existingSuits = new Set(nonJokerCards.map(card => 
            card.charAt(card.startsWith('10') ? 2 : 1)
        ));
        const newSuit = newCard.charAt(newCard.startsWith('10') ? 2 : 1);
        
        console.log('Checking suits:', {
            existingSuits: Array.from(existingSuits),
            newSuit,
            suitAlreadyExists: existingSuits.has(newSuit)
        });

        return !existingSuits.has(newSuit);
    }

    // Modify the addToTableCards method to handle joker replacement
    addToTableCards(playerName, selectedCards, targetSetIndex) {
        console.log('Attempting to add cards to table:', {
            playerName,
            selectedCards,
            targetSetIndex
        });

        if (targetSetIndex !== undefined) {
            const targetSet = this.tableCards[targetSetIndex];
            console.log('Target set found:', targetSet);
            
            // First check if adding this card would complete a set of all suits
            if (selectedCards.length === 1 && targetSet.includes('R')) {
                const newCard = selectedCards[0];
                const allCardsInSet = [...targetSet.filter(card => card !== 'R'), newCard];
                
                console.log('Checking if set would be complete:', allCardsInSet);
                
                // Check if we have all suits of the same value
                const value = allCardsInSet[0].charAt(0);
                const suits = new Set(allCardsInSet.map(card => 
                    card.charAt(card.startsWith('10') ? 2 : 1)
                ));
                
                // If we have all 4 suits of the same value
                if (suits.size === 4 && allCardsInSet.every(card => 
                    card.startsWith(value) || (value === '1' && card.startsWith('10')))) {
                    console.log('Set would be complete with all suits, removing joker');
                    
                    // Remove card from player's hand
                    const cardIndex = this.hands[playerName].indexOf(newCard);
                    this.hands[playerName].splice(cardIndex, 1);
                    
                    // Remove joker from set and give it to player
                    const jokerIndex = targetSet.indexOf('R');
                    targetSet.splice(jokerIndex, 1);
                    this.hands[playerName].push('R');
                    
                    // Add the new card to the set
                    targetSet.push(newCard);
                    
                    console.log('Completed set operation:', {
                        updatedSet: targetSet,
                        playerHand: this.hands[playerName]
                    });
                    
                    return true;
                }
                
                // If not complete, proceed with normal joker replacement check
                if (this.canReplaceJokerInSet(targetSet, selectedCards[0])) {
                    console.log('Card can replace joker, performing swap');
                    
                    // Replace the joker with the new card
                    const jokerIndex = targetSet.indexOf('R');
                    const newCard = selectedCards[0];
                    
                    // Remove card from player's hand
                    const cardIndex = this.hands[playerName].indexOf(newCard);
                    this.hands[playerName].splice(cardIndex, 1);
                    
                    // Add joker to player's hand
                    this.hands[playerName].push('R');
                    
                    // Replace joker in the set with the new card
                    targetSet[jokerIndex] = newCard;
                    
                    console.log('Swap completed:', {
                        updatedSet: targetSet,
                        playerHand: this.hands[playerName]
                    });
                    
                    return true;
                } else {
                    console.log('Card cannot replace joker, proceeding with normal add');
                }
            }
            
            // When adding to existing set
            const existingSet = this.tableCards[targetSetIndex];
            const combinedCards = [...existingSet, ...selectedCards];
            
            // First check for complete set with joker case
            const jokers = combinedCards.filter(card => card === 'R').length;
            const nonJokerCards = combinedCards.filter(card => card !== 'R');

            if (jokers > 0 && nonJokerCards.length > 0) {
                const firstCard = nonJokerCards[0];
                const value = firstCard.startsWith('10') ? '10' : firstCard.charAt(0);
                const suits = new Set(nonJokerCards.map(card => 
                    card.charAt(card.startsWith('10') ? 2 : 1)
                ));
                
                // Check if we have a complete set (all suits of same value)
                if (suits.size === 4 && nonJokerCards.every(card => 
                    (card.startsWith('10') && value === '10') || (!card.startsWith('10') && card.charAt(0) === value))) {
                    console.log('Complete set found with joker, rewarding joker to player');
                    
                    // Add only non-joker cards to table
                    this.tableCards[targetSetIndex] = [...nonJokerCards];
                    
                    // Remove selected cards from hand but add joker back
                    this.hands[playerName] = nonJokerCards;
                    this.hands[playerName].push('R');
                    
                    return {
                        success: true,
                        message: 'Card added to set with joker reward'
                    };
                }
            }

            // If not a complete set with joker, proceed with normal validation
            if (GameState.validateSet(combinedCards, combinedCards.length) || 
                GameState.validateRun(combinedCards, combinedCards.length)) {
                // Update the existing set with combined cards
                this.tableCards[targetSetIndex] = combinedCards;
                this.hands[playerName] = nonJokerCards;
                
                return {
                    success: true,
                    message: 'Card added to set successfully'
                };
            }
        }

        // ... rest of the method ...
    }

    addCardsToTable(playerName, selectedCards) {
        console.log('Adding cards to table:', { playerName, selectedCards });

        // First check if these cards form a complete set with an extra joker
        const jokers = selectedCards.filter(card => card === 'R').length;
        const nonJokerCards = selectedCards.filter(card => card !== 'R');
        
        if (jokers > 0) {
            const value = nonJokerCards[0].charAt(0);
            const suits = new Set(nonJokerCards.map(card => 
                card.charAt(card.startsWith('10') ? 2 : 1)
            ));
            
            if (suits.size === 4 && nonJokerCards.every(card => 
                card.startsWith(value) || (value === '1' && card.startsWith('10')))) {
                console.log('Complete set found with joker, giving joker to player');
                
                // Add only the non-joker cards to the table
                this.tableCards.push(nonJokerCards);
                
                // Remove all selected cards from player's hand
                selectedCards.forEach(card => {
                    const index = this.hands[playerName].indexOf(card);
                    if (index !== -1) {
                        this.hands[playerName].splice(index, 1);
                    }
                });
                
                // Give the joker back to the player
                this.hands[playerName].push('R');
                
                console.log('Completed operation:', {
                    addedSet: nonJokerCards,
                    playerHand: this.hands[playerName]
                });
                
                return true;
            }
        }

        // If not a complete set with joker, proceed with normal validation
        // ... rest of existing addCardsToTable logic ...
    }

    openHand(playerName, selectedCards) {
        console.log('Opening hand:', { playerName, selectedCards });

        // First check if these cards form a complete set with an extra joker
        const jokers = selectedCards.filter(card => card === 'R').length;
        const nonJokerCards = selectedCards.filter(card => card !== 'R');
        
        if (jokers > 0) {
            const firstCard = nonJokerCards[0];
            const value = firstCard.startsWith('10') ? '10' : firstCard.charAt(0);
            const suits = new Set(nonJokerCards.map(card => 
                card.charAt(card.startsWith('10') ? 2 : 1)
            ));
            
            // Check if we have a complete set (all suits of same value)
            if (suits.size === 4 && nonJokerCards.every(card => 
                (card.startsWith('10') && value === '10') || (!card.startsWith('10') && card.charAt(0) === value))) {
                console.log('Complete set found with joker, rewarding joker to player');
                
                // Remove all cards from player's hand
                selectedCards.forEach(card => {
                    const index = this.hands[playerName].indexOf(card);
                    if (index !== -1) {
                        this.hands[playerName].splice(index, 1);
                    }
                });
                
                // Add only non-joker cards to table
                this.tableCards.push(nonJokerCards);
                
                // Return joker to player's hand
                this.hands[playerName].push('R');
                
                console.log('Completed joker reward:', {
                    tableCards: this.tableCards,
                    playerHand: this.hands[playerName]
                });
                
                return true;
            }
        }

        // If not a complete set with joker, proceed with normal validation
        if (!this.validateSet(selectedCards)) {
            // ... rest of existing validation logic ...
        }
        
        // ... rest of the method ...
    }
}

module.exports = GameState;