import { drawingTypes } from '@luxalgo/vela/plugin';
import { DRAWING_CATALOG } from '../chart/capabilities';

const unavailable = new Map([
  ['anchoredvwap', 'Requires a verified volume series.'],
  ['fixedrangevp', 'Requires a verified volume series.'],
  ['fairvaluegap', 'Structural overlay unavailable on this connection.'],
  ['orderblock', 'Structural overlay unavailable on this connection.'],
  ['liquidity', 'Structural overlay unavailable on this connection.'],
]);

export function ownerDrawingCatalog() {
  return drawingTypes().filter(tool => tool.toolbar !== false).map(tool => {
    const shortcut = DRAWING_CATALOG.find(item => item.type === tool.type);
    return {
      type: tool.type,
      name: shortcut?.name ?? tool.label,
      note: shortcut?.note ?? tool.placementHint ?? 'Manual chart annotation.',
      blockedReason: unavailable.get(tool.type),
    };
  });
}
