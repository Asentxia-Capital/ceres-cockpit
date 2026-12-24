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

let context: NativeIndicatorContext | null = null;
let lines: LevelLine[] = [];
let registered = false;

export function setBridgeLevels(next: LevelLine[]): void {
  lines = next;
  context?.pushData({ lines } satisfies Payload);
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
    inputsSchema: () => [],
    defaultInputs: () => ({}),
    create: () => {
      let localCtx: NativeIndicatorContext | null = null;
      return {
        start(ctx) {
          localCtx = ctx;
          context = ctx;
          ctx.pushData({ lines });
        },
        onBars() {
          context?.pushData({ lines });
        },
        onViewport() {},
        setInputs() {
          context?.pushData({ lines });
        },
        suspend() {},
        resume() {
          context?.pushData({ lines });
        },
        stop() {
          if (localCtx && context === localCtx) context = null;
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
  ctx.setLineDash([4, 4]);
  for (const line of drawn) {
    const price = Number(line.price);
    if (!Number.isFinite(price)) continue;
    const yRaw = args.coords.priceToY(price, args.scale, args.bounds);
    const y = height <= args.bounds.height + 2 ? yRaw - args.bounds.top : yRaw;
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
