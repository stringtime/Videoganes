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

/** E2E_TARGET=dev runs the suite against the Vite dev servers (unbundled workspace sources). */
const target = process.env.E2E_TARGET === 'dev' ? 'dev' : 'preview';
const port = target === 'dev' ? 5173 : 4173;
const kohortePort = target === 'dev' ? 5174 : 4174;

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
      testMatch: 'test-world.spec.ts',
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
      command: `pnpm --filter @reality/game-client ${target}`,
      url: `http://localhost:${port}`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: `pnpm --filter @reality/kohorte-neun ${target}`,
      url: `http://localhost:${kohortePort}`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
