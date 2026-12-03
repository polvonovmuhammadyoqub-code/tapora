import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export function appConfig(base: string, port: number) {
  return defineConfig({
    base,
    plugins: [react(), tailwindcss()],
    server: {
      port,
      strictPort: true,
      fs: { allow: ['../..'] },
      proxy: {
        '/api': 'http://localhost:3000',
        '/socket.io': { target: 'http://localhost:3000', ws: true }
      }
    }
  });
}
