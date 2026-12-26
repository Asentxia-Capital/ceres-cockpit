import {
  registerNativeIndicator,
  registerRendererLayer,
  type NativeIndicatorContext,
  type RendererLayerArgs,
} from '@luxalgo/vela/plugin';
import type { LevelLine } from './levels';

export const LEVEL_LAYER = 'ceres.bridge-levels';

interface Payload {
  lines: LevelLine[];
}

const DEFAULT_SCOPE = 'bridge-desk';
const levelsByScope = new Map<string, LevelLine[]>();
const contextsByScope = new Map<string, Set<NativeIndicatorContext>>();
let registered = false;

export function setBridgeLevels(lines: LevelLine[], scope = DEFAULT_SCOPE): void {
  if (lines.length) levelsByScope.set(scope, lines);
  else levelsByScope.delete(scope);
  for (const context of contextsByScope.get(scope) ?? []) context.pushData({ lines } satisfies Payload);
}

export function registerBridgeLevels(): void {
  if (registered) return;
  registered = true;

  registerRendererLayer({
    id: LEVEL_LAYER,
    placement: 'above-data',
    create: () => {
      let canvas: HTMLCanvasElement | null = null;
      return {
        mount(next) {
          canvas = next;
        },
        render(args) {
          paint(canvas, args);
        },
        destroy() {
          canvas = null;
        },
      };
    },
  });

  registerNativeIndicator({
    type: LEVEL_LAYER,
    title: 'CERES Bridge Levels',
    paneHint: 'price',
    overlay: true,
    legend: false,
    catalog: false,
    inputsSchema: () => [{ key: 'scope', type: 'string', title: 'Overlay scope', defval: DEFAULT_SCOPE }],
    defaultInputs: () => ({ scope: DEFAULT_SCOPE }),
    create: () => {
      let localCtx: NativeIndicatorContext | null = null;
      let scope = DEFAULT_SCOPE;
      const publish = () => localCtx?.pushData({ lines: levelsByScope.get(scope) ?? [] } satisfies Payload);
      return {
        start(ctx, inputs) {
          scope = typeof inputs.scope === 'string' ? inputs.scope : DEFAULT_SCOPE;
          localCtx = ctx;
          const contexts = contextsByScope.get(scope) ?? new Set<NativeIndicatorContext>();
          contexts.add(ctx);
          contextsByScope.set(scope, contexts);
          publish();
        },
        onBars: publish,
        onViewport() {},
        setInputs: publish,
        suspend() {},
        resume: publish,
        stop() {
          const contexts = contextsByScope.get(scope);
          if (localCtx) contexts?.delete(localCtx);
          if (!contexts?.size) contextsByScope.delete(scope);
          localCtx = null;
        },
      };
    },
  });
}

function read(data: unknown): LevelLine[] {
  if (!data || typeof data !== 'object' || !('lines' in data)) return [];
  const row = data as Payload;
  return Array.isArray(row.lines) ? row.lines : [];
}

function paint(canvas: HTMLCanvasElement | null, args: RendererLayerArgs): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = args.coords.dpr || 1;
  const width = canvas.width / dpr;
  const height = canvas.height / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const drawn = read(args.data);
  if (drawn.length === 0) return;
  ctx.save();
  ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.lineWidth = 1;
  for (const line of drawn) {
    const price = Number(line.price);
    if (!Number.isFinite(price)) continue;
    const yRaw = args.coords.priceToY(price, args.scale, args.bounds);
    const y = height <= args.bounds.height + 2 ? yRaw - args.bounds.top : yRaw;
    ctx.setLineDash(line.solid ? [] : [4, 4]);
    ctx.strokeStyle = line.color;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
    ctx.fillStyle = line.color;
    ctx.textAlign = 'left';
    ctx.fillText(`${line.label} ${line.price}`, 8, y - 4);
  }
  ctx.restore();
}
