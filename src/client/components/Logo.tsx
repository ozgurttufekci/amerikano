import { CardBack, CardFace } from './Card';

/** Three fanned cards and the name. */
export function Logo({ tagline }: { tagline?: string }) {
  return (
    <div className="logo">
      <div className="logo-fan" aria-hidden="true">
        <CardFace id="AH0" />
        <CardFace id="X0" />
        <CardBack />
      </div>
      <h1>Amerikano</h1>
      {tagline ? <p className="eyebrow">{tagline}</p> : null}
    </div>
  );
}
