import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { ownerLuxAlgoLibrary } from './dev/luxalgoLibrary';

const bridgeTarget = process.env.VITE_CERES_BRIDGE_URL || 'http://127.0.0.1:8765';
const owner = process.env.VITE_CERES_OWNER_APP === '1';
const structurePort = process.env.CERES_OWNER_STRUCTURE_PORT;
if (structurePort && (!/^\d{1,5}$/.test(structurePort) || Number(structurePort) < 1024
  || Number(structurePort) > 65535 || [5173, 8765, 11111, 22222].includes(Number(structurePort)))) {
  throw new Error('Owner structure requires a separate loopback bridge port.');
}
const structureTarget = owner && structurePort ? `http://127.0.0.1:${Number(structurePort)}` : undefined;

export default defineConfig({
  plugins: [react(), ...(owner ? [ownerLuxAlgoLibrary()] : [])],
  define: { __CERES_OWNER_STRUCTURE__: JSON.stringify(Boolean(structureTarget)) },
  server: {
    host: owner ? '127.0.0.1' : process.env.VITE_COCKPIT_HOST || '127.0.0.1',
    port: 5173,
    proxy: {
      ...(structureTarget ? {
        '/v2/owner': { target: 'http://127.0.0.1:8765', changeOrigin: false },
      } : {}),
      '/v2': {
        target: structureTarget ?? bridgeTarget,
        ws: true,
        changeOrigin: false,
      },
      '/v1': {
        target: bridgeTarget,
        ws: true,
        changeOrigin: true,
      },
    },
  },
  build: { chunkSizeWarningLimit: 2000 },
});
