import { useEffect, useState } from 'react';
import type { ComponentType } from 'react';
import { setDemoQuantEnabled } from '../bridge/quantGuard';
import type { Snapshot } from '../state/cockpit';

export function DemoStage() {
  const [Chart, setChart] = useState<ComponentType<{ snap: Snapshot }> | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);

  useEffect(() => {
    let stop = () => {};
    let unsub = () => {};
    let cancelled = false;
    void (async () => {
      setDemoQuantEnabled(true);
      const cockpitMod = await import('../state/cockpit');
      const chartMod = await import('./ChartPane');
      if (cancelled) return;
      stop = cockpitMod.startDemoCockpit();
      setSnap(cockpitMod.cockpit.getSnapshot());
      unsub = cockpitMod.cockpit.subscribe(() => setSnap(cockpitMod.cockpit.getSnapshot()));
      setChart(() => chartMod.ChartPane);
    })();
    return () => {
      cancelled = true;
      unsub();
      stop();
      setDemoQuantEnabled(false);
    };
  }, []);

  if (!Chart || !snap) return <p className="hint">Loading demo preview…</p>;
  return <Chart snap={snap} />;
}

export function DemoStrips() {
  const [view, setView] = useState<{ heat: ComponentType<{ snap: Snapshot }>; tape: ComponentType<{ snap: Snapshot }>; snap: Snapshot } | null>(null);
  useEffect(() => {
    let unsub = () => {};
    let cancelled = false;
    void (async () => {
      setDemoQuantEnabled(true);
      const cockpitMod = await import('../state/cockpit');
      const heatMod = await import('./Heatlist');
      const tapeMod = await import('./Tape');
      if (cancelled) return;
      setView({
        heat: heatMod.Heatlist,
        tape: tapeMod.Tape,
        snap: cockpitMod.cockpit.getSnapshot(),
      });
      unsub = cockpitMod.cockpit.subscribe(() => {
        setView((current) => (current ? { ...current, snap: cockpitMod.cockpit.getSnapshot() } : current));
      });
    })();
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);
  if (!view) return null;
  const Heat = view.heat;
  const Tape = view.tape;
  return (
    <div className="demo-strips">
      <Heat snap={view.snap} />
      <Tape snap={view.snap} />
    </div>
  );
}
