import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useT } from '../i18n';

interface ModalProps {
  title: string;
  children: ReactNode;
  /** Omit to make a dialog that the player has to answer. */
  onClose?: () => void;
  /** Stays in view below the scrolling content: the place for the main action. */
  footer?: ReactNode;
  wide?: boolean;
  testId?: string;
}

/** A dialog: a sheet from the bottom on phones, a centred panel on larger screens. */
export function Modal({ title, children, onClose, footer, wide = false, testId }: ModalProps) {
  const t = useT();
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    return () => previous?.focus?.();
  }, []);

  useEffect(() => {
    if (!onClose) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="scrim"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div
        ref={panel}
        className={`sheet ${wide ? 'wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid={testId}
      >
        <div className="sheet-head">
          <h2 id={titleId}>{title}</h2>
          {onClose ? (
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              aria-label={t('common.close')}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M6 6l12 12M18 6L6 18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          ) : null}
        </div>
        <div className={`sheet-body ${footer ? 'has-foot' : ''}`}>{children}</div>
        {footer ? <div className="sheet-foot">{footer}</div> : null}
      </div>
    </div>
  );
}
