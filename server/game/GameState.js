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
        this.players.forEach(player => {
            if (this.hands[player].length > 0) {
                this.scores[player] += this.calculateHandScore(this.hands[player]);
            }
        });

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
        return {
            currentRound: this.currentRound,
            currentPlayer: this.getCurrentPlayer(),
            hand: this.hands[playerName],
            discardPile: this.discardPile,
            scores: this.scores,
            roundRules: GameState.ROUND_RULES[this.currentRound].description,
            handOpened: this.openedHands.has(playerName),
            gamePhase: this.gamePhase,
            isYourTurn: this.getCurrentPlayer() === playerName
        };
    }
}

module.exports = GameState;