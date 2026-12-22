import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: '/Mc-training/',
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        // Keep click-to-play synchronous, while caching large, rarely changed
        // dependencies independently from the dashboard and exercise views.
        manualChunks(id) {
          if (id.includes('/node_modules/three/build/three.core.')) return 'three-core';
          if (id.includes('/node_modules/three/')) return 'three-webgl';
          if (id.includes('/node_modules/')) return 'ui-runtime';
          if (id.includes('/src/core/physics/mc189/')) return 'physics';
        },
      },
    },
  },
});
