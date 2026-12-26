import { registerWidgetAction, type WidgetContext } from '@luxalgo/vela/plugin';
import { createTabs, Dialog } from '@luxalgo/vela/ui';
import { mountLuxAlgoLibrary } from './libraryBrowser';

// Data dependencies audited against the locked Vela registry. Native support
// alone is insufficient: Vela 0.11.2 reports Volume as supported with OHLC only.
const PRICE_STUDIES = new Set([
  'sma', 'ema', 'rma', 'zlema', 'vidya', 'lsma', 'linear-regression-slope',
  'ma-cross', 'ema-cross', 'ma-with-ema-cross', 'moving-average-double', 'moving-average-triple',
  'moving-average-multiple', 'guppy-multiple-moving-average',
  'bollinger-bands', 'percent-b', 'bandwidth', 'keltner-channels', 'donchian-channels',
  'moving-average-channel', 'standard-error-bands', 'volatility-index', 'chandelier-exit',
  'chande-kroll-stop', 'supertrend', 'williams-alligator', 'gator-oscillator',
  'rsi', 'stochastic', 'stochastic-rsi', 'macd', 'ppo', 'awesome-oscillator',
  'accelerator-oscillator', 'commodity-channel-index', 'williams-percent-r', 'chande-momentum-oscillator',
  'connors-rsi', 'fisher-transform', 'trix', 'true-strength-index', 'smi-ergodic', 'schaff-trend-cycle',
  'know-sure-thing', 'coppock-curve', 'detrended-price-oscillator', 'rate-of-change', 'ultimate-oscillator',
  'relative-vigor-index', 'relative-volatility-index', 'balance-of-power', 'elder-ray', 'ttm-squeeze',
  'momentum', 'accumulative-swing-index', 'rank-correlation-index', 'majority-rule', 'advance-decline',
  'aroon', 'average-directional-index', 'vortex-indicator', 'trend-strength-index', 'chop-zone',
  'average-true-range', 'historical-volatility', 'volatility-ohlc', 'volatility-close-to-close',
  'volatility-zero-trend', 'chaikin-volatility', 'mass-index', 'standard-deviation', 'standard-error',
  'ulcer-index', 'choppiness-index', 'parabolic-sar', 'zigzag', 'williams-fractal', 'ichimoku-cloud',
  'median-price', 'typical-price', 'average-price',
]);

const VOLUME_STUDIES = new Set([
  'volume', 'vpvr', 'vwap', 'on-balance-volume', 'net-volume', 'accumulation-distribution',
  'chaikin-money-flow', 'chaikin-oscillator', 'ease-of-movement', 'force-index',
  'klinger-oscillator', 'money-flow-index', 'negative-volume-index', 'positive-volume-index',
  'price-volume-trend', 'volume-oscillator', 'pvo', 'volume-flow-indicator', 'intraday-intensity',
  'moving-average', 'ma-envelope',
]);

export function ownerStudyUnavailable(type: string, supported: boolean, beta = false): string | null {
  if (VOLUME_STUDIES.has(type)) return 'Requires volume or offers volume-weighted settings.';
  if (!PRICE_STUDIES.has(type) || beta) return 'Inputs or renderer behavior unverified for this feed.';
  return supported ? null : 'Unavailable for the selected chart.';
}

const FAMILIES = ['All studies', 'Favorites', 'Trend', 'Momentum', 'Volatility', 'Structure', 'Volume', 'Other'] as const;
type Family = typeof FAMILIES[number];
const FAVORITES_KEY = 'ceres.indicator-favorites';
const DESCRIPTIONS: Record<string, string> = {
  'rsi': 'Measures the balance of recent gains and losses on a 0–100 scale.',
  'macd': 'Compares fast and slow exponential averages and plots their difference against a signal line.',
  'bollinger-bands': 'Plots a moving average with bands based on recent standard deviation.',
  'ema': 'Smooths price with greater weight on recent candles.',
  'sma': 'Averages prices over a fixed number of candles with equal weight.',
};

function familyOf(type: string): Family {
  if (VOLUME_STUDIES.has(type) && !/^(moving-average|ma-envelope)$/.test(type)) return 'Volume';
  if (/pivot|zigzag|fractal|chandelier|kroll|donchian|52-week/.test(type)) return 'Structure';
  if (/bollinger|percent-b|bandwidth|keltner|volatility|true-range|error|deviation|choppiness|mass-index|ulcer|squeeze/.test(type)) return 'Volatility';
  if (/average|^ema|^sma|^rma|^zlema|^lsma|^ma-|guppy|supertrend|alligator|ichimoku|directional|aroon|trend-strength|^vidya|sar|vortex/.test(type)) return 'Trend';
  if (PRICE_STUDIES.has(type) && !type.endsWith('-price')) return 'Momentum';
  return 'Other';
}

function preview(document: Document, type: string) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 160 56');
  svg.setAttribute('aria-hidden', 'true');
  const seed = [...type].reduce((sum, character) => sum + character.charCodeAt(0), 0);
  const anchors = Array.from({ length: 19 }, (_, i) => {
    const wave = Math.sin((i + seed % 7) * .59) * 8 + Math.cos(i * 1.16) * 4;
    return [8 + i * 8, 41 - i * .95 + wave];
  });
  for (const [x, y] of anchors) {
    const stick = document.createElementNS(ns, 'line');
    stick.setAttribute('x1', String(x));
    stick.setAttribute('x2', String(x));
    stick.setAttribute('y1', String(y - 3));
    stick.setAttribute('y2', String(y + 3));
    stick.setAttribute('class', 'owner-study-tick');
    svg.append(stick);
  }
  const trace = document.createElementNS(ns, 'polyline');
  trace.setAttribute('points', anchors.map(([x, y], index) => `${x},${(y + Math.sin(index * .6) * 5 - 3).toFixed(1)}`).join(' '));
  trace.setAttribute('class', 'owner-study-trace');
  svg.append(trace);
  return svg;
}

function getFavorites(): Set<string> {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? '[]');
    return new Set(Array.isArray(data) ? data.filter((value): value is string => typeof value === 'string').slice(0, 150) : []);
  } catch { return new Set(); }
}

export function installOwnerStudies() {
  let dialog: Dialog | undefined;
  let disposeDialog: (() => void) | undefined;
  const unregister = registerWidgetAction({
    id: 'indicators', target: 'topbar', align: 'left', label: 'Indicators', icon: 'indicators',
    run(context) { void open(context); },
  });

  async function open(context: WidgetContext) {
    disposeDialog?.();
    const { chart, symbol, timeframe, host } = context;
    const document = host.ownerDocument;
    const button = (label: string, action: () => void) => {
      const element = document.createElement('button');
      element.type = 'button';
      element.textContent = label;
      element.addEventListener('click', action);
      return element;
    };
    const search = document.createElement('input');
    search.type = 'search';
    search.placeholder = 'Search native studies';
    search.setAttribute('aria-label', 'Search native studies');
    const families = document.createElement('nav');
    families.className = 'owner-study-families';
    families.setAttribute('aria-label', 'Study categories');
    const grid = document.createElement('div');
    grid.className = 'owner-study-grid';
    grid.setAttribute('aria-label', 'Study previews');
    const detail = document.createElement('aside');
    detail.className = 'owner-study-detail';
    detail.setAttribute('aria-label', 'Selected indicator');
    const body = document.createElement('div');
    body.className = 'owner-study-browse';
    body.append(grid, detail);
    const description = document.createElement('p');
    description.className = 'hint';
    description.textContent = 'Loading native studies…';
    description.setAttribute('role', 'status');
    const native = document.createElement('section');
    const library = document.createElement('section');
    native.append(search, families, description, body);
    let disposeLibrary: (() => void) | undefined;
    const tabs = createTabs({
      items: [{ value: 'native', label: 'Vela studies' }, { value: 'library', label: 'LuxAlgo Library' }],
      variant: 'line',
      onValueChange(value) {
        if (value === 'library' && !disposeLibrary) {
          disposeLibrary = mountLuxAlgoLibrary(library, context, () => current.hide());
        }
      },
    });
    tabs.panel('native', native);
    tabs.panel('library', library);
    const current = new Dialog({
      title: 'Indicators', host, className: 'owner-study-dialog', closeOnInteractOutside: true,
      initialFocusEl: () => search,
      onOpenChange(open) { if (!open && dialog === current) disposeDialog?.(); },
      content(content) { content.append(tabs.el, native, library); },
    });
    dialog = current;
    disposeDialog = () => {
      disposeDialog = undefined;
      dialog = undefined;
      disposeLibrary?.();
      tabs.destroy();
      current.destroy();
    };
    current.show();
    try {
      const studies = await chart.availableNativeIndicators();
      if (dialog !== current) return;
      const rows = studies.map(study => ({ ...study, family: familyOf(study.type), reason: ownerStudyUnavailable(study.type, study.supported, study.beta) }))
        .sort((a, b) => Number(Boolean(a.reason)) - Number(Boolean(b.reason)) || a.title.localeCompare(b.title));
      const favorites = getFavorites();
      let family: Family = 'All studies';
      let selected: typeof rows[number] | undefined;
      let limit = 24;
      const categoryButtons: HTMLButtonElement[] = [];

      const updateDetail = () => {
        detail.replaceChildren();
        const row = selected;
        if (!row) { detail.textContent = 'Select a study to see its details.'; return; }
        const title = document.createElement('h3');
        title.textContent = row.title;
        const caption = document.createElement('small');
        caption.textContent = 'Illustrative preview';
        const info = document.createElement('p');
        info.textContent = DESCRIPTIONS[row.type] ?? `${row.family} study from Vela’s installed library.`;
        const status = document.createElement('p');
        status.className = 'hint';
        status.textContent = row.reason ?? `${row.present ? 'On chart' : 'Available'} · ${symbol.split(':').at(-1)} chart`;
        const add = button(row.present && !row.multiInstance ? 'Already on chart' : 'Add to chart', () => {
          if (row.reason || context.chart !== chart || context.symbol !== symbol || context.timeframe !== timeframe) {
            current.hide();
            return;
          }
          try {
            context.addNativeIndicator(row.type);
            current.hide();
          } catch { context.toast('Vela could not add that study.', 'error'); }
        });
        add.disabled = Boolean(row.reason) || (row.present && !row.multiInstance);
        const favorite = button(favorites.has(row.type) ? 'Remove favorite' : 'Favorite', () => {
          if (favorites.has(row.type)) favorites.delete(row.type);
          else favorites.add(row.type);
          try { localStorage.setItem(FAVORITES_KEY, JSON.stringify([...favorites])); } catch { /* In-memory favorites still work. */ }
          if (family === 'Favorites') render();
          else updateDetail();
        });
        favorite.setAttribute('aria-pressed', String(favorites.has(row.type)));
        const actions = document.createElement('div');
        actions.className = 'owner-study-actions';
        actions.append(add, favorite);
        detail.append(title, preview(document, row.type), caption, info, status, actions);
      };

      const render = () => {
        const filter = search.value.trim().toLowerCase();
        const filtered = rows.filter(row => (family === 'All studies'
          || (family === 'Favorites' ? favorites.has(row.type) : row.family === family))
          && `${row.title} ${row.type} ${row.family}`.toLowerCase().includes(filter));
        if (!selected || !filtered.includes(selected)) selected = filtered[0];
        description.textContent = `${filtered.length} ${filtered.length === 1 ? 'study' : 'studies'} · ${filtered.filter(row => !row.reason).length} available`;
        categoryButtons.forEach((tab, index) => tab.setAttribute('aria-pressed', String(FAMILIES[index] === family)));
        grid.replaceChildren();
        const cards: HTMLButtonElement[] = [];
        for (const row of filtered.slice(0, limit)) {
          const card = button(row.title, () => {
            selected = row;
            cards.forEach(item => item.setAttribute('aria-pressed', String(item === card)));
            updateDetail();
          });
          card.className = 'owner-study-card';
          card.dataset.study = row.type;
          card.setAttribute('aria-label', row.title);
          card.setAttribute('aria-pressed', String(row === selected));
          const status = document.createElement('small');
          status.textContent = row.reason ? 'Unavailable' : row.present ? 'On chart' : row.family;
          card.prepend(preview(document, row.type));
          card.append(status);
          cards.push(card);
          grid.append(card);
        }
        if (filtered.length > limit) grid.append(button('Show more studies', () => { limit += 24; render(); }));
        updateDetail();
      };
      for (const item of FAMILIES) {
        const tab = button(item, () => { family = item; limit = 24; render(); });
        categoryButtons.push(tab);
        families.append(tab);
      }
      search.addEventListener('input', () => { limit = 24; render(); });
      render();
    } catch {
      if (dialog === current) description.textContent = 'Native studies are unavailable for this chart.';
    }
  }

  return () => {
    unregister();
    disposeDialog?.();
  };
}
