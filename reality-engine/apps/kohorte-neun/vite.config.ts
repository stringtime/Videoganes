import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths: the build runs from any folder or static host.
  base: './',
  server: { port: 5174, strictPort: true, host: true },
  preview: { port: 4174, strictPort: true },
  build: {
    target: 'es2022',
    sourcemap: false,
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
