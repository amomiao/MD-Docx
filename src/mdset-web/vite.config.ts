import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: path.resolve(__dirname, '../MDSet.Desktop/wwwroot'),
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('mermaid')) return 'vendor-mermaid';
          if (id.includes('katex')) return 'vendor-katex';
          if (id.includes('@codemirror')) return 'vendor-codemirror';
          if (id.includes('@tiptap') || id.includes('prosemirror')) return 'vendor-tiptap';
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
  },
});
