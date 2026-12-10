/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

/**
 * Build variants (same scheme as apps/game-client):
 * - default: Babylon.js is bundled, but only the modules listed in the engine's
 *   facade `@reality/web-runtime/babylon`.
 * - `--mode cdn`: Babylon.js is NOT bundled; the page loads the official UMD build
 *   from jsDelivr (pinned by a Subresource Integrity hash) and the facade is
 *   swapped for `babylon.global.ts`. Output goes to dist-cdn/.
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
  if (!integrity) throw new Error(`No SRI hash for babylonjs@${babylonVersion}.`);
  const src = `https://cdn.jsdelivr.net/npm/babylonjs@${babylonVersion}/babylon.js`;
  return {
    name: 'kohorte-babylon-from-cdn',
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
    // Relative asset paths: the build runs from any folder or static host.
    base: './',
    // The engine's shared photo textures (CC0, see its LICENSE.md) – one copy for both apps.
    publicDir: fileURLToPath(new URL('../game-client/public', import.meta.url)),
    plugins: cdn ? [babylonFromCdn()] : [],
    server: { port: 5175, strictPort: true, host: true },
    preview: { port: 4175, strictPort: true },
    build: {
      target: 'es2022',
      sourcemap: false,
      outDir: cdn ? 'dist-cdn' : 'dist',
      minify: !cdn,
      chunkSizeWarningLimit: 4000,
    },
  };
});
