class GameState {
    constructor(sessionId, players) {
        this.sessionId = sessionId;
        this.players = players;
        this.currentRound = 1;
        this.scores = {};
        this.players.forEach(player => this.scores[player] = 0);
        this.currentPlayerIndex = 0;
        this.deck = [];
        this.discardPile = [];
        this.hands = {};
        this.openedHands = new Set();
        this.gamePhase = "draw"; // draw, play, discard
        this.initializeGame();
    }

    static ROUND_RULES = {
        1: { description: "2 sets of 3", validate: (cards) => this.validateTwoSetsOfThree(cards) },
        2: { description: "1 set of 3 + 1 run of 4", validate: (cards) => this.validateSetAndRun(cards) },
        3: { description: "2 runs of 4", validate: (cards) => this.validateTwoRunsOfFour(cards) },
        4: { description: "3 sets of 3", validate: (cards) => this.validateThreeSetsOfThree(cards) },
        5: { description: "2 sets of 3 + 1 run of 3", validate: (cards) => this.validateTwoSetsAndRun(cards) },
        6: { description: "1 set of 3 + 1 run of 6", validate: (cards) => this.validateSetAndLongRun(cards) },
        7: { description: "2 sets of 4", validate: (cards) => this.validateTwoSetsOfFour(cards) },
        8: { description: "3 runs of 3", validate: (cards) => this.validateThreeRunsOfThree(cards) },
        9: { description: "4 sets of 3", validate: (cards) => this.validateFourSetsOfThree(cards) },
        10: { description: "2 sets of 3 + 1 run of 5", validate: (cards) => this.validateTwoSetsAndLongRun(cards) },
        11: { description: "3 sets of 4", validate: (cards) => this.validateThreeSetsOfFour(cards) },
        12: { description: "2 runs of 5", validate: (cards) => this.validateTwoRunsOfFive(cards) },
        13: { description: "1 run of 8 + 1 set of 4", validate: (cards) => this.validateLongRunAndSet(cards) }
    };

    initializeGame() {
        this.deck = this.createDeck();
        this.shuffleDeck();
        this.dealCards();
        this.discardPile = [this.deck.pop()];
    }

    createDeck() {
        const suits = ['♥', '♦', '♣', '♠'];
        const values = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
        const deck = [];
        
        for (let suit of suits) {
            for (let value of values) {
                deck.push(`${value}${suit}`);
            }
        }
        return deck.concat(deck); // Two decks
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
            this.hands[player] = this.deck.splice(0, 10);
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
        
        // Reshuffle discard pile if deck is empty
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
        
        // Check if player has won the round
        if (this.hands[playerName].length === 0) {
            this.completeRound();
            return true;
        }

        this.nextTurn();
        return true;
    }

    validateOpenHand(playerName, selectedCards) {
        if (this.openedHands.has(playerName)) {
            return false;
        }

        const rule = GameState.ROUND_RULES[this.currentRound];
        if (rule.validate(selectedCards)) {
            this.openedHands.add(playerName);
            return true;
        }
        return false;
    }

    completeRound() {
        // Calculate scores
        this.players.forEach(player => {
            if (this.hands[player].length > 0) {
                this.scores[player] += this.calculateHandScore(this.hands[player]);
            }
        });

        // Prepare next round
        this.currentRound++;
        if (this.currentRound <= 13) {
            this.openedHands.clear();
            this.initializeGame();
        }
    }

    calculateHandScore(hand) {
        return hand.reduce((score, card) => {
            const value = card.charAt(0);
            if (value === 'A') return score + 1;
            if (value === 'J' || value === 'Q' || value === 'K') return score + 10;
            return score + parseInt(value);
        }, 0);
    }

    // Validation helper methods
    static validateSet(cards, size) {
        if (cards.length !== size) return false;
        const values = cards.map(card => card.charAt(0));
        return values.every(v => v === values[0]);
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

    // Round validation methods
    static validateTwoSetsOfThree(cards) {
        // Implementation for round 1
        if (cards.length !== 6) return false;
        const set1 = cards.slice(0, 3);
        const set2 = cards.slice(3);
        return this.validateSet(set1, 3) && this.validateSet(set2, 3);
    }

    // ... implement other validation methods for each round ...

    getGameState(playerName) {
        return {
            currentRound: this.currentRound,
            currentPlayer: this.getCurrentPlayer(),
            hand: this.hands[playerName],
            discardPile: this.discardPile,
            scores: this.scores,
            roundRules: GameState.ROUND_RULES[this.currentRound].description,
            handOpened: this.openedHands.has(playerName),
            gamePhase: this.gamePhase
        };
    }
}

module.exports = GameState; 