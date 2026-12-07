# REALITY ENGINE

AI-native, web-first 3D game engine. Spiele laufen direkt in Chrome, Edge, Firefox und Safari – ohne Installation.

**Stand:** Meilenstein 1 – Core Foundation (interaktive 3D-Testwelt im Browser).

## Schnellstart

Voraussetzungen: Node.js ≥ 22, pnpm 10 (`corepack enable`).

```bash
cd reality-engine
pnpm install
pnpm dev            # http://localhost:5173
```

URL-Parameter:

| Parameter | Werte | Standard |
|---|---|---|
| `renderer` | `auto`, `webgpu`, `webgl2` | `auto` (WebGPU, sonst WebGL 2) |
| `quality` | `auto`, `low`, `medium`, `high`, `ultra` | `auto` (adaptiv) |
| `seed` | beliebiger Text (≤ 64 Zeichen) | `reality-test-world` |
| `stats` | `0`, `1` | `1` |

Steuerung: **WASD/Pfeiltasten** bewegen · **Shift** rennen · **Leertaste** springen · **Maus ziehen** Kamera ·
**Mausrad** Zoom · **F3** Diagnose · **Q** Qualitätsstufe wechseln.

## Befehle

| Befehl | Zweck |
|---|---|
| `pnpm dev` | Entwicklungsserver mit Hot Reload |
| `pnpm typecheck` | Strikte TypeScript-Prüfung aller Pakete und Tests |
| `pnpm test` | Unit-Tests (Vitest, Node) |
| `pnpm build` | Produktions-Build nach `apps/game-client/dist` |
| `pnpm test:e2e` | Browser-Tests (Playwright/Chromium) gegen den Produktions-Build – vorher `pnpm build` |
| `pnpm check` | typecheck + test + build |

## Struktur

```
reality-engine/
├── apps/game-client/          Browser-Client, Testwelt (Meilenstein 1)
├── packages/engine-core/      ECS, Loop, Events, Seeds, Diagnose, Qualitätslogik (renderer-frei)
├── packages/shared-game-logic/ Deterministische Spielregeln für Client und Server
├── packages/web-runtime/      Babylon.js: WebGPU/WebGL 2, Rendering, Kamera, Input, Qualität
├── tests/e2e/                 Playwright-Browsertests
└── docs/                      ARCHITECTURE.md, ROADMAP.md
```

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · Plan: [docs/ROADMAP.md](docs/ROADMAP.md)
