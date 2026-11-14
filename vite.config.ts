import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify('0.3.0'),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString()),
  },
});
