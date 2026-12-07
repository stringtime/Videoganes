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

/** E2E_TARGET=dev runs the suite against the Vite dev server (unbundled workspace sources). */
const target = process.env.E2E_TARGET === 'dev' ? 'dev' : 'preview';
const port = target === 'dev' ? 5173 : 4173;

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
    command: `pnpm --filter @reality/game-client ${target}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
