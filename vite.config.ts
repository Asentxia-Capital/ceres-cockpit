import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const bridgeTarget = process.env.VITE_CERES_BRIDGE_URL || 'http://127.0.0.1:8765';

export default defineConfig({
  plugins: [react()],
  server: {
    host: process.env.VITE_COCKPIT_HOST || '127.0.0.1',
    port: 5173,
    proxy: {
      '/v2': {
        target: bridgeTarget,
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
