import { createHash } from 'node:crypto';
import type { Plugin, Connect } from 'vite';

const ENDPOINT = 'https://mcp.luxalgo.com/mcp';
const LOCAL_PATH = '/ceres/library';
const MAX_REPLY = 512_000;
// Full published sources tested with the pinned worker on CERES OHLC.
// A vendor revision must pass the same review before it can run.
const REVIEWED = new Map([
  ['opening-range-with-breakouts-targets', 'fdaf6f004095e66c8c40056dd9a7082b343ae9a571ed475057dba22fe6e67670'],
  ['evasive-supertrend', '20f368a9459d9a0d07e935b09398f0d85f1c4a73c990fd02b9ca0ec4fd45fa6b'],
  ['liquidity-sweeps', 'c81921370a81425ebb419ab6b62090f317d9b49a882121ae0af0081da8c9b542'],
  ['squeeze-index', '1c8b1ac225d02fab0fa22476729fc5e39163f67bcaf36fdfa1032efbe2a2c1cc'],
]);

async function callLibrary(name: string, args: Record<string, unknown>, signal: AbortSignal) {
  const response = await fetch(ENDPOINT, {
    method: 'POST', redirect: 'error', signal,
    headers: {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      'MCP-Protocol-Version': '2025-03-26',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  if (!response.ok || !response.body) throw new Error('Library unavailable');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_REPLY) throw new Error('Library response too large');
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
  }
  const json = response.headers.get('content-type')?.includes('text/event-stream')
    ? text.split(/\r?\n/).find(line => line.startsWith('data: '))?.slice(6)
    : text;
  const rpc = JSON.parse(json ?? '') as { id?: number; result?: { isError?: boolean; content?: { type: string; text?: string }[] } };
  const result = rpc.result;
  const item = result?.content?.find(block => block.type === 'text');
  if (rpc.id !== 1 || result?.isError || !item?.text) throw new Error('Library response unavailable');
  return JSON.parse(item.text) as Record<string, unknown>;
}

const serve: Connect.NextHandleFunction = async (request, response, next) => {
  if (!request.url?.startsWith(LOCAL_PATH)) { next(); return; }
  const url = new URL(request.url, 'http://127.0.0.1');
  if (url.pathname !== LOCAL_PATH) { next(); return; }
  const send = (status: number, body: unknown) => {
    if (response.destroyed) return;
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    response.end(JSON.stringify(body));
  };
  const site = request.headers['sec-fetch-site'];
  if (request.method !== 'GET' || !/^127\.0\.0\.1(?::\d+)?$/.test(request.headers.host ?? '') ||
      (site !== undefined && site !== 'same-origin')) {
    send(403, { error: 'Local owner access only.' });
    return;
  }
  const query = url.searchParams;
  const action = query.get('action');
  const slug = query.get('slug') ?? '';
  const term = query.get('q')?.trim() ?? '';
  const page = Number(query.get('page') ?? 0);
  if ((action === 'list' && (!Number.isInteger(page) || page < 0 || page > 99 || term.length > 80)) ||
      (action !== 'list' && (!['detail', 'source'].includes(action ?? '') || !/^[a-z0-9][a-z0-9-]{0,99}$/.test(slug)))) {
    send(400, { error: 'Invalid Library selection.' });
    return;
  }
  if (action === 'source' && !REVIEWED.has(slug)) {
    send(409, { error: 'This study is available to browse. Local execution has not been verified.' });
    return;
  }
  const controller = new AbortController();
  const cancel = () => controller.abort();
  response.once('close', cancel);
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(9000)]);
  try {
    if (action === 'list') {
      const result = await callLibrary('library_list_indicators', { page, page_size: 12, ...(term ? { text: term } : {}) }, signal);
      if (!Array.isArray(result.indicators) || typeof result.total !== 'number') throw new Error('Library list unavailable');
      send(200, { results: result.indicators.map(({ slug, name, family, image_url, description, date_displayed }) => ({
        slug, name, family, image_url, description, date_displayed, reviewed: REVIEWED.has(slug),
      })), total: result.total });
    } else if (action === 'detail') {
      const result = await callLibrary('library_get_indicator', { slug }, signal);
      if (result.slug !== slug) throw new Error('Invalid Library detail');
      const { author, concepts, code, image_url } = result;
      send(200, { author, concepts, code, image_url, reviewed: REVIEWED.has(slug) });
    } else {
      const result = await callLibrary('library_get_source_code', { slug }, signal);
      const script = typeof result.source === 'string' ? result.source.replace(/\r\n/g, '\n') : '';
      const digest = createHash('sha256').update(script, 'utf8').digest('hex');
      if (result.slug !== slug || result.complete !== true || REVIEWED.get(slug) !== digest) {
        send(409, { error: 'The published source is incomplete or changed since verification.' });
      } else {
        send(200, { script });
      }
    }
  } catch {
    send(502, { error: 'LuxAlgo Library is unreachable. Native studies are still available.' });
  } finally {
    response.off('close', cancel);
  }
};

export function ownerLuxAlgoLibrary(): Plugin {
  return {
    name: 'ceres-owner-luxalgo-library',
    configureServer(server) { server.middlewares.use(serve); },
    configurePreviewServer(server) { server.middlewares.use(serve); },
  };
}
