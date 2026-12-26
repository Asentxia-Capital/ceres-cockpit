import { useEffect, useState } from 'react';
import type { SpxStateFrame } from '../bridge/types';
import type { OhlcvBarV2 } from '../bridge/v2';
import type { Sample } from './protocol';
import { tradeSetup } from './tradeSetup';

function currentTime(clock: { wallMs: number; monoMs: number }) {
  return Math.max(Date.now(), clock.wallMs + Math.floor(performance.now() - clock.monoMs));
}

/** Give the strip, detail rail, and Vela overlays the same expiring setup. */
export function useTradeSetup(frame: SpxStateFrame | null, bar: OhlcvBarV2 | undefined, sample: Sample | undefined, needsSignIn: boolean) {
  const [clock] = useState(() => ({ wallMs: Date.now(), monoMs: performance.now() }));
  const [, setClockTick] = useState(0);
  const setup = tradeSetup(frame, bar, sample, needsSignIn, currentTime(clock));
  const expiresAt = setup.kind === 'watch' ? setup.expiresAtMs : null;
  useEffect(() => {
    if (expiresAt === null) return;
    const refreshClock = () => setClockTick(tick => tick + 1);
    const timer = window.setTimeout(refreshClock, Math.max(0, expiresAt - currentTime(clock)) + 1);
    window.addEventListener('focus', refreshClock);
    document.addEventListener('visibilitychange', refreshClock);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refreshClock);
      document.removeEventListener('visibilitychange', refreshClock);
    };
  }, [clock, expiresAt]);
  return setup;
}
