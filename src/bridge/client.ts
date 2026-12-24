import { parseBridgeJson, parseHealth, parseLadder, parsePlan, parseState } from './parse';
import { parseSpxBarsResponse, parseViewEnvelope, type SpxBarsResponseV2, type ViewEnvelopeV2 } from './v2';
import type { HealthResponse, SpxStateFrame, SpxwLadderResponse, SpxwPlanResponse } from './types';

export interface SocketHandlers {
  onOpen: () => void;
  onMessage: (body: unknown) => void;
  onClose: () => void;
}

export type TransportGetResult =
  | { ok: true; status?: number; body: unknown }
  | { ok: false; status?: number | null; body?: unknown; unreachable: boolean };

export interface BridgeTransport {
  get(path: string): Promise<TransportGetResult>;
  openSocket(path: string, handlers: SocketHandlers): { close: () => void };
}

export type V2ViewResult =
  | { kind: 'envelope'; envelope: ViewEnvelopeV2; status: number }
  | { kind: 'auth-required' };

export type SpxBarsV2Result =
  | { kind: 'bars'; response: SpxBarsResponseV2; status: number }
  | { kind: 'auth-required' };

export class BridgeClient {
  constructor(private readonly transport: BridgeTransport) {}

  health(): Promise<HealthResponse | null> {
    return this.read('/v1/health', parseHealth);
  }

  state(): Promise<SpxStateFrame | null> {
    return this.read('/v1/spx/state', parseState);
  }

  ladder(): Promise<SpxwLadderResponse | null> {
    return this.read('/v1/spxw/ladder', parseLadder);
  }

  plan(): Promise<SpxwPlanResponse | null> {
    return this.read('/v1/spxw/plan', parsePlan);
  }

  stream(handlers: SocketHandlers): { close: () => void } {
    return this.transport.openSocket('/v1/stream', handlers);
  }

  async viewV2(): Promise<V2ViewResult> {
    const response = await this.transport.get('/v2/view');
    if (!response.ok) {
      if (response.status === 403) {
        return { kind: 'auth-required' };
      }
      if (response.status === 503 && response.body != null) {
        const envelope = parseViewEnvelope(response.body);
        if (envelope) return { kind: 'envelope', envelope, status: 503 };
      }
      throw new Error(response.unreachable ? 'bridge-unreachable' : 'invalid-payload');
    }
    const envelope = parseViewEnvelope(response.body);
    if (!envelope) throw new Error('invalid-payload');
    return { kind: 'envelope', envelope, status: response.status ?? 200 };
  }

  async spxBarsV2(): Promise<SpxBarsV2Result> {
    const response = await this.transport.get('/v2/spx/bars');
    if (!response.ok) {
      if (response.status === 403) {
        return { kind: 'auth-required' };
      }
      if (response.status === 503 && response.body != null) {
        const parsed = parseSpxBarsResponse(response.body);
        if (parsed) return { kind: 'bars', response: parsed, status: 503 };
      }
      throw new Error(response.unreachable ? 'bridge-unreachable' : 'invalid-payload');
    }
    const parsed = parseSpxBarsResponse(response.body);
    if (!parsed) throw new Error('invalid-payload');
    return { kind: 'bars', response: parsed, status: response.status ?? 200 };
  }

  streamV2(
    params: { epoch?: string | null; lastRevision?: string | null },
    handlers: SocketHandlers,
  ): { close: () => void } {
    const search = new URLSearchParams();
    if (params.epoch && params.lastRevision != null) {
      search.set('epoch', params.epoch);
      search.set('last_revision', params.lastRevision);
    }
    const qs = search.toString();
    return this.transport.openSocket(qs ? `/v2/stream?${qs}` : '/v2/stream', handlers);
  }

  private async read<T>(path: string, parse: (body: unknown) => T | null): Promise<T | null> {
    const response = await this.transport.get(path);
    if (!response.ok) throw new Error('bridge-unreachable');
    const parsed = parse(response.body);
    if (parsed == null && response.body != null && path !== '/v1/spx/state') {
      throw new Error('invalid-payload');
    }
    if (path === '/v1/spx/state' && response.body != null && parsed == null) {
      throw new Error('invalid-payload');
    }
    return parsed;
  }
}

export function browserTransport(): BridgeTransport {
  return {
    async get(path) {
      try {
        const response = await fetch(path, { credentials: 'same-origin' });
        const text = await response.text();
        let body: unknown = null;
        if (text) {
          try {
            body = parseBridgeJson(text);
          } catch {
            body = null;
          }
        }
        if (!response.ok) {
          return {
            ok: false,
            status: response.status,
            body,
            unreachable: response.status >= 500 && response.status !== 503,
          };
        }
        return { ok: true, status: response.status, body };
      } catch {
        return { ok: false, status: null, unreachable: true };
      }
    },
    openSocket(path, handlers) {
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(`${proto}//${location.host}${path}`);
      socket.addEventListener('open', () => handlers.onOpen());
      socket.addEventListener('message', (event) => {
        const text = typeof event.data === 'string' ? event.data : '';
        try {
          handlers.onMessage(parseBridgeJson(text));
        } catch {
          handlers.onClose();
        }
      });
      socket.addEventListener('close', () => handlers.onClose());
      socket.addEventListener('error', () => handlers.onClose());
      return {
        close() {
          socket.close();
        },
      };
    },
  };
}
