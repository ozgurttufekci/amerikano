/** The rules, as shown on the rules page and inside the game. They describe what the engine does. */

import type { CardId } from '../../engine';
import { contractText } from '../game/cardText';
import { useT } from '../i18n';
import { CardFace } from './Card';
import { Modal } from './Modal';

const ROUNDS = Array.from({ length: 13 }, (_, i) => i + 1);

function Example({
  cards,
  standsFor,
}: {
  cards: CardId[];
  standsFor?: { rank: number; suit: 'H' | 'S' | 'D' | 'C' };
}) {
  return (
    <span className="rules-example" aria-hidden="true">
      {cards.map((id) => (
        <CardFace key={id} id={id} standsFor={id[0] === 'X' ? standsFor : undefined} />
      ))}
    </span>
  );
}

export function RulesContent() {
  const t = useT();
  return (
    <div className="rules">
      <section>
        <h3>{t('rules.goal.title')}</h3>
        <p>{t('rules.goal.body')}</p>
      </section>

      <section>
        <h3>{t('rules.deal.title')}</h3>
        <p>{t('rules.deal.body')}</p>
      </section>

      <section>
        <h3>{t('rules.melds.title')}</h3>
        <p>{t('rules.melds.set')}</p>
        <Example cards={['7H0', '7S0', '7D0']} />
        <p>{t('rules.melds.run')}</p>
        <Example cards={['4C0', '5C0', '6C0', '7C0']} />
        <p>{t('rules.melds.joker')}</p>
        <Example cards={['9D0', 'X0', 'JD0']} standsFor={{ rank: 10, suit: 'D' }} />
      </section>

      <section>
        <h3>{t('rules.turn.title')}</h3>
        <ol>
          <li>{t('rules.turn.draw')}</li>
          <li>{t('rules.turn.meld')}</li>
          <li>{t('rules.turn.discard')}</li>
        </ol>
      </section>

      <section>
        <h3>{t('rules.open.title')}</h3>
        <p>{t('rules.open.body')}</p>
      </section>

      <section>
        <h3>{t('rules.contracts.title')}</h3>
        <ol className="rules-contracts">
          {ROUNDS.map((round) => (
            <li key={round}>{contractText(round, t)}</li>
          ))}
        </ol>
      </section>

      <section>
        <h3>{t('rules.after.title')}</h3>
        <p>{t('rules.after.intro')}</p>
        <ul>
          <li>{t('rules.after.meld')}</li>
          <li>{t('rules.after.layoff')}</li>
          <li>{t('rules.after.swap')}</li>
        </ul>
        <p>{t('rules.after.keep')}</p>
      </section>

      <section>
        <h3>{t('rules.steal.title')}</h3>
        <p>{t('rules.steal.body')}</p>
        <p>{t('rules.steal.online')}</p>
      </section>

      <section>
        <h3>{t('rules.out.title')}</h3>
        <p>{t('rules.out.body')}</p>
      </section>

      <section>
        <h3>{t('rules.score.title')}</h3>
        <p>{t('rules.score.body')}</p>
        <ul>
          <li>{t('rules.score.joker')}</li>
          <li>{t('rules.score.ace')}</li>
          <li>{t('rules.score.face')}</li>
          <li>{t('rules.score.pip')}</li>
        </ul>
        <p>{t('rules.score.double')}</p>
      </section>

      <section>
        <h3>{t('rules.last.title')}</h3>
        <p>{t('rules.last.body')}</p>
      </section>

      <section>
        <h3>{t('rules.start.title')}</h3>
        <p>{t('rules.start.body')}</p>
      </section>

      <section>
        <h3>{t('rules.stock.title')}</h3>
        <p>{t('rules.stock.body')}</p>
      </section>

      <section>
        <h3>{t('rules.online.title')}</h3>
        <p>{t('rules.online.timer')}</p>
        <p>{t('rules.online.away')}</p>
        <p>{t('rules.online.leave')}</p>
      </section>
    </div>
  );
}

export function RulesModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  return (
    <Modal title={t('rules.title')} onClose={onClose} wide testId="rules">
      <RulesContent />
    </Modal>
  );
}
