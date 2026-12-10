import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

/**
 * Browser smoke tests for the game client and the Kohorte Neun app.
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
/** Game server of the multiplayer tests (tests/e2e/multiplayer.spec.ts). */
export const GAME_SERVER_PORT = 2567;
const serverCommand = {
  dev: 'pnpm --filter @reality/game-client dev',
  preview: 'pnpm --filter @reality/game-client preview',
  cdn: 'pnpm --filter @reality/game-client exec vite preview --mode cdn --outDir dist-cdn --port 4174 --strictPort',
}[target];
/** Kohorte Neun runs alongside on its own ports; the cdn target uses its dist-cdn build. */
const kohortePort = { dev: 5175, preview: 4175, cdn: 4176 }[target];
const kohorteCommand = {
  dev: 'pnpm --filter @reality/kohorte-neun dev',
  preview: 'pnpm --filter @reality/kohorte-neun preview',
  cdn: 'pnpm --filter @reality/kohorte-neun exec vite preview --mode cdn --outDir dist-cdn --port 4176 --strictPort',
}[target];

const chromium = {
  ...devices['Desktop Chrome'],
  viewport: { width: 1280, height: 720 },
  launchOptions: {
    ...(executablePath ? { executablePath } : {}),
    args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
};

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
    trace: 'off',
    viewport: { width: 1280, height: 720 },
  },
  projects: [
    {
      name: 'chromium',
      testMatch: ['test-world.spec.ts', 'multiplayer.spec.ts'],
      use: { ...chromium, baseURL: `http://localhost:${port}` },
    },
    {
      name: 'kohorte-neun',
      testMatch: 'kohorte-neun.spec.ts',
      use: { ...chromium, baseURL: `http://localhost:${kohortePort}` },
    },
  ],
  webServer: [
    {
      command: serverCommand,
      url: `http://localhost:${port}`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: kohorteCommand,
      url: `http://localhost:${kohortePort}`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      // Game server for the multiplayer tests; serves the tested build for ?server=auto.
      command: 'pnpm --filter @reality/game-server start',
      url: `http://localhost:${GAME_SERVER_PORT}/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: {
        PORT: String(GAME_SERVER_PORT),
        HOST: '127.0.0.1',
        START_HOURS: '10',
        STATIC_DIR: target === 'dev' ? 'none' : resolve(`apps/game-client/${target === 'cdn' ? 'dist-cdn' : 'dist'}`),
      },
    },
  ],
});
