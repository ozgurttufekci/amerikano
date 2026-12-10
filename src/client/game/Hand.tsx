/** The player's own cards: tap to select, drag to rearrange. */

import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, rectSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { CardId } from '../../engine';
import { CardFace } from '../components/Card';
import { useT } from '../i18n';
import { cardName } from './cardText';
import { handLayout, intoRows } from './handOrder';

/** Card width for the hand, from the size of the window. */
export function handCardWidth(width: number, height: number): number {
  return Math.round(Math.max(44, Math.min(92, width / 6.2, height * 0.115)));
}

interface HandCardProps {
  id: CardId;
  selected: boolean;
  fresh: boolean;
  first: boolean;
  step: number;
  cw: number;
  label: string;
  onToggle: (id: CardId) => void;
}

function HandCard({ id, selected, fresh, first, step, cw, label, onToggle }: HandCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });
  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    marginLeft: first ? 0 : step - cw,
  };
  return (
    <button
      ref={setNodeRef}
      type="button"
      className={`slot ${selected ? 'sel' : ''} ${fresh ? 'fresh' : ''} ${isDragging ? 'drag' : ''}`}
      style={style}
      data-card={id}
      {...attributes}
      {...listeners}
      aria-pressed={selected}
      aria-label={label}
      onClick={() => onToggle(id)}
    >
      <CardFace id={id} />
    </button>
  );
}

interface HandProps {
  cards: CardId[];
  selected: readonly CardId[];
  /** The card drawn this turn, marked so that it is easy to find. */
  drawn: CardId | null;
  onToggle: (id: CardId) => void;
  onReorder: (cards: CardId[]) => void;
  /** Reports the space the hand has, so that card movement can tell when it changed. */
  onLayout: (geometry: string) => void;
}

export function Hand({ cards, selected, drawn, onToggle, onReorder, onLayout }: HandProps) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, cw: 60 });
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = (): void => {
      const next = {
        width: Math.floor(el.clientWidth),
        cw: handCardWidth(window.innerWidth, window.innerHeight),
      };
      setSize((old) => (old.width === next.width && old.cw === next.cw ? old : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  const { width, cw } = size;
  const layout = handLayout(cards.length, width, cw, cw * 0.5);
  const rows = intoRows(cards, layout.perRow);
  // Only what the window decides (the number of cards is known to the caller),
  // and nothing until the hand has been measured.
  const geometry = width > 0 ? `${width}:${cw}` : '';

  useLayoutEffect(() => {
    onLayout(geometry);
  }, [geometry, onLayout]);

  const onDragEnd = (event: DragEndEvent): void => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = cards.indexOf(String(active.id));
    const to = cards.indexOf(String(over.id));
    if (from >= 0 && to >= 0) onReorder(arrayMove(cards, from, to));
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={cards} strategy={rectSortingStrategy}>
        <div
          ref={box}
          className="hand"
          style={{ '--cw': `${cw}px` } as CSSProperties}
          data-hand
          data-testid="hand"
          role="group"
          aria-label={t('table.hand')}
        >
          {rows.map((row, index) => (
            <div className="hand-row" key={index}>
              {row.map((id, i) => (
                <HandCard
                  key={id}
                  id={id}
                  selected={selected.includes(id)}
                  fresh={id === drawn}
                  first={i === 0}
                  step={layout.step}
                  cw={cw}
                  label={cardName(id, t)}
                  onToggle={onToggle}
                />
              ))}
            </div>
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}
