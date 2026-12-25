import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { SpxPreviewDesk } from './components/SpxPreviewDesk';
import { registerBridgeLevels } from './chart/levelLayer';
import './styles.css';

registerBridgeLevels();
const MarketDesk = lazy(() => import('./components/MarketDesk').then(module => ({ default: module.MarketDesk })));

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');
createRoot(root).render(
  <StrictMode>
    {window.location.pathname === '/market-desk' ? <Suspense fallback={<p role="status">Loading Market Desk…</p>}><MarketDesk /></Suspense> :
      window.location.pathname === '/spx-preview' ? <SpxPreviewDesk /> : <App />}
  </StrictMode>,
);
