import { useEffect, useId, useRef, useState } from 'react';
import { DRAWING_CATALOG, INDICATOR_CATALOG, indicatorUnavailable, matchesCapability, parsePeriod, type DrawingTool, type IndicatorSelection } from '../chart/capabilities';

function IndicatorSettings({ item, ready, bars, update, remove }: { item: IndicatorSelection; ready: boolean; bars: number; update: (id: string, changes: Partial<Pick<IndicatorSelection, 'length' | 'visible'>>) => void; remove: (id: string) => void }) {
  const [value, setValue] = useState(String(item.length));
  useEffect(() => { setValue(String(item.length)); }, [item.length]);
  const period = parsePeriod(value);
  return <form className="library-active" onSubmit={event => { event.preventDefault(); if (period !== null && ready && bars >= period) update(item.id, { length: period }); }}>
    <strong>{item.name} · {item.length}</strong><button type="button" aria-pressed={item.visible} onClick={() => update(item.id, { visible: !item.visible })}>{item.visible ? 'Hide' : 'Show'} {item.name}</button>
    <label>Period for {item.name}<input aria-label={`Period for ${item.name}`} type="number" min="2" max="250" step="1" value={value} onChange={event => setValue(event.target.value)} /></label>
    <button type="submit" disabled={!ready || period === null || bars < period}>Apply {item.name} period</button><button type="button" onClick={() => remove(item.id)}>Remove {item.name}</button>
    {(!ready || bars < item.length) && <small>Paused until {item.length} current verified bars are ready.</small>}
  </form>;
}

export interface ManualDrawing { id: string; type: string; color: string; width: number; locked: boolean; label: string }
function DrawingSettings({ item, index, ready, apply }: { item: ManualDrawing; index: number; ready: boolean; apply: (id: string, values: { color: string; width: number; locked: boolean; label: string }) => void }) {
  const [color, setColor] = useState(item.color), [width, setWidth] = useState(String(item.width)), [locked, setLocked] = useState(item.locked), [label, setLabel] = useState(item.label);
  useEffect(() => { setColor(item.color); setWidth(String(item.width)); setLocked(item.locked); setLabel(item.label); }, [item.color, item.width, item.locked, item.label]);
  const valid = /^#[0-9a-f]{6}$/i.test(color) && /^[1-4]$/.test(width) && label.length <= 80;
  return <form className="library-active" aria-label={`Settings for drawing ${index}`} onSubmit={event => { event.preventDefault(); if (ready && valid) apply(item.id, {color, width:Number(width), locked, label}); }}>
    <label>Annotation label<input aria-label={`Label for drawing ${index}`} maxLength={80} value={label} onChange={event => setLabel(event.target.value)} /></label>
    <label>Line color<input aria-label={`Color for drawing ${index}`} type="color" value={color} onChange={event => setColor(event.target.value)} /></label>
    <label>Line width<input aria-label={`Width for drawing ${index}`} type="number" min="1" max="4" step="1" value={width} onChange={event => setWidth(event.target.value)} /></label>
    <label><input type="checkbox" checked={locked} onChange={event => setLocked(event.target.checked)} />Lock drawing</label>
    <button type="submit" disabled={!ready || !valid}>Apply drawing style</button>
  </form>;
}

export function ChartLibrary({ support, ready, bars, indicators, error, add, update, remove, drawingSupport, tool, setTool, drawings, drawingAction, configureDrawing }: {
  support: readonly string[] | null; ready: boolean; bars: number; indicators: readonly IndicatorSelection[]; error: string | null;
  add: (type: string, length: number) => void; update: (id: string, changes: Partial<Pick<IndicatorSelection, 'length' | 'visible'>>) => void; remove: (id: string) => void;
  drawingSupport: readonly string[]; tool: string | null; setTool: (tool: DrawingTool | null) => void;
  drawings: readonly ManualDrawing[]; drawingAction: (action: 'remove' | 'undo' | 'redo', id?: string) => void;
  configureDrawing: (id: string, values: { color: string; width: number; locked: boolean; label: string }) => void;
}) {
  const [open, setOpen] = useState<'indicators' | 'drawings' | null>(null);
  const [query, setQuery] = useState('');
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const [periodText, setPeriodText] = useState('9');
  const indicatorButton = useRef<HTMLButtonElement>(null), drawingButton = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const period = parsePeriod(periodText);
  const choices = INDICATOR_CATALOG.filter(item => matchesCapability(query, item.name, item.short));
  const tools = DRAWING_CATALOG.filter(item => matchesCapability(query, item.name));
  const toggle = (kind: 'indicators' | 'drawings') => { setOpen(open === kind ? null : kind); setQuery(''); };
  return <div className="indicator-toolbar library-toolbar" onKeyDown={event => { if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(null); (open === 'indicators' ? indicatorButton : drawingButton).current?.focus(); } }}>
    <button ref={indicatorButton} type="button" aria-expanded={open === 'indicators'} aria-controls={panelId} onClick={() => toggle('indicators')}>Indicators <span className="hint">{indicators.length || ''}</span></button>
    <button ref={drawingButton} type="button" aria-expanded={open === 'drawings'} aria-controls={panelId} onClick={() => toggle('drawings')}>Drawings</button>
    <span className="hint">{indicators.length ? `${indicators.length} visual preview${indicators.length === 1 ? '' : 's'}` : 'Staged capability library'}</span>
    {open && <section id={panelId} className="indicator-popover capability-library" aria-label={`${open === 'indicators' ? 'Indicator' : 'Drawing'} library`}>
      <div className="library-heading"><h3>{open === 'indicators' ? 'Indicators' : 'Drawings'}</h3><button type="button" aria-label="Close chart library" onClick={() => { setOpen(null); (open === 'indicators' ? indicatorButton : drawingButton).current?.focus(); }}>Close</button></div>
      <label htmlFor={`${panelId}-search`}>Search {open}</label><input id={`${panelId}-search`} type="search" maxLength={100} value={query} onChange={event => setQuery(event.target.value)} placeholder={open === 'indicators' ? 'EMA, moving average, VWAP…' : 'Level, trend, zone…'} />
      {open === 'indicators' ? <>
        <label htmlFor={`${panelId}-period`}>Period (2–250 bars)</label><input id={`${panelId}-period`} type="number" min="2" max="250" step="1" value={periodText} onChange={event => setPeriodText(event.target.value)} />
        <p className="hint">Visual previews use chart candles, including any price-assembled tail. They are not verified signals.</p>
        {!choices.length && <p role="status">No matching indicators.</p>}
        {choices.map(item => { const reason = indicatorUnavailable(item.type, support, ready, bars, period); return <div className="library-choice" key={item.type}><div><strong>{item.name}</strong><p className="hint">{reason ?? item.note}</p></div><button type="button" disabled={reason !== null || indicators.length >= 8} onClick={() => { if (period !== null) add(item.type, period); }}>Add {item.short}</button></div>; })}
        {indicators.length >= 8 && <p className="hint">Eight-preview limit reached. Remove a preview before adding another.</p>}
        {indicators.length > 0 && <h4>Active previews</h4>}{indicators.map(item => <IndicatorSettings key={item.id} item={item} ready={ready} bars={bars} update={update} remove={id => { remove(id); indicatorButton.current?.focus(); }} />)}
      </> : <>
        <p className="hint">Manual chart annotations · no storage or predictive claims. Assistant annotations follow the admitted view and stay outside undo history.</p>
        <button type="button" aria-pressed={tool === null} onClick={() => setTool(null)}>Select / pan</button>
        {!tools.length && <p role="status">No matching drawing tools.</p>}
        {tools.map(item => <div className="library-choice" key={item.type}><div><strong>{item.name}</strong><p className="hint">{drawingSupport.includes(item.type) ? item.note : 'Unavailable in this renderer.'}</p></div><button type="button" aria-pressed={tool === item.type} disabled={!ready || !drawingSupport.includes(item.type)} onClick={() => setTool(item.type)}>Use {item.name}</button></div>)}
        <div className="library-actions"><button type="button" disabled={!ready} onClick={() => drawingAction('undo')}>Undo drawing</button><button type="button" disabled={!ready} onClick={() => drawingAction('redo')}>Redo drawing</button></div>
        {drawings.length > 0 && <h4>Manual objects</h4>}{drawings.map((item, index) => <div key={item.id}><div className="library-choice"><span>{item.type} · {index + 1}</span><button type="button" disabled={!ready} aria-label={`Settings for drawing ${index + 1}`} onClick={() => setSettingsId(settingsId === item.id ? null : item.id)}>Settings</button><button type="button" aria-label={`Remove drawing ${index + 1}`} onClick={() => { drawingAction('remove', item.id); drawingButton.current?.focus(); }}>Remove</button></div>{settingsId === item.id && <DrawingSettings key={item.id} item={item} index={index + 1} ready={ready} apply={configureDrawing} />}</div>)}
      </>}{error && <p role="alert">{error}</p>}
    </section>}
  </div>;
}
