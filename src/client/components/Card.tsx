/** Playing cards drawn with CSS and inline SVG, so they look the same on every device. */

import { parseCard, type CardId, type Suit } from '../../engine';
import { rankText } from '../game/cardText';

const SUIT_PATHS: Record<Suit, string> = {
  H: 'M50 90C20 64 6 47 6 30 6 16 17 8 28 8c10 0 18 6 22 14 4-8 12-14 22-14 11 0 22 8 22 22 0 17-14 34-44 60Z',
  D: 'M50 4c10 18 22 34 36 46-14 12-26 28-36 46-10-18-22-34-36-46 14-12 26-28 36-46Z',
  S: 'M50 5c30 26 44 41 44 57 0 13-10 21-21 21-8 0-15-4-19-10 1 9 5 17 12 23H34c7-6 11-14 12-23-4 6-11 10-19 10C16 83 6 75 6 62 6 46 20 31 50 5Z',
  C: 'M50 5a21 21 0 1 1 0 42 21 21 0 1 1 0-42ZM27 38a21 21 0 1 1 0 42 21 21 0 1 1 0-42ZM73 38a21 21 0 1 1 0 42 21 21 0 1 1 0-42ZM41 42h18v24H41ZM46 62c0 16-4 28-12 34h32c-8-6-12-18-12-34Z',
};

const STAR_PATH = 'M50 5 61.8 38.2H97L68.6 59.6 79.4 93.8 50 73 20.6 93.8 31.4 59.6 3 38.2h35.2Z';

export function SuitIcon({ suit, className }: { suit: Suit; className?: string }) {
  return (
    <span className={className} aria-hidden="true">
      <svg viewBox="0 0 100 100">
        <path d={SUIT_PATHS[suit]} />
      </svg>
    </span>
  );
}

function Star({ className }: { className: string }) {
  return (
    <span className={className} aria-hidden="true">
      <svg viewBox="0 0 100 100">
        <path d={STAR_PATH} />
      </svg>
    </span>
  );
}

export interface StandsFor {
  rank: number;
  suit: Suit | null;
}

export interface CardFaceProps {
  id: CardId;
  /** For a joker on the table: the card it stands for. */
  standsFor?: StandsFor | null;
  className?: string;
}

export function CardFace({ id, standsFor, className = '' }: CardFaceProps) {
  const card = parseCard(id);
  if (card.joker) {
    const red = standsFor?.suit === 'H' || standsFor?.suit === 'D';
    return (
      <span className={`card joker ${className}`}>
        <Star className="star" />
        {standsFor ? (
          <span className={`stands ${standsFor.suit ? (red ? 'red' : 'black') : ''}`}>
            {rankText(standsFor.rank)}
            {standsFor.suit ? <SuitIcon suit={standsFor.suit} /> : null}
          </span>
        ) : null}
        <Star className="big" />
        <span className="word">JOKER</span>
      </span>
    );
  }
  const suit = card.suit!;
  const red = suit === 'H' || suit === 'D';
  return (
    <span className={`card ${red ? 'red' : ''} ${className}`}>
      <span className="rank">{rankText(card.rank)}</span>
      <SuitIcon suit={suit} className="pip" />
      <SuitIcon suit={suit} className="big" />
    </span>
  );
}

export function CardBack({
  stacked = false,
  className = '',
}: {
  stacked?: boolean;
  className?: string;
}) {
  return <span className={`card back ${stacked ? 'stacked' : ''} ${className}`} />;
}
