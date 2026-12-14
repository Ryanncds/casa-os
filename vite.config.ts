import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { magicHomePlugin } from './server/magicHomePlugin';

export default defineConfig({
  plugins: [react(), tailwindcss(), magicHomePlugin()],
  server: {
    host: true,
    port: 5173,
  },
});
