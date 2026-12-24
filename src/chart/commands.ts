export type ChartCommand =
  | { command: 'draw_admitted_level'; frameId: string; asOfUtc: string | number; levelKey: 'orb-high' | 'orb-low' | 'prior-high' | 'prior-low' }
  | { command: 'draw_level'; price: string; label?: string }
  | { command: 'clear_drawings' };

const listeners = new Set<(command: ChartCommand) => void>();

export function onChartCommand(listener: (command: ChartCommand) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function dispatchChartCommand(command: ChartCommand): void {
  for (const listener of listeners) listener(command);
}

export function parseChartCommand(text: string): ChartCommand | { error: string } {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { error: 'Command must be JSON.' };
  }
  if (!body || typeof body !== 'object' || !('command' in body)) return { error: 'Missing command.' };
  const row = body as { command?: unknown; price?: unknown; label?: unknown };
  if (row.command === 'clear_drawings') return { command: 'clear_drawings' };
  if (row.command === 'draw_level') {
    if (typeof row.price !== 'string' || !/^\d+(\.\d+)?$/.test(row.price)) {
      return { error: 'draw_level needs a price string from the command.' };
    }
    const label = typeof row.label === 'string' ? row.label : undefined;
    return { command: 'draw_level', price: row.price, label };
  }
  return { error: 'Unknown command. Use draw_level or clear_drawings.' };
}
