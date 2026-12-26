
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Connect, ViteDevServer } from 'vite';
import { ownerLuxAlgoLibrary } from './luxalgoLibrary';

function endpoint() {
  let handler: Connect.NextHandleFunction | undefined;
  const hook = ownerLuxAlgoLibrary().configureServer;
  if (typeof hook !== 'function') throw new Error('Library middleware unavailable');
  hook.call({} as never, { middlewares: { use(fn: Connect.NextHandleFunction) { handler = fn; } } } as ViteDevServer);
  if (!handler) throw new Error('Library middleware was not installed');
  const run = handler;
  return async (url: string, headers = {}, method = 'GET') => {
    const response = new EventEmitter() as EventEmitter & {
      statusCode: number; body: unknown; writeHead(status: number): void; end(text: string): void;
    };
    response.writeHead = status => { response.statusCode = status; };
    response.end = text => { response.body = JSON.parse(text); };
    await run({ url, method, headers: { host: '127.0.0.1:5173', ...headers } } as never,
      response as never, () => { throw new Error('Request escaped the Library middleware'); });
    return { status: response.statusCode, body: response.body };
  };
}

function remote(payload: unknown) {
  const data = { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(payload) }] } };
  const fetcher = vi.fn<(url: string, options: RequestInit) => Promise<Response>>(async () =>
    new Response('event: message\ndata: ' + JSON.stringify(data) + '\n\n',
      { headers: { 'content-type': 'text/event-stream' } }));
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

afterEach(() => vi.unstubAllGlobals());

describe('local LuxAlgo Library gateway', () => {
  it('sends only a bounded public catalog query to the documented endpoint', async () => {
    const tools = remote({
      total: 1,
      indicators: [{ slug: 'squeeze-index', name: 'Squeeze Index', family: 'volatility', secret: 'must stay upstream' }],
    });
    const request = endpoint();
    const result = await request('/ceres/library?action=list&q=squeeze&page=2',
      { cookie: 'owner-session=private', authorization: 'Bearer local-only' });
    expect(result).toEqual({ status: 200, body: {
      total: 1, results: [{ slug: 'squeeze-index', name: 'Squeeze Index', family: 'volatility', reviewed: true }],
    } });
    const [url, options] = tools.mock.calls[0]!;
    expect(url).toBe('https://mcp.luxalgo.com/mcp');
    expect(new Headers(options.headers).has('cookie')).toBe(false);
    expect(new Headers(options.headers).has('authorization')).toBe(false);
    expect(JSON.parse(String(options.body)).params).toEqual({
      name: 'library_list_indicators', arguments: { text: 'squeeze', page: 2, page_size: 12 },
    });
  });

  it('rejects remote origins, non-GET requests and unreviewed sources before contacting LuxAlgo', async () => {
    const tools = remote({});
    const request = endpoint();
    expect((await request('/ceres/library?action=list', { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await request('/ceres/library?action=list', {}, 'POST')).status).toBe(403);
    expect((await request('/ceres/library?action=list&page=100')).status).toBe(400);
    expect((await request('/ceres/library?action=source&slug=supertrend')).status).toBe(409);
    expect(tools).not.toHaveBeenCalled();
  });

  it.each([true, false])('withholds changed or incomplete script bytes (complete=%s)', async complete => {
    remote({ slug: 'squeeze-index', complete, source: 'synthetic-modified-source' });
    const result = await endpoint()('/ceres/library?action=source&slug=squeeze-index');
    expect(result).toEqual({ status: 409, body: { error: 'The published source is incomplete or changed since verification.' } });
  });
});
