import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { SpxPreviewDesk } from './components/SpxPreviewDesk';
import { registerBridgeLevels } from './chart/levelLayer';
import './styles.css';

registerBridgeLevels();

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');
createRoot(root).render(
  <StrictMode>
    {window.location.pathname === '/spx-preview' ? <SpxPreviewDesk /> : <App />}
  </StrictMode>,
);
