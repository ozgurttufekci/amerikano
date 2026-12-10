/** The card table: everything a seated player sees and does during a game. */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  contractFor,
  isFinishRound,
  jokerStandsFor,
  type Action,
  type CardId,
  type PlayerView,
  type TableMeld,
} from '../../engine';
import { REACTIONS, type Snapshot } from '../../protocol';
import { Avatar, SEAT_COLORS } from '../components/Avatar';
import { CardBack, CardFace } from '../components/Card';
import { MenuIcon, ScoreIcon, SmileIcon, SortIcon } from '../components/icons';
import { translate, useT } from '../i18n';
import { usePrefs } from '../prefs';
import { getPref, setPref } from '../sessions';
import { play } from '../sound';
import { answerSteal, playAction, react, send, serverNow, toast, useTable } from '../store';
import '../styles/table.css';
import { cardName, cardText, contractText, countCards, requirementText } from './cardText';
import { Hand } from './Hand';
import { arrange } from './handOrder';
import { useCardMotion } from './motion';
import { finishDiscards, movesFor, openingHint, type Target } from './moves';
import { Seat, SeatReactions } from './Seat';
import { ChoiceDialog, GameOver, MenuSheet, RoundSummary, ScoreSheet, type Choice } from './Sheets';
import { secondsLeft, useNow, useSettled, useTabTitle, useWakeLock } from './useNow';

interface SavedOrder {
  code: string;
  cards: CardId[];
}

function loadOrder(code: string): CardId[] {
  const saved = getPref<SavedOrder | null>('order', null);
  return saved && saved.code === code && Array.isArray(saved.cards) ? saved.cards : [];
}

// -------------------------------------------------------------------- parts

/** The player's own clock: a bar that empties, and the seconds once they run low. */
function MyClock({ deadline, turnMs }: { deadline: number; turnMs: number }) {
  const now = useNow(true);
  const seconds = secondsLeft(deadline, now);
  const left = Math.max(0, Math.min(1, (deadline - now) / turnMs));
  const last = useRef(seconds);

  useEffect(() => {
    if (seconds !== last.current && seconds <= 5 && seconds > 0) play('tick');
    last.current = seconds;
  }, [seconds]);

  return (
    <>
      <span className={`turn-bar ${seconds <= 10 ? 'urgent' : ''}`} aria-hidden="true">
        <span style={{ width: `${left * 100}%` }} />
      </span>
      {seconds <= 30 ? (
        <span className={`clock ${seconds <= 10 ? 'urgent' : ''}`} role="timer" data-testid="clock">
          {seconds}
        </span>
      ) : null}
    </>
  );
}

function Reactions() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent): void => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  return (
    <div className="react" ref={box}>
      <button
        type="button"
        className="icon-btn"
        aria-label={t('action.react')}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        data-testid="react"
      >
        <SmileIcon />
      </button>
      {open ? (
        <div className="react-pop">
          {REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                setOpen(false);
                void react(emoji);
              }}
            >
              {emoji}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** The bar that shows how long a discarded card can still be claimed. */
function StealDrain({ settleAt }: { settleAt: number }) {
  // Measured once, when the countdown starts; the animation does the rest.
  const remaining = useMemo(() => Math.max(0, settleAt - serverNow()), [settleAt]);
  return <span className="drain" style={{ animationDuration: `${remaining}ms` }} />;
}

/** Counts down to the moment a pending steal is settled. */
function StealWait({ settleAt }: { settleAt: number }) {
  const now = useNow(true, 200);
  return <span className="btn-count">{secondsLeft(settleAt, now)}</span>;
}

interface MeldViewProps {
  meld: TableMeld;
  target: Target | undefined;
  label: string;
  busy: boolean;
  onTap: (meldId: string) => void;
}

function MeldView({ meld, target, label, busy, onTap }: MeldViewProps) {
  return (
    <button
      type="button"
      className={`meld ${target ? 'target' : ''}`}
      data-meld={meld.id}
      disabled={!target || busy}
      onClick={() => onTap(meld.id)}
      aria-label={label}
    >
      <span
        className="meld-owner"
        style={{ background: SEAT_COLORS[meld.owner % SEAT_COLORS.length] }}
      />
      {meld.cards.map((id, index) => (
        <span
          key={id}
          className={`mslot ${target && target.swap === index ? 'swap' : ''}`}
          data-card={id}
        >
          <CardFace id={id} standsFor={jokerStandsFor(meld, index)} />
        </span>
      ))}
    </button>
  );
}

// -------------------------------------------------------------------- table

function Table({ snapshot, game }: { snapshot: Snapshot; game: PlayerView }) {
  const t = useT();
  const lang = usePrefs((state) => state.lang);
  const sort = usePrefs((state) => state.sort);
  const setSort = usePrefs((state) => state.setSort);
  const busy = useTable((state) => state.busy);
  const conn = useTable((state) => state.conn);
  const under = useTable((state) => state.under);
  const latest = useTable((state) => state.log[state.log.length - 1]);

  const [picked, setPicked] = useState<CardId[]>([]);
  const [custom, setCustom] = useState<CardId[]>(() => loadOrder(snapshot.code));
  const [choice, setChoice] = useState<Choice | null>(null);
  const [sheet, setSheet] = useState<'scores' | 'menu' | null>(null);
  const [resultHidden, setResultHidden] = useState(false);
  const [handGeometry, setHandGeometry] = useState('');
  // The player's answer to a steal offer, shown at once while it travels to the server.
  const [answered, setAnswered] = useState<{ card: CardId; want: boolean } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const skipMotion = useRef(false);

  const you = snapshot.you;
  const me = game.players[you];
  const live = game.status === 'playing';
  const seatCount = snapshot.seats.length;
  const others = Array.from({ length: seatCount - 1 }, (_, k) => (you + 1 + k) % seatCount);
  const nameOf = (seat: number): string => snapshot.seats[seat]?.name ?? '';

  // The same array for as long as the hand holds the same cards, so that
  // other players' moves do not recompute anything that depends on it.
  const handText = game.hand.join(' ');
  const myCards = useMemo(() => (handText ? handText.split(' ') : []), [handText]);
  const hand = useMemo(() => arrange(myCards, sort, custom), [myCards, sort, custom]);
  const selected = useMemo(() => picked.filter((id) => myCards.includes(id)), [picked, myCards]);
  const moves = useMemo(() => movesFor(game, selected), [game, selected]);
  const hint = useMemo(
    () => (live ? openingHint(myCards, game.roundNo, me.opened) : null),
    [live, myCards, game.roundNo, me.opened],
  );
  // In the last round: the cards whose discard would finish the hand.
  const mayFinish = moves.mayFinish;
  const lastCards = useMemo(() => (mayFinish ? finishDiscards(myCards) : []), [mayFinish, myCards]);

  useEffect(() => {
    setPicked([]);
    setChoice(null);
    setResultHidden(false);
  }, [game.roundNo, game.status]);

  const offered = game.steal?.card ?? null;
  useEffect(() => {
    setAnswered(null);
  }, [offered]);

  useCardMotion(
    root,
    snapshot.version,
    hand.join(' '),
    handGeometry,
    snapshot.events,
    you,
    skipMotion,
  );

  const act = useCallback(async (action: Action): Promise<void> => {
    if (await playAction(action)) {
      setPicked([]);
      setChoice(null);
    }
  }, []);

  const toggle = useCallback((id: CardId): void => {
    setPicked((old) => (old.includes(id) ? old.filter((card) => card !== id) : [...old, id]));
  }, []);

  const reorder = useCallback(
    (cards: CardId[]): void => {
      skipMotion.current = true;
      setCustom(cards);
      setPref('order', { code: snapshot.code, cards } satisfies SavedOrder);
      setSort('custom');
    },
    [snapshot.code, setSort],
  );

  const cycleSort = (): void => {
    if (sort === 'custom') setCustom(hand);
    setSort(sort === 'suit' ? 'rank' : 'suit');
  };

  const contract = contractText(game.roundNo, t);

  const open = (): void => {
    if (moves.openings.length === 1) void act({ type: 'open', melds: moves.openings[0] });
    else if (moves.openings.length > 1) setChoice({ kind: 'open', options: moves.openings });
    else if (selected.length === 0 && hint?.complete) {
      setPicked(hint.melds.flatMap((meld) => (meld ? meld.cards : [])));
    } else if (selected.length > 0 && selected.length === myCards.length) toast(t('hint.keepOne'));
    else toast(t('hint.open.no', { contract }));
  };

  const meld = (): void => {
    if (moves.melds.length === 1) void act({ type: 'meld', meld: moves.melds[0] });
    else if (moves.melds.length > 1) setChoice({ kind: 'meld', options: moves.melds });
    else if (selected.length >= 3 && selected.length === myCards.length) toast(t('hint.keepOne'));
    else toast(t('hint.meld.no'));
  };

  const discard = (): void => {
    if (selected.length !== 1) toast(t('hint.discardOne'));
    else if (moves.stealPending) toast(t('error.steal_pending'));
    else void act({ type: 'discard', card: selected[0] });
  };

  const finish = (): void => {
    if (selected.length === 0 && lastCards.length > 0) setPicked([lastCards[0]]);
    else if (selected.length !== 1) toast(t('hint.finish'));
    else if (moves.stealPending) toast(t('error.steal_pending'));
    else if (!moves.finish) toast(t('hint.finish.no'));
    else void act({ type: 'finish', melds: moves.finish, discard: selected[0] });
  };

  const tapMeld = (meldId: string): void => {
    const target = moves.targets.get(meldId);
    if (!target) return;
    if (target.layoffs.length > 0 && target.swap >= 0) {
      setChoice({ kind: 'target', meldId, card: selected[0] });
    } else if (target.layoffs.length > 1) {
      setChoice({ kind: 'layoff', meldId, cards: selected, options: target.layoffs });
    } else if (target.layoffs.length === 1) {
      void act({ type: 'layoff', meldId, cards: selected });
    } else {
      void act({ type: 'swap', meldId, card: selected[0] });
    }
  };

  const tapDiscardPile = (): void => {
    if (moves.canTake) void act({ type: 'take' });
    else if (moves.discard) void act({ type: 'discard', card: moves.discard });
  };

  // ------------------------------------------------------------ what to say

  const targetCount = moves.targets.size;
  const swapOnly =
    targetCount > 0 && [...moves.targets.values()].every((target) => target.layoffs.length === 0);
  // A discarded card that this player may claim, until they pass on it.
  const steal = game.steal;
  const local = steal && answered && answered.card === steal.card ? answered : null;
  const myAnswer = local ? (local.want ? 'want' : 'pass') : (steal?.mine ?? null);
  const offer =
    live && steal && !me.auto && steal.eligible.includes(you) && myAnswer !== 'pass' ? steal : null;
  const answer = (want: boolean): void => {
    if (!steal) return;
    setAnswered({ card: steal.card, want });
    void answerSteal(want).then((ok) => {
      if (!ok) setAnswered(null);
    });
  };

  let status = '';
  if (live) {
    if (me.auto) status = t('auto.banner');
    else if (offer) {
      const card = cardText(offer.card);
      if (myAnswer === 'want') status = t('steal.waiting', { card, name: nameOf(game.turn) });
      else if (offer.from === null) status = t('steal.prompt.upcard', { card });
      else status = t('steal.prompt', { name: nameOf(offer.from), card });
    } else if (!moves.myTurn) status = t('status.other', { name: nameOf(game.turn) });
    else if (game.phase === 'draw') {
      status = game.discardTop
        ? t('status.yourDraw', { card: cardText(game.discardTop) })
        : t('status.yourDraw.stockOnly');
    } else if (targetCount > 0) {
      status = t(swapOnly ? 'status.selected.swap' : 'status.selected.layoff');
    } else if (moves.mayFinish) {
      status = t(lastCards.length > 0 ? 'status.finish.ready' : 'status.finish');
    } else if (game.openedThisTurn) status = t('status.openedNow');
    else if (moves.mayOpen) {
      status = hint?.complete ? t('status.unopened.ready') : t('status.unopened', { contract });
    } else status = t('status.opened');
  }

  const openReady = moves.openings.length > 0 || (selected.length === 0 && !!hint?.complete);
  const meldReady = moves.melds.length > 0;
  const finishReady = moves.finish !== null || (selected.length === 0 && lastCards.length > 0);
  const discardReady = moves.discard !== null;
  const stealSettleAt = moves.stealPending ? (game.steal?.settleAt ?? null) : null;

  let actions: ReactNode = null;
  if (!live) {
    actions = resultHidden ? (
      <button
        type="button"
        className="btn primary"
        onClick={() => setResultHidden(false)}
        data-testid="show-result"
      >
        {t('summary.show')}
      </button>
    ) : null;
  } else if (me.auto) {
    actions = (
      <button
        type="button"
        className="btn primary"
        disabled={busy}
        onClick={() => void send({ op: 'auto', seat: you, on: false })}
        data-testid="take-over"
      >
        {t('auto.takeOver')}
      </button>
    );
  } else if (offer) {
    actions =
      myAnswer === 'want' ? (
        <button
          type="button"
          className="btn"
          onClick={() => answer(false)}
          data-testid="steal-cancel"
        >
          {t('steal.cancel')}
        </button>
      ) : (
        <>
          <span className="offer-card">
            <CardFace id={offer.card} />
          </span>
          <button
            type="button"
            className="btn primary"
            onClick={() => answer(true)}
            data-testid="steal-yes"
          >
            {t('steal.yes')}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => answer(false)}
            data-testid="steal-no"
          >
            {t('steal.no')}
          </button>
        </>
      );
  } else if (moves.myTurn && game.phase === 'draw') {
    actions = (
      <>
        <button
          type="button"
          className="btn primary"
          disabled={busy}
          onClick={() => void act({ type: 'draw' })}
          data-testid="act-draw"
        >
          {t('action.draw')}
        </button>
        {game.discardTop ? (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void act({ type: 'take' })}
            data-testid="act-take"
          >
            {t('action.take', { card: cardText(game.discardTop) })}
          </button>
        ) : null}
      </>
    );
  } else if (moves.playing) {
    const other = openReady || meldReady || finishReady;
    actions = (
      <>
        {moves.mayOpen ? (
          <button
            type="button"
            className={`btn ${openReady ? 'primary' : ''}`}
            aria-disabled={!openReady}
            disabled={busy}
            onClick={open}
            data-testid="act-open"
          >
            {t('action.open')}
          </button>
        ) : null}
        {moves.mayMeld ? (
          <button
            type="button"
            className={`btn ${meldReady ? 'primary' : ''}`}
            aria-disabled={!meldReady}
            disabled={busy}
            onClick={meld}
            data-testid="act-meld"
          >
            {t('action.meld')}
          </button>
        ) : null}
        {moves.mayFinish ? (
          <button
            type="button"
            className={`btn ${finishReady ? 'primary' : ''}`}
            aria-disabled={!finishReady}
            disabled={busy}
            onClick={finish}
            data-testid="act-finish"
          >
            {t('action.finish')}
          </button>
        ) : null}
        <button
          type="button"
          className={`btn ${discardReady && !other ? 'primary' : ''}`}
          aria-disabled={!discardReady}
          disabled={busy}
          onClick={discard}
          data-testid="act-discard"
        >
          {t('action.discard')}
          {stealSettleAt !== null ? <StealWait settleAt={stealSettleAt} /> : null}
        </button>
      </>
    );
  }

  const reconnecting = useSettled(conn === 'reconnecting', 1500);
  useWakeLock(live);
  // For a player who is looking at another tab while the others play.
  useTabTitle(live && moves.myTurn && !me.auto ? `● ${t('table.yourTurn')} · Amerikano` : '');
  const requirements = contractFor(game.roundNo);

  return (
    <div
      ref={root}
      className={`table ${moves.myTurn && live ? 'my-turn' : ''} ${offer ? 'offer' : ''}`}
      data-testid="table"
      data-round={game.roundNo}
      data-status={game.status}
      data-turn={game.turn}
      data-phase={game.phase}
      data-you={you}
      data-version={snapshot.version}
    >
      <header className="bar">
        <div className="bar-round">
          <span className="eyebrow">{t('round.of', { n: game.roundNo })}</span>
          <span className="contract" data-testid="contract">
            {isFinishRound(game.roundNo) ? (
              <span className={`req ${lastCards.length > 0 ? 'done' : ''}`}>
                {t('contract.finish')}
              </span>
            ) : (
              requirements.map((req, index) => (
                <span
                  key={index}
                  className={`req ${me.opened || hint?.melds[index] ? 'done' : ''}`}
                >
                  {requirementText(req, t)}
                </span>
              ))
            )}
          </span>
        </div>
        <div className="bar-tools">
          <button
            type="button"
            className="icon-btn"
            aria-label={t('table.scores')}
            onClick={() => setSheet('scores')}
            data-testid="open-scores"
          >
            <ScoreIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={t('table.menu')}
            onClick={() => setSheet('menu')}
            data-testid="open-menu"
          >
            <MenuIcon />
          </button>
        </div>
      </header>

      {reconnecting ? (
        <p className="banner" role="status">
          {t('conn.reconnecting')}
        </p>
      ) : null}

      <section className="seats" data-count={others.length}>
        {others.map((seat) => (
          <Seat
            key={seat}
            seat={seat}
            view={snapshot.seats[seat]}
            player={game.players[seat]}
            total={game.totals[seat]}
            turn={game.turn === seat}
            deadline={game.turnDeadline}
            turnMs={game.turnMs}
            live={live}
          />
        ))}
      </section>

      <section className="centre">
        <p className="ticker" aria-live="polite" data-testid="ticker">
          {latest ? translate(lang, latest.key, latest.params) : '\u00a0'}
        </p>

        <div className="piles">
          <div className="pile">
            <button
              type="button"
              className={`pile-btn ${moves.canDraw ? 'live' : ''}`}
              disabled={!moves.canDraw || busy}
              onClick={() => void act({ type: 'draw' })}
              aria-label={`${t('table.stock')}: ${countCards(game.stockCount, t)}`}
              data-testid="stock"
            >
              <span data-anchor="stock">
                <CardBack stacked />
              </span>
              <span className="pile-count">{game.stockCount}</span>
            </button>
            <span className="pile-label">{t('table.stock')}</span>
            {game.reshuffles > 0 ? (
              <button
                type="button"
                className="last-stock"
                onClick={() => toast(t('table.lastStock'))}
                aria-label={t('table.lastStock')}
                data-testid="last-stock"
              >
                !
              </button>
            ) : null}
          </div>
          <div className="pile">
            <button
              type="button"
              className={`pile-btn ${moves.canTake || discardReady ? 'live' : ''}`}
              disabled={!(moves.canTake || discardReady) || busy}
              onClick={tapDiscardPile}
              aria-label={`${t('table.discard')}: ${
                game.discardTop ? cardName(game.discardTop, t) : t('table.discard.empty')
              }`}
              data-testid="discard"
            >
              {under && under !== game.discardTop ? (
                <span className="under">
                  <CardFace id={under} />
                </span>
              ) : null}
              {game.discardTop ? (
                <span className="top" key={game.discardTop} data-card={game.discardTop}>
                  <CardFace id={game.discardTop} />
                </span>
              ) : (
                <span className="card empty" />
              )}
            </button>
            <span className="pile-label">{t('table.discard')}</span>
          </div>
        </div>

        <div className="melds" data-testid="melds" aria-label={t('table.melds')}>
          {game.melds.length === 0 ? (
            <p className="melds-empty">{t('table.noMelds')}</p>
          ) : (
            game.melds.map((item) => (
              <MeldView
                key={item.id}
                meld={item}
                target={moves.targets.get(item.id)}
                label={`${
                  item.owner === you
                    ? t('table.yourMeld')
                    : t('table.meldOf', { name: nameOf(item.owner) })
                }: ${item.cards.map(cardText).join(' ')}`}
                busy={busy}
                onTap={tapMeld}
              />
            ))
          )}
        </div>
      </section>

      <footer className="dock">
        <div className="status-row">
          <p className="status" data-testid="status" aria-live="polite">
            {status}
          </p>
          {offer && offer.settleAt !== null ? (
            <StealDrain key={offer.settleAt} settleAt={offer.settleAt} />
          ) : null}
          {live && moves.myTurn && !me.auto ? (
            game.turnDeadline !== null ? (
              <MyClock deadline={game.turnDeadline} turnMs={game.turnMs} />
            ) : (
              <span className="turn-bar" aria-hidden="true">
                <span style={{ width: '100%' }} />
              </span>
            )
          ) : null}
        </div>
        <div className="actions">
          {actions}
          {selected.length > 0 && live ? (
            <button
              type="button"
              className="btn quiet compact"
              onClick={() => setPicked([])}
              data-testid="act-clear"
            >
              {t('action.clear')}
            </button>
          ) : null}
        </div>
        <Hand
          cards={hand}
          selected={selected}
          drawn={live && moves.myTurn ? game.drawn : null}
          onToggle={toggle}
          onReorder={reorder}
          onLayout={setHandGeometry}
        />
        <div className="me">
          <div className="me-tag">
            <span className="seat-face">
              <Avatar name={nameOf(you)} seat={you} />
              <SeatReactions seat={you} />
            </span>
            <span className="me-name">{nameOf(you)}</span>
            {me.opened ? <span className="badge teal">{t('seat.opened')}</span> : null}
            <span className="seat-total" title={t('scores.total')}>
              {game.totals[you]}
            </span>
          </div>
          <div className="me-tools">
            <button
              type="button"
              className="btn quiet compact"
              onClick={cycleSort}
              data-testid="sort"
              data-sort={sort}
            >
              <SortIcon />
              {t(`action.sort.${sort}`)}
            </button>
            <Reactions />
          </div>
        </div>
      </footer>

      {choice ? (
        <ChoiceDialog
          choice={choice}
          onPick={(action) => void act(action)}
          onClose={() => setChoice(null)}
        />
      ) : null}
      {sheet === 'scores' ? (
        <ScoreSheet snapshot={snapshot} game={game} onClose={() => setSheet(null)} />
      ) : null}
      {sheet === 'menu' ? (
        <MenuSheet snapshot={snapshot} game={game} onClose={() => setSheet(null)} />
      ) : null}
      {game.status === 'roundEnd' && !resultHidden && sheet === null ? (
        <RoundSummary snapshot={snapshot} game={game} onClose={() => setResultHidden(true)} />
      ) : null}
      {game.status === 'over' && !resultHidden && sheet === null ? (
        <GameOver snapshot={snapshot} game={game} onClose={() => setResultHidden(true)} />
      ) : null}
    </div>
  );
}

export default function Game() {
  const snapshot = useTable((state) => state.snapshot);
  if (!snapshot?.game) return null;
  return <Table snapshot={snapshot} game={snapshot.game} />;
}
