import { defineConfig, devices } from '@playwright/test';

/**
 * Browser smoke tests for the game client.
 *
 * Runs against the production build (`pnpm build` first) served by `vite preview`.
 * Headless Chromium renders through SwiftShader (software WebGL 2), so these
 * tests verify correctness, not performance.
 *
 * Set PLAYWRIGHT_CHROMIUM_EXECUTABLE to use a specific Chromium binary.
 */
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined;

/**
 * E2E_TARGET selects what is tested:
 * - preview (default): production build in apps/game-client/dist (`pnpm build` first)
 * - dev: Vite dev server with unbundled workspace sources
 * - cdn: build variant without bundled Babylon in dist-cdn (`pnpm build:cdn` first).
 *   Set BABYLON_UMD_FILE to a local copy of babylonjs/babylon.js to run it offline.
 */
const target = (['dev', 'cdn'] as const).find((t) => t === process.env.E2E_TARGET) ?? 'preview';
const port = { dev: 5173, preview: 4173, cdn: 4174 }[target];
const serverCommand = {
  dev: 'pnpm --filter @reality/game-client dev',
  preview: 'pnpm --filter @reality/game-client preview',
  cdn: 'pnpm --filter @reality/game-client exec vite preview --mode cdn --outDir dist-cdn --port 4174 --strictPort',
}[target];

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'off',
    viewport: { width: 1280, height: 720 },
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 720 },
        launchOptions: {
          ...(executablePath ? { executablePath } : {}),
          args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
        },
      },
    },
  ],
  webServer: {
    command: serverCommand,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
