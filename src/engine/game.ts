/**
 * The game: a pure state machine. Nothing here reads a clock or does I/O;
 * the caller passes the time in, and randomness comes from the seeded
 * generator stored in the state.
 *
 *   createGame   deal the first round
 *   applyAction  a player does something
 *   nextDue      when the next automatic step is due
 *   advance      run the automatic steps that are due (steal settlement,
 *                bot moves, turn timeouts, the next round)
 *   viewFor      what one player may see
 */

import { botWantsSteal, chooseBotAction } from './bots';
import {
  HAND_SIZE,
  buildDeck,
  cardPoints,
  handPoints,
  isJoker,
  isValidCardId,
  type CardId,
} from './cards';
import { LAST_ROUND, contractFor, isFinishRound, matchesContract } from './contracts';
import {
  layOffOptions,
  orderSet,
  runSuit,
  setRank,
  swapIndex,
  type MeldSpec,
  type TableMeld,
} from './melds';
import { seedRng, shuffle } from './rng';
import {
  DEFAULT_CONFIG,
  EngineError,
  type Action,
  type ErrorCode,
  type GameConfig,
  type GameEvent,
  type GameState,
  type PlayerView,
  type RoundState,
  type StealOffer,
  type StepResult,
} from './types';

export interface NewGameOptions {
  players: { bot: boolean }[];
  /** Up to four 32-bit words. */
  seed: number | readonly number[];
  now: number;
  firstRound?: number;
  /** Seat that starts the first round. */
  starter?: number;
  config?: Partial<GameConfig>;
}

function fail(code: ErrorCode): never {
  throw new EngineError(code);
}

const clone = <T>(value: T): T => structuredClone(value);

/**
 * How many times per round the discard pile is shuffled into a new stock.
 * When the stock runs out after that, the round ends with no winner. Without
 * a limit a round can go on for ever: once every meld on the table is full,
 * players holding one or two cards have no way left to go out.
 */
export const MAX_RESHUFFLES = 1;

// ---------------------------------------------------------------- set-up

export function createGame(options: NewGameOptions): StepResult {
  const n = options.players.length;
  if (n < 2 || n > 6) throw new Error('A game needs 2 to 6 players');
  const firstRound = Math.min(LAST_ROUND, Math.max(1, Math.trunc(options.firstRound ?? 1)));
  const starter = (((options.starter ?? 0) % n) + n) % n;
  const state: GameState = {
    config: { ...DEFAULT_CONFIG, ...options.config },
    players: options.players.map((player) => ({ bot: player.bot, auto: false, missed: 0 })),
    rng: seedRng(options.seed),
    status: 'playing',
    firstRound,
    round: undefined as unknown as RoundState,
    scores: new Array<number[] | null>(LAST_ROUND).fill(null),
    last: null,
    nextRoundAt: null,
    ready: new Array<boolean>(n).fill(false),
    botFaults: 0,
  };
  const events: GameEvent[] = [];
  startRound(state, firstRound, starter, options.now, events);
  return { state, events };
}

function startRound(s: GameState, no: number, starter: number, now: number, ev: GameEvent[]): void {
  const n = s.players.length;
  const deck = buildDeck(n);
  shuffle(deck, s.rng);
  const hands: CardId[][] = [];
  for (let seat = 0; seat < n; seat++) hands.push(deck.splice(deck.length - HAND_SIZE, HAND_SIZE));
  const upcard = deck.pop()!;
  s.round = {
    no,
    starter,
    turn: starter,
    phase: 'draw',
    stock: deck,
    discard: [upcard],
    hands,
    opened: new Array<boolean>(n).fill(false),
    openedThisTurn: false,
    drawn: null,
    melds: [],
    meldSeq: 0,
    steal: null,
    turnStartedAt: now,
    turnDeadline: null,
    botAt: null,
    turns: 0,
    reshuffles: 0,
  };
  s.status = 'playing';
  s.nextRoundAt = null;
  s.ready = new Array<boolean>(n).fill(false);
  ev.push({ t: 'deal', round: no, starter });
  offerSteal(s, upcard, null, starter);
  beginTurn(s, starter, now, ev);
}

// ---------------------------------------------------------------- helpers

function isAuto(s: GameState, seat: number): boolean {
  const player = s.players[seat];
  return player.bot || player.auto;
}

function armTurnTimers(s: GameState, now: number): void {
  const r = s.round;
  if (isAuto(s, r.turn)) {
    r.botAt = now + s.config.botMs;
    r.turnDeadline = null;
  } else {
    r.botAt = null;
    r.turnDeadline = s.config.turnMs > 0 ? now + s.config.turnMs : null;
  }
}

/** Shuffles the discard pile, except its top card, into a new stock. */
function recycle(s: GameState, ev: GameEvent[]): void {
  const r = s.round;
  if (r.discard.length <= 1 || r.reshuffles >= MAX_RESHUFFLES) return;
  r.reshuffles++;
  const top = r.discard.pop()!;
  const rest = r.discard;
  shuffle(rest, s.rng);
  r.stock = rest;
  r.discard = [top];
  ev.push({ t: 'reshuffle' });
}

function beginTurn(s: GameState, seat: number, now: number, ev: GameEvent[]): void {
  const r = s.round;
  r.turn = seat;
  r.phase = 'draw';
  r.drawn = null;
  r.openedThisTurn = false;
  r.turnStartedAt = now;
  r.turns++;
  if (r.stock.length === 0) recycle(s, ev);
  if (r.stock.length === 0) {
    endRound(s, null, false, now, ev);
    return;
  }
  armTurnTimers(s, now);
}

function offerSteal(s: GameState, card: CardId, from: number | null, toMove: number): void {
  const r = s.round;
  const eligible: number[] = [];
  for (let seat = 0; seat < s.players.length; seat++) {
    if (seat !== from && seat !== toMove) eligible.push(seat);
  }
  // With two players there is nobody to steal from the player to move.
  if (eligible.length === 0 || s.players.length < 3) {
    r.steal = null;
    return;
  }
  const offer: StealOffer = { card, from, eligible, answers: {}, settleAt: null };
  r.steal = offer;
  // Computer players answer at once; a bot standing in for a person never steals.
  for (const seat of eligible) {
    const player = s.players[seat];
    if (player.bot) offer.answers[seat] = botWantsSteal(viewFor(s, seat)) ? 'want' : 'pass';
    else if (player.auto) offer.answers[seat] = 'pass';
  }
}

function allAnswered(offer: StealOffer): boolean {
  return offer.eligible.every((seat) => offer.answers[seat] !== undefined);
}

/** Gives the discard to the first player clockwise from the player to move who asked for it. */
function settleSteal(s: GameState, ev: GameEvent[]): void {
  const r = s.round;
  const offer = r.steal;
  if (!offer) return;
  r.steal = null;
  const n = s.players.length;
  for (let step = 1; step < n; step++) {
    const seat = (r.turn + step) % n;
    if (!offer.eligible.includes(seat) || offer.answers[seat] !== 'want') continue;
    if (r.discard[r.discard.length - 1] !== offer.card) return;
    r.discard.pop();
    r.hands[seat].push(offer.card);
    if (r.stock.length === 0) recycle(s, ev);
    const penalty = r.stock.pop() ?? null;
    if (penalty) r.hands[seat].push(penalty);
    ev.push({ t: 'steal', seat, card: offer.card, penalty, penalised: penalty !== null });
    return;
  }
}

function endRound(
  s: GameState,
  winner: number | null,
  jokerFinish: boolean,
  now: number,
  ev: GameEvent[],
): void {
  const r = s.round;
  const points = r.hands.map((hand) => handPoints(hand));
  const factor = winner !== null && jokerFinish ? 2 : 1;
  const penalties = points.map((value, seat) => (seat === winner ? 0 : value * factor));
  s.scores[r.no - 1] = penalties;
  s.last = { no: r.no, winner, jokerFinish, hands: clone(r.hands), points, penalties };
  r.steal = null;
  r.turnDeadline = null;
  r.botAt = null;
  ev.push({ t: 'roundEnd', round: r.no, winner, jokerFinish });
  if (r.no >= LAST_ROUND) {
    s.status = 'over';
    s.nextRoundAt = null;
    ev.push({ t: 'gameOver' });
    return;
  }
  s.status = 'roundEnd';
  s.nextRoundAt = now + s.config.breakMs;
  s.ready = s.players.map(() => false);
}

function startNextRound(s: GameState, now: number, ev: GameEvent[]): void {
  const n = s.players.length;
  startRound(s, s.round.no + 1, (s.round.starter + 1) % n, now, ev);
}

function everyoneReady(s: GameState): boolean {
  return s.players.every((player, seat) => player.bot || player.auto || s.ready[seat]);
}

/** Checks that the cards are distinct and all in the hand. */
function assertOwned(hand: readonly CardId[], cards: readonly CardId[]): void {
  if (!cards.every(isValidCardId)) fail('bad_action');
  if (new Set(cards).size !== cards.length) fail('duplicate_cards');
  for (const id of cards) if (!hand.includes(id)) fail('card_not_in_hand');
}

function removeCards(hand: CardId[], cards: readonly CardId[]): void {
  for (const id of cards) hand.splice(hand.indexOf(id), 1);
}

function isMeldSpec(value: unknown): value is MeldSpec {
  if (typeof value !== 'object' || value === null) return false;
  const spec = value as { kind?: unknown; cards?: unknown; lo?: unknown };
  if (!Array.isArray(spec.cards) || !spec.cards.every(isValidCardId)) return false;
  if (spec.kind === 'set') return true;
  return spec.kind === 'run' && Number.isInteger(spec.lo);
}

function place(s: GameState, seat: number, spec: MeldSpec): TableMeld {
  const r = s.round;
  const id = `m${++r.meldSeq}`;
  let meld: TableMeld;
  if (spec.kind === 'set') {
    const rank = setRank(spec.cards);
    if (rank === null) return fail('invalid_meld');
    meld = { id, owner: seat, kind: 'set', rank, cards: orderSet(spec.cards) };
  } else {
    const suit = runSuit(spec.cards, spec.lo);
    if (suit === null) return fail('invalid_meld');
    meld = { id, owner: seat, kind: 'run', suit, lo: spec.lo, cards: [...spec.cards] };
  }
  r.melds.push(meld);
  return meld;
}

// ---------------------------------------------------------------- actions

function doDraw(s: GameState, seat: number, now: number, ev: GameEvent[]): void {
  const r = s.round;
  if (r.phase !== 'draw') fail('wrong_phase');
  const card = r.stock.pop();
  if (!card) return fail('stock_empty');
  r.hands[seat].push(card);
  r.drawn = card;
  r.phase = 'play';
  ev.push({ t: 'draw', seat, from: 'stock', card });
  // The player to move has passed on the discard; the others may now claim it.
  if (r.steal) {
    if (allAnswered(r.steal)) settleSteal(s, ev);
    else r.steal.settleAt = now + s.config.stealMs;
  }
}

function doTake(s: GameState, seat: number, ev: GameEvent[]): void {
  const r = s.round;
  if (r.phase !== 'draw') fail('wrong_phase');
  const card = r.discard.pop();
  if (!card) return fail('no_discard');
  r.hands[seat].push(card);
  r.drawn = card;
  r.phase = 'play';
  r.steal = null;
  ev.push({ t: 'draw', seat, from: 'discard', card });
}

function doDiscard(
  s: GameState,
  seat: number,
  card: CardId,
  now: number,
  ev: GameEvent[],
  auto: boolean,
): void {
  const r = s.round;
  if (r.phase !== 'play') fail('wrong_phase');
  if (r.steal) fail('steal_pending');
  assertOwned(r.hands[seat], [card]);
  removeCards(r.hands[seat], [card]);
  r.discard.push(card);
  ev.push({ t: 'discard', seat, card, auto });
  if (r.hands[seat].length === 0) {
    endRound(s, seat, isJoker(card), now, ev);
    return;
  }
  const next = (seat + 1) % s.players.length;
  r.turn = next;
  offerSteal(s, card, seat, next);
  beginTurn(s, next, now, ev);
}

/** Preconditions shared by new melds, lay-offs and joker swaps. */
function requireOpenedEarlier(r: RoundState, seat: number): void {
  if (r.phase !== 'play') fail('wrong_phase');
  if (isFinishRound(r.no)) fail('no_melds_in_final_round');
  if (!r.opened[seat]) fail('not_opened');
  if (r.openedThisTurn) fail('opened_this_turn');
}

function perform(s: GameState, seat: number, action: Action, now: number, ev: GameEvent[]): void {
  if (typeof action !== 'object' || action === null) fail('bad_action');
  if (s.status === 'over') fail('game_over');
  if (!Number.isInteger(seat) || seat < 0 || seat >= s.players.length) fail('bad_action');

  if (action.type === 'ready') {
    if (s.status !== 'roundEnd') fail('not_between_rounds');
    s.ready[seat] = true;
    if (everyoneReady(s)) startNextRound(s, now, ev);
    return;
  }
  if (s.status !== 'playing') fail('between_rounds');
  const r = s.round;

  if (action.type === 'steal') {
    const offer = r.steal;
    if (!offer) return fail('no_steal_offer');
    if (!offer.eligible.includes(seat)) fail('not_eligible');
    offer.answers[seat] = action.want ? 'want' : 'pass';
    if (offer.settleAt !== null && allAnswered(offer)) settleSteal(s, ev);
    return;
  }

  if (seat !== r.turn) fail('not_your_turn');
  const hand = r.hands[seat];

  switch (action.type) {
    case 'draw':
      doDraw(s, seat, now, ev);
      return;

    case 'take':
      doTake(s, seat, ev);
      return;

    case 'discard':
      doDiscard(s, seat, action.card, now, ev, false);
      return;

    case 'open': {
      if (r.phase !== 'play') fail('wrong_phase');
      if (isFinishRound(r.no)) fail('no_melds_in_final_round');
      if (r.opened[seat]) fail('already_opened');
      if (!Array.isArray(action.melds) || !action.melds.every(isMeldSpec)) fail('bad_action');
      const cards = action.melds.flatMap((meld) => meld.cards);
      assertOwned(hand, cards);
      if (!matchesContract(action.melds, contractFor(r.no))) fail('contract_mismatch');
      if (hand.length - cards.length < 1) fail('must_keep_card');
      const ids = action.melds.map((meld) => place(s, seat, meld).id);
      removeCards(hand, cards);
      r.opened[seat] = true;
      r.openedThisTurn = true;
      ev.push({ t: 'open', seat, melds: ids });
      return;
    }

    case 'meld': {
      requireOpenedEarlier(r, seat);
      if (!isMeldSpec(action.meld)) fail('bad_action');
      assertOwned(hand, action.meld.cards);
      if (hand.length - action.meld.cards.length < 1) fail('must_keep_card');
      const meld = place(s, seat, action.meld);
      removeCards(hand, action.meld.cards);
      ev.push({ t: 'meld', seat, meld: meld.id });
      return;
    }

    case 'layoff': {
      requireOpenedEarlier(r, seat);
      if (!Array.isArray(action.cards) || action.cards.length === 0) fail('bad_action');
      assertOwned(hand, action.cards);
      const meld = r.melds.find((m) => m.id === action.meldId);
      if (!meld) return fail('unknown_meld');
      const options = layOffOptions(meld, action.cards);
      if (options.length === 0) fail('cannot_lay_off');
      let option = options[0];
      if (action.lo !== undefined) {
        const match = options.find((o) => o.kind === 'run' && o.lo === action.lo);
        if (!match) return fail('cannot_lay_off');
        option = match;
      } else if (options.length > 1) {
        fail('ambiguous_lay_off');
      }
      if (hand.length - action.cards.length < 1) fail('must_keep_card');
      meld.cards = option.cards;
      if (meld.kind === 'run' && option.kind === 'run') meld.lo = option.lo;
      removeCards(hand, action.cards);
      ev.push({ t: 'layoff', seat, meld: meld.id, cards: [...action.cards] });
      return;
    }

    case 'swap': {
      requireOpenedEarlier(r, seat);
      assertOwned(hand, [action.card]);
      const meld = r.melds.find((m) => m.id === action.meldId);
      if (!meld) return fail('unknown_meld');
      const index = swapIndex(meld, action.card);
      if (index < 0) fail('cannot_swap');
      const joker = meld.cards[index];
      meld.cards[index] = action.card;
      if (meld.kind === 'set') meld.cards = orderSet(meld.cards);
      hand[hand.indexOf(action.card)] = joker;
      ev.push({ t: 'swap', seat, meld: meld.id, card: action.card });
      return;
    }

    case 'finish': {
      if (r.phase !== 'play') fail('wrong_phase');
      if (!isFinishRound(r.no)) fail('final_round_only');
      if (r.steal) fail('steal_pending');
      if (!Array.isArray(action.melds) || !action.melds.every(isMeldSpec)) fail('bad_action');
      const cards = action.melds.flatMap((meld) => meld.cards);
      assertOwned(hand, [...cards, action.discard]);
      if (cards.length !== hand.length - 1 || action.melds.length === 0) fail('finish_incomplete');
      const ids = action.melds.map((meld) => place(s, seat, meld).id);
      removeCards(hand, cards);
      r.opened[seat] = true;
      ev.push({ t: 'open', seat, melds: ids });
      doDiscard(s, seat, action.discard, now, ev, false);
      return;
    }

    default:
      fail('bad_action');
  }
}

/**
 * Applies a player's action. Throws an EngineError when the action is not
 * allowed; the given state is never changed.
 */
export function applyAction(
  prev: GameState,
  seat: number,
  action: Action,
  now: number,
): StepResult {
  const state = clone(prev);
  const events: GameEvent[] = [];
  perform(state, seat, action, now, events);
  if (state.players[seat]) state.players[seat].missed = 0;
  return { state, events };
}

// ---------------------------------------------------------------- automatic steps

/** When the next automatic step is due, or null if the game is waiting for a player. */
export function nextDue(s: GameState): number | null {
  if (s.status === 'over') return null;
  if (s.status === 'roundEnd') return s.nextRoundAt;
  const r = s.round;
  let due = Infinity;
  if (r.steal && r.steal.settleAt !== null) due = Math.min(due, r.steal.settleAt);
  if (r.botAt !== null) due = Math.min(due, r.botAt);
  if (r.turnDeadline !== null) due = Math.min(due, r.turnDeadline);
  return due === Infinity ? null : due;
}

/** Restarts the timers from now, after a stretch in which nobody was watching. */
function restartTimers(s: GameState, now: number): void {
  if (s.status === 'roundEnd') {
    s.nextRoundAt = now + Math.min(s.config.breakMs, 5_000);
    return;
  }
  const r = s.round;
  if (r.steal && r.steal.settleAt !== null) r.steal.settleAt = now + s.config.stealMs;
  if (r.botAt !== null) r.botAt = now + s.config.botMs;
  if (r.turnDeadline !== null) r.turnDeadline = now + s.config.turnMs;
}

function timeoutDiscard(hand: readonly CardId[], drawn: CardId | null): CardId {
  if (drawn && hand.includes(drawn)) return drawn;
  let best = hand[0];
  for (const id of hand) {
    if (isJoker(id)) continue;
    if (isJoker(best) || cardPoints(id) > cardPoints(best)) best = id;
  }
  return best;
}

/** Plays the turn for a player whose time ran out: draw if needed, then discard. */
function playTimeout(s: GameState, now: number, ev: GameEvent[]): void {
  const r = s.round;
  const seat = r.turn;
  s.players[seat].missed++;
  ev.push({ t: 'timeout', seat });
  if (r.phase === 'draw') doDraw(s, seat, now, ev);
  if (r.steal) settleSteal(s, ev);
  doDiscard(s, seat, timeoutDiscard(r.hands[seat], r.drawn), now, ev, true);
}

function playBot(s: GameState, now: number, ev: GameEvent[]): void {
  const r = s.round;
  const seat = r.turn;
  let action: Action;
  try {
    action = chooseBotAction(viewFor(s, seat));
  } catch {
    action = { type: 'bad' } as unknown as Action;
  }
  // A bot cannot discard until a pending steal has been settled.
  if ((action.type === 'discard' || action.type === 'finish') && r.steal?.settleAt != null) {
    r.botAt = r.steal.settleAt;
    return;
  }
  const snapshot = clone(s);
  const marker = ev.length;
  try {
    perform(s, seat, action, now, ev);
  } catch {
    // Should not happen. Restore, count it, and play something always legal.
    Object.assign(s, snapshot);
    ev.length = marker;
    s.botFaults++;
    const round = s.round;
    if (round.phase === 'draw') doDraw(s, seat, now, ev);
    else {
      if (round.steal) settleSteal(s, ev);
      doDiscard(s, seat, timeoutDiscard(round.hands[seat], round.drawn), now, ev, true);
    }
  }
  if (s.status === 'playing' && s.round.turn === seat && isAuto(s, seat)) {
    s.round.botAt = now + s.config.botMs;
  }
}

function stepOnce(s: GameState, now: number, ev: GameEvent[]): void {
  if (s.status === 'roundEnd') {
    startNextRound(s, now, ev);
    return;
  }
  const r = s.round;
  if (r.steal && r.steal.settleAt !== null && r.steal.settleAt <= now) {
    settleSteal(s, ev);
    return;
  }
  if (r.botAt !== null && r.botAt <= now) {
    playBot(s, now, ev);
    return;
  }
  if (r.turnDeadline !== null && r.turnDeadline <= now) playTimeout(s, now, ev);
}

const MAX_STEPS_PER_ADVANCE = 64;

/**
 * Runs the automatic steps that are due at `now`, at most `maxSteps` of
 * them. Returns the same state object when there is nothing to do.
 */
export function advance(
  prev: GameState,
  now: number,
  maxSteps: number = MAX_STEPS_PER_ADVANCE,
): StepResult {
  const due = nextDue(prev);
  if (due === null || due > now) return { state: prev, events: [] };
  const state = clone(prev);
  const events: GameEvent[] = [];
  if (now - due > state.config.stallMs) {
    restartTimers(state, now);
    return { state, events };
  }
  for (let i = 0; i < maxSteps; i++) {
    const next = nextDue(state);
    if (next === null || next > now) break;
    stepOnce(state, now, events);
  }
  return { state, events };
}

/**
 * Hands a human seat to the computer, or back. Returns the same state object
 * when nothing changes.
 */
export function setAuto(prev: GameState, seat: number, on: boolean, now: number): StepResult {
  const player = prev.players[seat];
  if (!player || player.bot || player.auto === on) return { state: prev, events: [] };
  const state = clone(prev);
  const events: GameEvent[] = [];
  state.players[seat].auto = on;
  state.players[seat].missed = 0;
  if (state.status === 'playing') {
    const r = state.round;
    if (r.turn === seat) armTurnTimers(state, now);
    const offer = r.steal;
    if (on && offer && offer.eligible.includes(seat) && offer.answers[seat] === undefined) {
      offer.answers[seat] = 'pass';
      if (offer.settleAt !== null && allAnswered(offer)) settleSteal(state, events);
    }
  } else if (state.status === 'roundEnd' && on && everyoneReady(state)) {
    startNextRound(state, now, events);
  }
  return { state, events };
}

// ---------------------------------------------------------------- views

/** What one player may see. Treat the result as read-only. */
export function viewFor(s: GameState, seat: number): PlayerView {
  const r = s.round;
  const totals = s.players.map(() => 0);
  for (const row of s.scores) {
    if (row) row.forEach((value, i) => (totals[i] += value));
  }
  const offer = r.steal;
  return {
    seat,
    status: s.status,
    roundNo: r.no,
    firstRound: s.firstRound,
    starter: r.starter,
    turn: r.turn,
    phase: r.phase,
    hand: [...(r.hands[seat] ?? [])],
    drawn: r.turn === seat ? r.drawn : null,
    openedThisTurn: r.openedThisTurn,
    players: s.players.map((player, i) => ({
      handCount: r.hands[i].length,
      opened: r.opened[i],
      bot: player.bot,
      auto: player.auto,
      missed: player.missed,
    })),
    stockCount: r.stock.length,
    discardTop: r.discard[r.discard.length - 1] ?? null,
    discardCount: r.discard.length,
    melds: r.melds,
    steal: offer
      ? {
          card: offer.card,
          from: offer.from,
          eligible: offer.eligible,
          mine: offer.answers[seat] ?? null,
          settleAt: offer.settleAt,
        }
      : null,
    turns: r.turns,
    reshuffles: r.reshuffles,
    turnStartedAt: r.turnStartedAt,
    turnDeadline: r.turnDeadline,
    turnMs: s.config.turnMs,
    scores: s.scores,
    totals,
    // Leftover hands are shown between rounds only; afterwards those cards are back in play.
    last: s.status === 'playing' ? null : s.last,
    nextRoundAt: s.nextRoundAt,
    ready: s.ready,
  };
}

/** Hides the parts of an event that a player may not see. */
export function redactEvent(event: GameEvent, seat: number): GameEvent {
  if (event.t === 'draw' && event.from === 'stock' && event.seat !== seat) {
    return { ...event, card: null };
  }
  if (event.t === 'steal' && event.seat !== seat) return { ...event, penalty: null };
  return event;
}
