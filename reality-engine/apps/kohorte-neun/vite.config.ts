import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

/**
 * KOHORTE_CDN=1 builds a variant for hosts that only allow scripts from CDNs:
 * Babylon.js is loaded from jsDelivr (official UMD build) and `@babylonjs/core`
 * is mapped onto its global namespace. Output goes to dist-cdn/.
 */
const cdn = process.env['KOHORTE_CDN'] === '1';
const BABYLON_VERSION = '9.38.1';

const babylonFromCdn: Plugin = {
  name: 'kohorte-babylon-cdn',
  transformIndexHtml: () => [
    {
      tag: 'script',
      attrs: { src: `https://cdn.jsdelivr.net/npm/babylonjs@${BABYLON_VERSION}/babylon.js`, crossorigin: 'anonymous' },
      injectTo: 'head',
    },
  ],
};

export default defineConfig({
  // Relative asset paths: the build runs from any folder or static host.
  base: './',
  server: { port: 5174, strictPort: true, host: true },
  preview: { port: 4174, strictPort: true },
  plugins: cdn ? [babylonFromCdn] : [],
  resolve: cdn
    ? { alias: [{ find: /^@babylonjs\/core$/, replacement: fileURLToPath(new URL('./src/cdn/babylon-global.ts', import.meta.url)) }] }
    : {},
  build: {
    target: 'es2022',
    sourcemap: false,
    outDir: cdn ? 'dist-cdn' : 'dist',
    // Babylon.js is large; it stays in its own long-term-cacheable chunk.
    chunkSizeWarningLimit: 8000,
    rolldownOptions: {
      output: {
        advancedChunks: {
          groups: [{ name: 'babylon', test: /node_modules[\\/].*@babylonjs/ }],
        },
      },
    },
  },
});
