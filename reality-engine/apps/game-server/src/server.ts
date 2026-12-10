import { existsSync } from 'node:fs';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import express from 'express';
import { WORLD_ROOM } from '@reality/netcode';
import { worldRoomWith, type WorldRoomOptions } from './WorldRoom.js';

export interface GameServerOptions {
  /** Defaults for the world room (seed, start time, player limit). */
  room?: WorldRoomOptions;
  /** Serve the built game client from this folder (same origin as the WebSocket: `?server=auto`). */
  staticDir?: string;
}

/**
 * Colyseus server with the world room. Players are matched into one
 * shared room ("joinOrCreate"); the HTTP matchmaking routes and the
 * WebSocket share one port, optionally with the game client's files.
 */
export function createGameServer(options: GameServerOptions = {}): Server {
  const { staticDir } = options;
  if (staticDir !== undefined && !existsSync(staticDir)) throw new Error(`static folder not found: ${staticDir}`);
  const server = new Server({
    transport: new WebSocketTransport(),
    greet: false,
    gracefullyShutdown: false,
    express: (app) => {
      // For load balancers and hosters: 200 while the process is up.
      app.get('/health', (_req, res) => {
        res.json({ ok: true });
      });
      if (staticDir) app.use(express.static(staticDir, { index: 'index.html' }));
    },
  });
  // Players who name the same `world` meet in one room; without a name: the common world.
  server.define(WORLD_ROOM, worldRoomWith(options.room ?? {})).filterBy(['world']);
  return server;
}
