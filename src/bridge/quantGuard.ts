/**
 * Browser option math is demo-only. Live Bridge mode leaves this flag off,
 * and the demo generators throw if something calls them anyway.
 */
let demoQuant = false;

export function setDemoQuantEnabled(enabled: boolean): void {
  demoQuant = enabled;
}

export function demoQuantEnabled(): boolean {
  return demoQuant;
}

export function assertDemoQuant(name: string): void {
  if (!demoQuant) {
    throw new Error(`${name} is disabled in Live Bridge mode`);
  }
}
