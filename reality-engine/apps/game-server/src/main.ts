import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { createGameServer } from './server.js';

/**
 * Start the game server.
 *   PORT (2567)  HOST (0.0.0.0)  SEED  START_HOURS  MAX_PLAYERS
 *   STATIC_DIR: folder of the built client to serve (default: apps/game-client/dist if built; "none" to disable)
 */
const port = Number(process.env.PORT ?? 2567);
const host = process.env.HOST ?? '0.0.0.0';
const defaultStatic = fileURLToPath(new URL('../../game-client/dist', import.meta.url));
const staticDir =
  process.env.STATIC_DIR === 'none' ? undefined : (process.env.STATIC_DIR ?? (existsSync(defaultStatic) ? defaultStatic : undefined));
const startHours = process.env.START_HOURS === undefined ? undefined : Number(process.env.START_HOURS);
const maxPlayers = process.env.MAX_PLAYERS === undefined ? undefined : Number(process.env.MAX_PLAYERS);

const server = createGameServer({
  staticDir,
  room: {
    ...(process.env.SEED ? { seed: process.env.SEED } : {}),
    ...(startHours !== undefined ? { startHours } : {}),
    ...(maxPlayers !== undefined ? { maxPlayers } : {}),
  },
});
await server.listen(port, host);
console.info(`[reality-server] listening on http://${host}:${port}${staticDir ? ` · client from ${staticDir}` : ' · no client files'}`);

const stop = (): void => {
  void server.gracefullyShutdown(true);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
