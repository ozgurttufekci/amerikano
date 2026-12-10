/** A seat's badge: the player's initial on the seat's colour. */

export const SEAT_COLORS = ['#e9c46a', '#5cc8b8', '#f08a6b', '#7fb8f0', '#c3a2f5', '#b6dc7a'];

export function initialOf(name: string): string {
  const first = Array.from(name.trim())[0] ?? '?';
  return first.toLocaleUpperCase();
}

export function Avatar({
  name,
  seat,
  className = '',
}: {
  name: string;
  seat: number;
  className?: string;
}) {
  return (
    <span
      className={`avatar ${className}`}
      style={{ background: SEAT_COLORS[seat % SEAT_COLORS.length] }}
      aria-hidden="true"
    >
      {initialOf(name)}
    </span>
  );
}
