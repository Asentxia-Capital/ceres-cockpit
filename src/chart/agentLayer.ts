import {
  registerNativeIndicator,
  registerRendererLayer,
  type NativeIndicatorContext,
  type RendererLayerArgs,
} from '@luxalgo/vela/plugin';
import { analyze, type Analysis } from '../analytics/structure';
import { tape } from '../data/market';
import { specFor } from '../data/symbols';

export const AGENT_LAYER = 'ceres.agent-overlay';

export interface OverlayFlags {
  zones: boolean;
  fvg: boolean;
  structure: boolean;
  walls: boolean;
  expectedMove: boolean;
  stress: boolean;
}

export const DEFAULT_FLAGS: OverlayFlags = {
  zones: true,
  fvg: true,
  structure: true,
  walls: true,
  expectedMove: true,
  stress: false,
};

interface Payload {
  analysis: Analysis | null;
  flags: OverlayFlags;
}

let flags: OverlayFlags = { ...DEFAULT_FLAGS };
let context: NativeIndicatorContext | null = null;
let frames = 0;
let frameStamp = 0;
let fps = 0;

export function overlayFps(): number {
  return fps;
}

export function setOverlayFlags(next: OverlayFlags): void {
  flags = next;
  publish();
}

function bare(symbol: string): string {
  const cut = symbol.lastIndexOf(':');
  return (cut >= 0 ? symbol.slice(cut + 1) : symbol).toUpperCase();
}

function publish(): void {
  if (!context) return;
  const spec = specFor(bare(context.symbol));
  const analysis = spec ? analyze(context.bars(), spec, tape.vix1d) : null;
  context.pushData({ analysis, flags } satisfies Payload);
}

function read(data: unknown): Payload {
  if (!data || typeof data !== 'object') return { analysis: null, flags };
  const row = data as Payload;
  return { analysis: row.analysis ?? null, flags: row.flags ?? flags };
}

let registered = false;

export function registerAgentOverlay(): void {
  if (registered) return;
  registered = true;

  registerRendererLayer({
    id: AGENT_LAYER,
    placement: 'above-data',
    create: () => {
      let canvas: HTMLCanvasElement | null = null;
      return {
        mount(next) {
          canvas = next;
        },
        animating() {
          return flags.stress;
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
    type: AGENT_LAYER,
    title: 'CERES Agent Overlay',
    paneHint: 'price',
    overlay: true,
    legend: false,
    catalog: false,
    inputsSchema: () => [],
    defaultInputs: () => ({}),
    create: () => ({
      start(ctx) {
        context = ctx;
        publish();
      },
      onBars() {
        publish();
      },
      onViewport() {},
      setInputs() {
        publish();
      },
      suspend() {},
      resume() {
        publish();
      },
      stop() {
        if (context) context = null;
      },
    }),
  });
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
  noteFrame(args.nowMs);

  const { analysis, flags: view } = read(args.data);
  if (!analysis || analysis.last <= 0) return;

  const yOf = (price: number) => {
    const y = args.coords.priceToY(price, args.scale, args.bounds);
    return height <= args.bounds.height + 2 ? y - args.bounds.top : y;
  };

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.lineWidth = 1;

  if (view.zones) {
    for (const zone of analysis.zones) {
      const y1 = yOf(zone.high);
      const y2 = yOf(zone.low);
      const top = Math.min(y1, y2);
      const h = Math.abs(y2 - y1);
      ctx.fillStyle = zone.kind === 'demand' ? 'rgba(61, 220, 151, 0.14)' : 'rgba(255, 92, 116, 0.14)';
      ctx.strokeStyle = zone.kind === 'demand' ? 'rgba(61, 220, 151, 0.85)' : 'rgba(255, 92, 116, 0.85)';
      ctx.fillRect(0, top, width, h);
      ctx.strokeRect(0.5, top + 0.5, width - 1, Math.max(1, h));
      ctx.fillStyle = '#e8eef7';
      ctx.textAlign = 'right';
      ctx.fillText(`STR ${zone.strength} · FAT ${(zone.fatigue * 100).toFixed(0)}%`, width - 8, top + 12);
    }
  }

  if (view.fvg) {
    for (const gap of analysis.gaps) {
      const x = args.coords.timeToX(gap.time);
      const y1 = yOf(gap.top);
      const y2 = yOf(gap.bottom);
      ctx.fillStyle = gap.side === 'bull' ? 'rgba(121, 210, 255, 0.16)' : 'rgba(228, 177, 90, 0.16)';
      ctx.fillRect(x, Math.min(y1, y2), Math.max(8, width - x), Math.abs(y2 - y1));
    }
  }

  if (view.structure) {
    for (const mark of analysis.marks) {
      const x = args.coords.timeToX(mark.time);
      const y = yOf(mark.price);
      ctx.fillStyle = mark.side === 'bull' ? '#3ddc97' : '#ff5c74';
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.fillText(mark.kind, x + 6, y - 4);
    }
  }

  if (view.walls) {
    hline(ctx, yOf(analysis.callWall), width, '#ff5c74', 'Call wall');
    hline(ctx, yOf(analysis.putWall), width, '#3ddc97', 'Put wall');
    hline(ctx, yOf(analysis.gammaFlip), width, '#e4b15a', analysis.gammaFlipConfirmed ? 'Gamma flip' : 'Gamma flip · crossing not confirmed');
  }

  if (view.expectedMove && analysis.expectedMove > 0) {
    hline(ctx, yOf(analysis.last + analysis.expectedMove), width, 'rgba(121, 210, 255, 0.9)', 'EM +');
    hline(ctx, yOf(analysis.last - analysis.expectedMove), width, 'rgba(121, 210, 255, 0.9)', 'EM −');
  }

  if (view.stress) {
    const pulse = (Math.sin(args.nowMs / 260) + 1) / 2;
    ctx.strokeStyle = `rgba(228, 177, 90, ${0.15 + pulse * 0.35})`;
    for (let i = 0; i < 48; i++) {
      const y = ((i * 37 + args.nowMs / 18) % Math.max(height, 1));
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y + 8);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function hline(ctx: CanvasRenderingContext2D, y: number, width: number, color: string, label: string): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(width, y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.fillText(label, 8, y - 4);
  ctx.restore();
}

function noteFrame(now: number): void {
  frames += 1;
  if (!frameStamp) frameStamp = now;
  if (now - frameStamp >= 500) {
    fps = Math.round((frames * 1000) / (now - frameStamp));
    frames = 0;
    frameStamp = now;
  }
}
