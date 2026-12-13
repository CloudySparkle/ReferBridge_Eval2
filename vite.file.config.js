import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

// file:// compatible build (double-click dist-offline/index.html)
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'classic-script-for-file-protocol',
      enforce: 'post',
      transformIndexHtml(html) {
        return html
          .replace(/<script type="module" crossorigin/g, '<script defer')
          .replace(/ crossorigin/g, '');
      }
    }
  ],
  base: './',
  build: {
    outDir: 'dist-offline',
    rollupOptions: {
      input: { main: resolve(__dirname, 'index.html') },
      output: { format: 'iife', inlineDynamicImports: true }
    }
  }
});
