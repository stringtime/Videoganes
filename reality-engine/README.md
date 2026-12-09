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
Touch: virtueller Stick unten links (Vollausschlag = rennen), Sprung-Taste unten rechts, Wischen dreht die Kamera.

## Befehle

| Befehl | Zweck |
|---|---|
| `pnpm dev` | Entwicklungsserver mit Hot Reload |
| `pnpm typecheck` | Strikte TypeScript-Prüfung aller Pakete und Tests |
| `pnpm test` | Unit-Tests (Vitest, Node) |
| `pnpm build` | Produktions-Build nach `apps/game-client/dist` |
| `pnpm test:e2e` | Browser-Tests (Playwright/Chromium) gegen den Produktions-Build – vorher `pnpm build` |
| `pnpm test:e2e:dev` | Browser-Tests gegen den Entwicklungsserver |
| `pnpm build:cdn` | Build-Variante ohne gebündeltes Babylon (lädt `babylonjs` per SRI-gepinntem Script von jsDelivr) nach `apps/game-client/dist-cdn` |
| `pnpm test:e2e:cdn` | Browser-Tests gegen `dist-cdn` (offline: `BABYLON_UMD_FILE=<pfad zu babylon.js>`) |
| `pnpm check` | typecheck + test + build |

## Struktur

```
reality-engine/
├── apps/game-client/          Browser-Client, Testwelt (Meilenstein 1)
├── packages/engine-core/      ECS, Loop, Events, Seeds, Diagnose, Qualitätslogik (renderer-frei)
├── packages/shared-game-logic/ Deterministische Spielregeln für Client und Server
├── packages/terrain-engine/   Gelände aus Seed (Rauschen, Höhenfeld, Mesh-Daten) für Client und Server
├── packages/world-engine/     Weltplanung aus Seed (Baumstandorte) für Client und Server
├── packages/web-runtime/      Babylon.js: WebGPU/WebGL 2, Rendering, Kamera, Input, Qualität
├── tests/e2e/                 Playwright-Browsertests
└── docs/                      ARCHITECTURE.md, ROADMAP.md
```

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · Plan: [docs/ROADMAP.md](docs/ROADMAP.md)
