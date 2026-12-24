import { useRef } from 'react';

export const RAIL_BOUNDS = { left: [220, 340], right: [260, 380] } as const;
export function clampRail(side: 'left' | 'right', value: number): number {
  const [min, max] = RAIL_BOUNDS[side];
  return Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : side === 'left' ? 256 : 312;
}
export function RailDivider({ side, value, onChange }: { side: 'left' | 'right'; value: number; onChange: (value: number) => void }) {
  const drag = useRef<{ x: number; width: number } | null>(null);
  const [min, max] = RAIL_BOUNDS[side];
  const direction = side === 'left' ? 1 : -1;
  return <div className={`rail-divider ${side}`} role="separator" tabIndex={0} aria-label={`Resize ${side === 'left' ? 'assistant' : 'context'} panel`} aria-orientation="vertical" aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
    onPointerDown={event => { drag.current = { x: event.clientX, width: value }; event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); }}
    onPointerMove={event => { if (drag.current) onChange(clampRail(side, drag.current.width + direction * (event.clientX - drag.current.x))); }}
    onPointerUp={event => { drag.current = null; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
    onPointerCancel={() => { drag.current = null; }}
    onKeyDown={event => { const step = event.shiftKey ? 40 : 10; const next = event.key === 'Home' ? min : event.key === 'End' ? max : event.key === 'ArrowRight' ? value + direction * step : event.key === 'ArrowLeft' ? value - direction * step : null; if (next !== null) { event.preventDefault(); onChange(clampRail(side, next)); } }}
    title="Drag to resize · arrow keys adjust · Home/End set limits" />;
}
