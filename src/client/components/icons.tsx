/** Line icons, drawn at 24 x 24. */

import type { ReactNode } from 'react';

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const MenuIcon = () => (
  <Icon>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </Icon>
);

export const ScoreIcon = () => (
  <Icon>
    <path d="M8 4h8M8 4a2 2 0 0 0-2 2v13a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V6a2 2 0 0 0-2-2M9 10h6M9 14h6" />
  </Icon>
);

export const SoundOnIcon = () => (
  <Icon>
    <path d="M4 10v4h3l5 4V6L7 10H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" />
  </Icon>
);

export const SoundOffIcon = () => (
  <Icon>
    <path d="M4 10v4h3l5 4V6L7 10H4zM16 9.5l5 5M21 9.5l-5 5" />
  </Icon>
);

export const SmileIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="9" />
    <path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01" />
  </Icon>
);

export const CopyIcon = () => (
  <Icon>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15V6a2 2 0 0 1 2-2h9" />
  </Icon>
);

export const ShareIcon = () => (
  <Icon>
    <path d="M12 15V4M8 8l4-4 4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
  </Icon>
);

export const CheckIcon = () => (
  <Icon>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Icon>
);

export const CrownIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M3 18h18l1.2-10-5.4 4L12 5l-4.8 7-5.4-4L3 18zm0 1.5h18V21H3v-1.5z" />
  </svg>
);

export const BotIcon = () => (
  <Icon>
    <rect x="5" y="9" width="14" height="10" rx="3" />
    <path d="M12 9V5M9.5 14h.01M14.5 14h.01M2.5 13v3M21.5 13v3" />
    <circle cx="12" cy="4" r="1" />
  </Icon>
);

export const SortIcon = () => (
  <Icon>
    <path d="M4 7h10M4 12h7M4 17h4M17 6v12M14 15l3 3 3-3" />
  </Icon>
);
