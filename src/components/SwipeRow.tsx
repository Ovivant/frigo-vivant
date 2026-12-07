import { Pencil, Trash2 } from 'lucide-react';
import { useRef, useState, type PointerEvent, type ReactNode } from 'react';

interface SwipeRowProps {
  children: ReactNode;
  onSwipeLeft: () => void;
  onSwipeRight: () => void;
  className?: string;
}

const THRESHOLD = 96;
const MAX_DRAG = 140;

/** Glisser gauche : supprimer. Glisser droite : modifier. Le défilement vertical reste normal. */
export function SwipeRow({ children, onSwipeLeft, onSwipeRight, className = '' }: SwipeRowProps) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const offsetRef = useRef(0);
  const locked = useRef(false);

  const setOffsetValue = (value: number) => {
    offsetRef.current = value;
    setOffset(value);
  };

  const reset = () => {
    start.current = null;
    setDragging(false);
    setOffsetValue(0);
  };

  const handleDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    start.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
    locked.current = false;
    setDragging(true);
  };

  const handleMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = start.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (!locked.current && Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
      reset();
      return;
    }
    if (Math.abs(dx) > 8) locked.current = true;
    setOffsetValue(Math.max(-MAX_DRAG, Math.min(MAX_DRAG, dx)));
  };

  const handleUp = (event: PointerEvent<HTMLDivElement>) => {
    const current = start.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const final = offsetRef.current;
    reset();
    if (final <= -THRESHOLD) onSwipeLeft();
    else if (final >= THRESHOLD) onSwipeRight();
  };

  return (
    <div className={`relative overflow-hidden rounded-[8px] ${className}`}>
      <div aria-hidden className="absolute inset-0 flex items-center justify-between px-5 text-sm font-black text-white">
        <span className="flex items-center gap-2 rounded-[8px] bg-leaf-700 px-3 py-2"><Pencil className="h-4 w-4" />Modifier</span>
        <span className="flex items-center gap-2 rounded-[8px] bg-clay-500 px-3 py-2">Supprimer<Trash2 className="h-4 w-4" /></span>
      </div>
      <div
        className="relative touch-pan-y select-none rounded-[8px] bg-oat-50"
        style={{ transform: `translateX(${offset}px)`, transition: dragging ? 'none' : 'transform 200ms ease-out' }}
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={reset}
        onPointerLeave={(event) => { if (start.current?.pointerId === event.pointerId && event.pointerType === 'mouse') handleUp(event); }}
      >
        {children}
      </div>
    </div>
  );
}
