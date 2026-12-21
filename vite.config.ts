import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
base: '/Mc-training/',

export default defineConfig({
  plugins: [react(), tailwindcss()],
});
