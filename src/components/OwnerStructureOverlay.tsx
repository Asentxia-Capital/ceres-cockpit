import { useId, useLayoutEffect } from 'react';
import type { Vela } from '@luxalgo/vela';
import type { SpxStateFrame } from '../bridge/types';
import { LEVEL_LAYER, setBridgeLevels } from '../chart/levelLayer';
import { OVERLAYS_ON, selectedLevels } from '../chart/levels';
import { nearestLevels, pointDistance } from '../chart/structure';

export function OwnerStructureOverlay({ chart, frame, enabled }: { chart: Vela; frame: SpxStateFrame | null; enabled: boolean }) {
  const scope = useId();
  useLayoutEffect(() => {
    const layer = chart.addNativeIndicator(LEVEL_LAYER, { inputs: { scope } });
    const off = chart.on('market:changed', () => setBridgeLevels([], scope));
    return () => {
      off();
      setBridgeLevels([], scope);
      layer.remove();
    };
  }, [chart, scope]);
  useLayoutEffect(() => {
    const ticker = chart.market.symbol?.split(':').at(-1);
    if (!enabled || !frame || ticker !== 'SPX' || chart.market.timeframe !== '5') {
      setBridgeLevels([], scope);
      return;
    }
    const sides = new Map(nearestLevels(frame).visible.map(level => [level.distance, level.side]));
    const levels = selectedLevels(frame, { ...OVERLAYS_ON, noise: false, prior: false });
    setBridgeLevels(levels.flatMap(level => {
      const side = frame.spx_price ? sides.get(pointDistance(level.price, frame.spx_price) ?? '') : undefined;
      if (!side && !level.label.includes('ORB')) return [];
      return [{ ...level, label: side && !level.label.includes('ORB') ? `${side === 'at level' ? 'At level' : side === 'support' ? 'Support' : 'Resistance'} · ${level.label}` : level.label }];
    }), scope);
    return () => setBridgeLevels([], scope);
  }, [chart, enabled, frame, scope]);

  return null;
}
