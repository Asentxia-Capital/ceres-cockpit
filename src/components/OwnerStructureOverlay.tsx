import { useId, useLayoutEffect } from 'react';
import type { Vela } from '@luxalgo/vela';
import type { CommittedDeskStructure, SpxStateFrame } from '../bridge/types';
import { LEVEL_LAYER, setBridgeLevels } from '../chart/levelLayer';
import { OVERLAYS_ON, selectedLevels, type LevelLine } from '../chart/levels';
import { nearestLevels, pointDistance } from '../chart/structure';
import type { SetupPresentation } from '../marketDesk/setupPresentation';

function committedLines(desk: CommittedDeskStructure | null | undefined): LevelLine[] {
  if (!desk) return [];
  const lines: LevelLine[] = [];
  for (const range of [desk.or30, desk.or60]) {
    if (!range) continue;
    for (const side of ['high', 'low'] as const) {
      lines.push({ key: `or${range.minutes}-${side}`, price: range[side], label: `OR${range.minutes} ${side}`, color: '#79d2ff' });
    }
  }
  if (desk.prior_day) for (const field of ['open', 'high', 'low', 'close'] as const) {
    lines.push({ key: `desk-prior-${field}`, price: desk.prior_day[field], label: `Prior ${field}`, color: '#8b97ab' });
  }
  if (desk.daily_sma5) lines.push({ key: 'daily-sma5', price: desk.daily_sma5, label: 'Daily 5-SMA', color: '#d5deea' });
  return lines;
}

export function OwnerStructureOverlay({ chart, frame, setup, enabled, extraLevels }: {
  chart: Vela; frame: SpxStateFrame | null; setup?: SetupPresentation; enabled: boolean; extraLevels: boolean;
}) {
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
    const lines: LevelLine[] = (setup?.levels ?? []).map(level => {
      const preview = level.role === 'edge' && (setup?.phase === 'preview' || setup?.phase === 'risk');
      return { key: `setup-${level.id}`, price: level.price, solid: !preview,
        label: preview ? setup.phase === 'risk' ? 'Invalidation test' : 'Retest preview' : level.chartLabel,
        color: level.role === 'target' ? '#57d8ae' : '#e4b15a' };
    });
    if (extraLevels) {
      const nearest = new Set(nearestLevels(frame).visible.map(level => pointDistance(level.price, '0')));
      const reference = selectedLevels(frame, { ...OVERLAYS_ON, noise: false, prior: !frame.levels.desk });
      lines.push(...[...committedLines(frame.levels.desk), ...reference.filter(level =>
        !level.key.startsWith('swing-') || nearest.has(pointDistance(level.price, '0')))]
        .map(level => ({ ...level, color: '#8a9ab3' })));
    }
    const grouped = new Map<string, LevelLine>();
    for (const line of lines) {
      const key = pointDistance(line.price, '0');
      if (key !== null && !grouped.has(key)) grouped.set(key, line);
    }
    setBridgeLevels([...grouped.values()], scope);
    return () => setBridgeLevels([], scope);
  }, [chart, enabled, extraLevels, frame, scope, setup]);

  return null;
}
