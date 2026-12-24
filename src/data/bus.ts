import type { TapeItem } from './tape';

/**
 * In-process event bus. Stage 2 emits only local mock events.
 * Phase 2 WebSocket adapters should publish here and nowhere else —
 * rails subscribe to the bus, they do not open sockets.
 */
export interface BusMap {
  'feed:tick': { symbol: string; price: number; time: number };
  'tape:item': TapeItem;
  'symbol:selected': { symbol: string; source: string };
  'journal:updated': { open: number };
}

type Handler<K extends keyof BusMap> = (payload: BusMap[K]) => void;

class EventBus {
  private readonly handlers = new Map<string, Set<Handler<keyof BusMap>>>();

  on<K extends keyof BusMap>(type: K, handler: Handler<K>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler as Handler<keyof BusMap>);
    return () => set!.delete(handler as Handler<keyof BusMap>);
  }

  emit<K extends keyof BusMap>(type: K, payload: BusMap[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const handler of set) (handler as Handler<K>)(payload);
  }
}

export const bus = new EventBus();
