/**
 * Card movement. After every change to the table this compares where each
 * card was with where it is now and animates the difference, so that a card
 * that is played travels from the hand to the pile instead of jumping.
 *
 * Elements take part by carrying `data-card` (a card that players can see)
 * or `data-anchor` (the stock, or a seat that hidden cards travel to and
 * from). Cards that go somewhere they cannot be seen fly there as a copy.
 */

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { GameEvent } from '../../engine';

interface Mark {
  rect: DOMRect;
  el: HTMLElement;
  /** The meld on the table that the element is part of. */
  meld: string | null;
  inHand: boolean;
}

type Marks = Map<string, Mark>;

const EASE = 'cubic-bezier(0.2, 0.75, 0.25, 1)';
const MOVE_MS = 280;
const TRAVEL_MS = 400;

const seatKey = (seat: number): string => `anchor:seat-${seat}`;

function collect(root: HTMLElement): Marks {
  const marks: Marks = new Map();
  for (const el of root.querySelectorAll<HTMLElement>('[data-card], [data-anchor]')) {
    const card = el.dataset.card;
    marks.set(card ? `card:${card}` : `anchor:${el.dataset.anchor}`, {
      rect: el.getBoundingClientRect(),
      el,
      meld: el.closest<HTMLElement>('[data-meld]')?.dataset.meld ?? null,
      inHand: el.closest('[data-hand]') !== null,
    });
  }
  return marks;
}

const centre = (rect: DOMRect): { x: number; y: number } => ({
  x: rect.left + rect.width / 2,
  y: rect.top + rect.height / 2,
});

/** Moves an element from where `from` was to its own place. */
function fly(
  el: HTMLElement,
  from: DOMRect,
  to: DOMRect,
  options: { duration: number; delay?: number; fade?: boolean },
): Animation | null {
  const a = centre(from);
  const b = centre(to);
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const scale = to.width > 0 ? Math.min(2.5, Math.max(0.35, from.width / to.width)) : 1;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(scale - 1) < 0.02) return null;
  el.style.zIndex = '40';
  const animation = el.animate(
    [
      {
        transform: `translate(${dx}px, ${dy}px) scale(${scale})`,
        opacity: options.fade ? 0.35 : 1,
      },
      { transform: 'translate(0, 0) scale(1)', opacity: 1 },
    ],
    { duration: options.duration, delay: options.delay ?? 0, easing: EASE, fill: 'backwards' },
  );
  const settle = (): void => {
    el.style.zIndex = '';
  };
  animation.finished.then(settle, settle);
  return animation;
}

/** Sends a copy of a card (or a card back) from one place to another, where it fades out. */
function ghost(source: Mark | null, from: DOMRect, to: DOMRect, delay: number): Animation {
  const wrap = document.createElement('div');
  wrap.className = 'ghost';
  wrap.style.cssText = `left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px;--cw:${from.width}px`;
  if (source) {
    const copy = source.el.cloneNode(true) as HTMLElement;
    copy.removeAttribute('data-card');
    copy.removeAttribute('data-anchor');
    copy.style.margin = '0';
    wrap.appendChild(copy);
  } else {
    const back = document.createElement('span');
    back.className = 'card back';
    wrap.appendChild(back);
  }
  document.body.appendChild(wrap);
  const a = centre(from);
  const b = centre(to);
  const animation = wrap.animate(
    [
      { transform: 'translate(0, 0) scale(1)', opacity: 1 },
      { transform: `translate(${b.x - a.x}px, ${b.y - a.y}px) scale(0.45)`, opacity: 0.1 },
    ],
    { duration: TRAVEL_MS + 40, delay, easing: EASE, fill: 'both' },
  );
  const remove = (): void => wrap.remove();
  animation.finished.then(remove, remove);
  return animation;
}

function animate(prev: Marks, next: Marks, events: readonly GameEvent[], you: number): Animation[] {
  const out: Animation[] = [];
  const keep = (animation: Animation | null): void => {
    if (animation) out.push(animation);
  };

  /** Where a card that was not visible before comes from. */
  const origin = new Map<string, string>();
  /** The seat that just added cards to a meld. */
  const meldSeat = new Map<string, number>();
  /** The seat that took a joker out of a meld. */
  const swapSeat = new Map<string, number>();
  /** Visible cards that go into another player's hand. */
  const leaving = new Map<string, number>();
  /** Face-down cards that go from the stock to a seat. */
  const backs: { seat: number; delay: number }[] = [];
  let dealt = false;

  for (const event of events) {
    const theirs = 'seat' in event && event.seat !== you;
    switch (event.t) {
      case 'deal':
        dealt = true;
        break;
      case 'draw':
        if (event.from === 'stock') {
          if (theirs) backs.push({ seat: event.seat, delay: 0 });
          else if (event.card) origin.set(event.card, 'anchor:stock');
        } else if (theirs && event.card) {
          leaving.set(event.card, event.seat);
        }
        break;
      case 'steal':
        if (theirs) {
          leaving.set(event.card, event.seat);
          if (event.penalised) backs.push({ seat: event.seat, delay: 140 });
        } else if (event.penalty) {
          origin.set(event.penalty, 'anchor:stock');
        }
        break;
      case 'discard':
        if (theirs) origin.set(event.card, seatKey(event.seat));
        break;
      case 'open':
        if (theirs) for (const id of event.melds) meldSeat.set(id, event.seat);
        break;
      case 'meld':
        if (theirs) meldSeat.set(event.meld, event.seat);
        break;
      case 'layoff':
        if (theirs) for (const card of event.cards) origin.set(card, seatKey(event.seat));
        break;
      case 'swap':
        if (theirs) {
          origin.set(event.card, seatKey(event.seat));
          swapSeat.set(event.meld, event.seat);
        }
        break;
      default:
        break;
    }
  }

  let dealIndex = 0;
  for (const [key, mark] of next) {
    if (!key.startsWith('card:')) continue;
    const before = prev.get(key);
    if (before) {
      keep(fly(mark.el, before.rect, mark.rect, { duration: MOVE_MS }));
      continue;
    }
    let from = origin.get(key.slice(5));
    let delay = 0;
    if (!from && mark.meld !== null && meldSeat.has(mark.meld)) {
      from = seatKey(meldSeat.get(mark.meld)!);
    }
    if (!from && dealt && mark.inHand) {
      from = 'anchor:stock';
      delay = dealIndex++ * 30;
    }
    const source = from ? (prev.get(from) ?? next.get(from)) : undefined;
    if (source) {
      keep(fly(mark.el, source.rect, mark.rect, { duration: TRAVEL_MS, delay, fade: true }));
    }
  }

  for (const [key, mark] of prev) {
    if (!key.startsWith('card:') || next.has(key)) continue;
    const seat =
      leaving.get(key.slice(5)) ??
      (mark.meld !== null && key.startsWith('card:X') ? swapSeat.get(mark.meld) : undefined);
    const target = seat === undefined ? undefined : next.get(seatKey(seat));
    if (target) keep(ghost(mark, mark.rect, target.rect, 0));
  }

  const stock = next.get('anchor:stock') ?? prev.get('anchor:stock');
  if (stock) {
    for (const { seat, delay } of backs) {
      const target = next.get(seatKey(seat));
      if (target) keep(ghost(null, stock.rect, target.rect, delay));
    }
    if (dealt) {
      for (const [key, mark] of next) {
        if (!key.startsWith('anchor:seat-')) continue;
        for (let i = 0; i < 3; i++) keep(ghost(null, stock.rect, mark.rect, i * 110));
      }
    }
  }
  return out;
}

function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Animates card movement inside `root`.
 *
 * @param version  the snapshot the table is showing; its `events` are used once
 * @param order    changes when the player rearranges their cards
 * @param geometry changes when the space for the cards changes; that is never animated
 * @param skip     set `skip.current` to make the next change happen without animation
 */
export function useCardMotion(
  root: RefObject<HTMLElement | null>,
  version: number,
  order: string,
  geometry: string,
  events: readonly GameEvent[],
  you: number,
  skip: RefObject<boolean>,
): void {
  const marks = useRef<Marks>(new Map());
  const seen = useRef(-1);
  const running = useRef<Animation[]>([]);
  const space = useRef('');

  useLayoutEffect(() => {
    const el = root.current;
    // Wait until the hand has been laid out for the space it really has.
    if (!el || geometry === '') return;
    // Measure the cards at rest, not half way through the previous move.
    for (const animation of running.current) animation.cancel();
    running.current = [];
    const next = collect(el);
    const now = `${window.innerWidth}x${window.innerHeight}|${geometry}`;
    const first = seen.current === -1;
    const fresh = version !== seen.current ? events : [];
    const still =
      skip.current || document.hidden || reducedMotion() || (!first && space.current !== now);
    if (!still) {
      // A table that has just appeared is not animated, except to deal the cards.
      if (!first) running.current = animate(marks.current, next, fresh, you);
      else if (fresh.some((event) => event.t === 'deal')) {
        running.current = animate(new Map(), next, fresh, you);
      }
    }
    skip.current = false;
    marks.current = next;
    seen.current = version;
    space.current = now;
  }, [root, version, order, geometry, events, you, skip]);

  // Scrolling moves cards without a change to the table; keep the record current.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let frame = 0;
    const measure = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (running.current.some((animation) => animation.playState === 'running')) return;
        marks.current = collect(el);
      });
    };
    el.addEventListener('scroll', measure, { capture: true, passive: true });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('scroll', measure, { capture: true });
    };
  }, [root]);
}
