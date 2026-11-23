import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'src/web',
  plugins: [react()],
  build: { outDir: '../../dist', emptyOutDir: true },
  server: { proxy: { '/trpc': 'http://localhost:4400', '/api': 'http://localhost:4400', '/mcp': 'http://localhost:4400' } },
});
