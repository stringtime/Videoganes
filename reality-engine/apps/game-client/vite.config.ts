import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5173, strictPort: true, host: true },
  preview: { port: 4173, strictPort: true },
  build: {
    target: 'es2022',
    sourcemap: true,
    // Babylon.js is large; keep it in its own long-term-cacheable chunk.
    chunkSizeWarningLimit: 6000,
    rolldownOptions: {
      output: {
        advancedChunks: {
          groups: [{ name: 'babylon', test: /node_modules[\\/].*@babylonjs/ }],
        },
      },
    },
  },
});
