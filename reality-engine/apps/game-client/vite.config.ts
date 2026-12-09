/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/**
 * Build variants
 * - default: Babylon.js is bundled from @babylonjs/core (tree-shaken, shaders lazy-loaded).
 * - `--mode cdn`: Babylon.js is NOT bundled; the page loads the official UMD build
 *   (npm package "babylonjs", same version) from jsDelivr, pinned by a Subresource
 *   Integrity hash. Used for preview links that must only contain our own code.
 */

const babylonVersion: string = JSON.parse(
  readFileSync(new URL('./node_modules/@babylonjs/core/package.json', import.meta.url), 'utf8'),
).version;

/** sha384 of https://cdn.jsdelivr.net/npm/babylonjs@<version>/babylon.js (= the file in the npm tarball). */
const BABYLON_UMD_INTEGRITY: Record<string, string> = {
  '9.38.1': 'sha384-XfXiVN6DZt3wb36Y5cmq7/BNklkkZPfLx6z/nsqk3MHwiB/bPdnEs6Yagwa9aaEq',
};

function babylonFromCdn(): Plugin {
  const integrity = BABYLON_UMD_INTEGRITY[babylonVersion];
  if (!integrity) {
    throw new Error(
      `No SRI hash for babylonjs@${babylonVersion}. Compute it from the npm tarball (npm pack babylonjs@${babylonVersion}) and add it to BABYLON_UMD_INTEGRITY.`,
    );
  }
  const src = `https://cdn.jsdelivr.net/npm/babylonjs@${babylonVersion}/babylon.js`;
  return {
    name: 'reality-babylon-from-cdn',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (resolved && /web-runtime[\\/]src[\\/]babylon\.ts$/.test(resolved.id)) {
        return resolved.id.replace(/babylon\.ts$/, 'babylon.global.ts');
      }
      return null;
    },
    transformIndexHtml: {
      order: 'pre',
      handler: (html) =>
        html.replace(
          '<script type="module"',
          `<script src="${src}" integrity="${integrity}" crossorigin="anonymous"></script>\n    <script type="module"`,
        ),
    },
  };
}

export default defineConfig(({ mode }) => {
  const cdn = mode === 'cdn';
  return {
    // Relative asset URLs: the build runs from any sub-path (static hosting, CDN folder, preview links).
    base: './',
    plugins: cdn ? [babylonFromCdn()] : [],
    server: { port: 5173, strictPort: true, host: true },
    preview: { port: 4173, strictPort: true },
    build: {
      target: 'es2022',
      outDir: cdn ? 'dist-cdn' : 'dist',
      sourcemap: !cdn,
      // The cdn variant only contains our own code: keep it readable for review.
      minify: !cdn,
      chunkSizeWarningLimit: 1500,
    },
  };
});
