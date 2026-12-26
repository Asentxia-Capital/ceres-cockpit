import type { WidgetContext } from '@luxalgo/vela/plugin';
import type { Vela } from '@luxalgo/vela';
import './libraryBrowser.css';

const PAGE_SIZE = 12;
const PINE_CHARTS = new WeakSet<Vela>();
const THUMBNAIL_HOST = 'luxalgo-production.s3.amazonaws.com';

type Entry = {
  slug: string; name: string; family: string; description: string;
  image_url?: string; date_displayed?: string; reviewed?: boolean;
};
type Detail = {
  author?: string; concepts?: { name: string }[];
  code?: { available?: boolean }; image_url?: string; reviewed?: boolean;
};

async function readLibrary<T>(params: Record<string, string>, signal: AbortSignal): Promise<T> {
  const response = await fetch('/ceres/library?' + new URLSearchParams(params), { signal, cache: 'no-store' });
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Library is unavailable in this session.');
  const result = await response.json();
  if (!response.ok) throw new Error(typeof result.error === 'string' ? result.error : 'Library request failed.');
  return result as T;
}

function preview(document: Document, url: unknown, eager = false) {
  const figure = document.createElement('div');
  figure.className = 'lux-preview';
  figure.textContent = 'Preview unavailable';
  try {
    const source = new URL(typeof url === 'string' ? url : '');
    if (source.protocol !== 'https:' || source.host !== THUMBNAIL_HOST || source.username || source.password ||
        !/^\/library\/[a-z0-9/_-]+\.(png|webp|jpe?g)$/i.test(source.pathname) || source.search || source.hash) return figure;
    const img = document.createElement('img');
    img.alt = '';
    img.loading = eager ? 'eager' : 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.src = source.href;
    img.addEventListener('error', () => { figure.textContent = 'Preview unavailable'; }, { once: true });
    figure.replaceChildren(img);
  } catch { /* No upstream image. */ }
  return figure;
}

function validEntry(entry: Entry) {
  return entry && typeof entry.slug === 'string' && /^[a-z0-9][a-z0-9-]{0,99}$/.test(entry.slug) &&
    typeof entry.name === 'string' && typeof entry.family === 'string' && typeof entry.description === 'string';
}

export function mountLuxAlgoLibrary(root: HTMLElement, context: WidgetContext, onAdded: () => void) {
  const { chart, symbol, timeframe } = context;
  const document = root.ownerDocument;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') => {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = className;
    return node;
  };
  const button = (text: string, click: () => void) => {
    const node = el('button', text, 'lux-button');
    node.type = 'button';
    node.addEventListener('click', click);
    return node;
  };
  const label = (family: string) => family.replace(/-/g, ' ');
  const currentScope = () => !lifetime.signal.aborted && context.chart === chart && context.symbol === symbol && context.timeframe === timeframe;
  const lifetime = new AbortController();
  let searchRequest: AbortController | undefined;
  let detailRequest: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let selected: Entry | undefined;
  let page = 0;
  let adding = false;

  const search = el('input');
  search.type = 'search';
  search.placeholder = 'Search the LuxAlgo Library';
  search.setAttribute('aria-label', search.placeholder);
  search.maxLength = 80;
  const quick = el('div', '', 'lux-quick');
  quick.append(el('span', 'Try'));
  for (const title of ['Evasive SuperTrend', 'Opening Range', 'Liquidity Sweeps']) {
    quick.append(button(title, () => { search.value = title; page = 0; void load(); }));
  }
  const status = el('p', '', 'lux-status');
  status.setAttribute('role', 'status');
  const grid = el('div', '', 'lux-grid');
  grid.setAttribute('aria-label', 'LuxAlgo indicator previews');
  const detail = el('aside', '', 'lux-detail');
  let mobileReturnFocus: HTMLElement | undefined;
  const back = button('Back to results', () => {
    root.classList.remove('lux-library--detail');
    mobileReturnFocus?.focus();
  });
  back.classList.add('lux-back');
  detail.setAttribute('aria-label', 'LuxAlgo indicator details');
  const results = el('div', '', 'lux-results');
  const browse = el('div', '', 'lux-browse');
  const pager = el('div', '', 'lux-pager');
  const count = el('span');
  const previous = button('Previous', () => { page--; void load(); });
  const next = button('Next', () => { page++; void load(); });
  pager.append(previous, count, next);
  results.append(status, grid, pager);
  browse.append(results, detail);
  root.append(search, quick, browse);

  function drawDetail(entry: Entry, more?: Detail, error?: string) {
    const heading = el('h3', entry.name);
    heading.tabIndex = -1;
    const content = el('div', '', 'lux-detail-copy');
    content.append(
      back,
      el('p', 'LuxAlgo Library / ' + label(entry.family), 'lux-meta'),
      heading,
      preview(document, more?.image_url ?? entry.image_url, true),
      el('p', entry.description),
    );
    if (more?.author && typeof more.author === 'string') content.append(el('p', 'Published by ' + more.author, 'lux-meta'));
    if (Array.isArray(more?.concepts)) {
      const topics = more.concepts.filter(item => typeof item?.name === 'string').slice(0, 5).map(item => item.name);
      if (topics.length) content.append(el('p', topics.join(' · '), 'lux-meta'));
    }
    const id = 'ceres-library:' + entry.slug;
    const onChart = chart.indicators().some(item => item.id === id);
    const ready = Boolean(chart.getVisibleRange());
    const reviewed = entry.reviewed === true && more?.reviewed === true && more.code?.available === true;
    const note = error ?? (!more ? 'Loading study details…' : reviewed
      ? (ready ? 'Runs locally on price candles. Separate from verified CERES levels.' : 'Wait for the chart to load candles.')
      : 'Browse on LuxAlgo. Local execution has not been verified.');
    const message = el('p', note, 'lux-note');
    message.setAttribute('role', 'status');
    const actions = el('div', '', 'lux-actions');
    const add = button(onChart ? 'On chart' : 'Add to chart', () => void addStudy());
    add.disabled = !reviewed || !ready || onChart || adding;
    add.classList.add('lux-add');
    const source = el('a', 'View on LuxAlgo');
    source.href = 'https://www.luxalgo.com/library/indicator/' + encodeURIComponent(entry.slug) + '/';
    source.target = '_blank';
    source.rel = 'noreferrer noopener';
    actions.append(add, source);
    const footer = el('div', '', 'lux-detail-footer');
    footer.append(message, actions);
    detail.replaceChildren(content, footer);

    async function addStudy() {
      if (!reviewed || adding || !currentScope() || !chart.getVisibleRange()) return;
      adding = true;
      add.disabled = true;
      message.textContent = 'Loading and running the published script…';
      try {
        const { script } = await readLibrary<{ script: string }>({ action: 'source', slug: entry.slug }, lifetime.signal);
        if (!currentScope() || selected !== entry) return;
        if (!PINE_CHARTS.has(chart)) {
          const { PineWorkerEngine } = await import('@luxalgo/vela-pinets');
          if (!currentScope() || selected !== entry) return;
          chart.registerEngine('pine', new PineWorkerEngine());
          PINE_CHARTS.add(chart);
        }
        const result = await chart.runIndicator(script, { id, language: 'pine' });
        if (!currentScope() || selected !== entry) { result.handle?.remove(); return; }
        if (!result.ok || !result.handle) throw new Error('This study could not run on the current chart.');
        context.toast(entry.name + ' added', 'success');
        onAdded();
      } catch (error) {
        if (currentScope()) message.textContent = error instanceof Error ? error.message : 'This study could not be added.';
      } finally {
        adding = false;
        if (currentScope()) {
          add.disabled = false;
          if (selected && selected !== entry) void select(selected);
        }
      }
    }
  }

  async function select(entry: Entry) {
    selected = entry;
    for (const card of grid.querySelectorAll('button[data-study]')) {
      card.setAttribute('aria-pressed', String((card as HTMLButtonElement).dataset.study === entry.slug));
    }
    detailRequest?.abort();
    const request = new AbortController();
    detailRequest = request;
    drawDetail(entry);
    try {
      const more = await readLibrary<Detail>({ action: 'detail', slug: entry.slug },
        AbortSignal.any([request.signal, lifetime.signal]));
      if (!request.signal.aborted && currentScope() && selected === entry) drawDetail(entry, more);
    } catch {
      if (!request.signal.aborted && currentScope() && selected === entry) drawDetail(entry, undefined, 'Study details are temporarily unavailable.');
    }
  }

  async function load() {
    clearTimeout(timer);
    searchRequest?.abort();
    detailRequest?.abort();
    selected = undefined;
    root.classList.remove('lux-library--detail');
    const request = new AbortController();
    searchRequest = request;
    grid.replaceChildren();
    detail.textContent = 'Select an indicator to view its details.';
    status.textContent = 'Loading LuxAlgo Library…';
    previous.disabled = next.disabled = true;
    count.textContent = '';
    try {
      const result = await readLibrary<{ results: Entry[]; total: number }>({
        action: 'list', page: String(page), q: search.value.trim(),
      }, AbortSignal.any([request.signal, lifetime.signal]));
      if (request.signal.aborted || !currentScope()) return;
      const items = result.results.filter(validEntry);
      const total = result.total;
      previous.disabled = page === 0;
      next.disabled = (page + 1) * PAGE_SIZE >= total;
      count.textContent = total > 0 ? String(page + 1) + ' / ' + Math.ceil(total / PAGE_SIZE) : '';
      status.textContent = items.length ? total + (total === 1 ? ' published study' : ' published studies') : 'No matching indicators.';
      for (const [index, entry] of items.entries()) {
        const card = button('', () => {
          mobileReturnFocus = card;
          if (document.defaultView?.matchMedia('(max-width: 680px)').matches) {
            root.classList.add('lux-library--detail');
            void select(entry);
            back.focus();
          } else void select(entry);
        });
        card.classList.add('lux-card');
        card.dataset.study = entry.slug;
        card.setAttribute('aria-label', entry.name);
        card.setAttribute('aria-pressed', 'false');
        card.append(preview(document, entry.image_url, index < 4), el('strong', entry.name),
          el('small', label(entry.family) + (entry.reviewed ? ' · Ready to add' : '')));
        grid.append(card);
      }
      if (items[0]) void select(items[0]);
    } catch (error) {
      if (!request.signal.aborted && currentScope()) {
        status.textContent = error instanceof Error ? error.message : 'LuxAlgo Library is unavailable.';
        previous.disabled = page === 0;
      }
    }
  }
  search.addEventListener('input', () => {
    clearTimeout(timer);
    searchRequest?.abort();
    detailRequest?.abort();
    page = 0;
    selected = undefined;
    detail.textContent = 'Searching LuxAlgo Library…';
    timer = setTimeout(() => void load(), 280);
  });
  const stop = chart.on('market:changed', () => {
    lifetime.abort();
    clearTimeout(timer);
    root.replaceChildren(el('p', 'The chart changed. Reopen Indicators to use this market.'));
  });
  void load();
  return () => {
    stop();
    lifetime.abort();
    clearTimeout(timer);
  };
}
