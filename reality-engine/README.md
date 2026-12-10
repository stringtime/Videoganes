# REALITY ENGINE

AI-native, web-first 3D game engine. Spiele laufen direkt in Chrome, Edge, Firefox und Safari – ohne Installation.

**Stand:** Meilenstein 1 – Core Foundation (interaktive 3D-Testwelt im Browser) und erstes Spiel auf der Engine:
**Kohorte Neun II – Verlorenes Signal** (Ego-Shooter mit Trupp-KI, alle drei Missionen, adaptive Musik, Controller-Steuerung).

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
| `time` | Uhrzeit `0` … `24` | `10` |
| `look` | Aussehen `0` … `999999` | `0` |
| `server` | `auto` (Seite kommt vom Spielserver) oder `ws(s)://…` / `http(s)://…` | – (Einzelspieler) |
| `room` | Name einer eigenen Welt auf dem Server (`a-z 0-9 - _`, ≤ 32) | gemeinsame Welt |

Steuerung: **WASD/Pfeiltasten** bewegen · **Shift** rennen · **Leertaste** springen · **Maus ziehen** Kamera ·
**Mausrad** Zoom · **F3** Diagnose · **Q** Qualitätsstufe wechseln · **T** Zeitraffer · **K** Aussehen · **G** Gras · **O** Zeichenreihenfolge.
Touch: virtueller Stick unten links (Vollausschlag = rennen), Sprung-Taste unten rechts, Wischen dreht die Kamera.

### Kohorte Neun II (`apps/kohorte-neun`)

```bash
pnpm dev:kohorte    # http://localhost:5175
```

Zusätzliche URL-Parameter: `stats=1` (Leistungsdaten sofort zeigen), `debug=1` (Test-Hooks auf `window.__KOHORTE__.debug`),
`renderer=webgpu|webgl2` (meldet WebGPU beim Start einen Validierungsfehler, lädt das Spiel einmal pro Tab mit WebGL 2 neu,
außer `renderer=webgpu` ist gesetzt). Die Foto-Texturen liegen in `apps/game-client/public/textures` und werden mit ausgeliefert.

Steuerung: **WASD** bewegen · **Shift** sprinten · **Maus** zielen (Klick sperrt den Mauszeiger) · **Linksklick** feuern ·
**Rechtsklick/G** Granate · **R** nachladen · **Q** Position halten/folgen · **E** Feuer auf Ziel · **F** Kamerad wiederbeleben ·
**Pfeiltasten** umsehen · **P** Pause · **M** Musik an/aus · **F3** Leistungsdaten · **F4** Grafikstufe.

Controller (Standard-Belegung, z. B. Xbox/PlayStation): **linker Stick** bewegen (**L3** sprinten) · **rechter Stick** zielen ·
**RT** feuern · **RB** Granate · **X** nachladen · **Y** halten/folgen · **LB** Feuer auf Ziel · **B** wiederbeleben ·
**Start** Pause · im Menü **Steuerkreuz/Stick** wählen, **A** bestätigen. Vibration, wo der Browser sie unterstützt.
## Mehrspieler

```bash
pnpm build                                   # Client bauen
pnpm --filter @reality/game-server start     # Spielserver auf Port 2567, liefert den Client mit aus
# Browser: http://localhost:2567/?server=auto  – zweites Fenster/zweiter Rechner im selben Netz:
#          http://<IP-des-Rechners>:2567/?server=auto
```

Umgebungsvariablen des Servers: `PORT` (2567), `HOST` (0.0.0.0), `SEED`, `START_HOURS`, `MAX_PLAYERS` (16),
`STATIC_DIR` (gebauter Client, Standard `apps/game-client/dist`; `none` = keiner). Ein separat laufender Client
verbindet sich mit `?server=ws://<host>:2567`. Ohne `server`-Parameter läuft alles wie bisher im Einzelspieler.

## Befehle

| Befehl | Zweck |
|---|---|
| `pnpm dev` | Entwicklungsserver mit Hot Reload (Testwelt) |
| `pnpm dev:kohorte` | Entwicklungsserver für Kohorte Neun II |
| `pnpm typecheck` | Strikte TypeScript-Prüfung aller Pakete und Tests |
| `pnpm test` | Unit-Tests (Vitest, Node) |
| `pnpm build` | Produktions-Build nach `apps/*/dist` |
| `pnpm test:e2e` | Browser-Tests (Playwright/Chromium) für beide Apps gegen den Produktions-Build – vorher `pnpm build` |
| `pnpm test:e2e:dev` | Browser-Tests gegen die Entwicklungsserver |
| `pnpm build:cdn` | Build-Variante ohne gebündeltes Babylon (lädt `babylonjs` per SRI-gepinntem Script von jsDelivr) nach `apps/game-client/dist-cdn`; für Kohorte Neun: `pnpm --filter @reality/kohorte-neun build:cdn` |
| `pnpm test:e2e:cdn` | Browser-Tests gegen `dist-cdn` (offline: `BABYLON_UMD_FILE=<pfad zu babylon.js>`) |
| `pnpm check` | typecheck + test + build |
| `pnpm --filter @reality/game-server start` | Spielserver (Colyseus) starten |

## Struktur

```
reality-engine/
├── apps/game-client/          Browser-Client, Testwelt (Meilenstein 1)
├── apps/kohorte-neun/         Ego-Shooter „Kohorte Neun II“ auf der Engine (Missionen 1–3)
├── apps/game-server/          Spielserver (Colyseus): autoritative Welt für Mehrspieler
├── packages/engine-core/      ECS, Loop, Events, Seeds, Diagnose, Qualitätslogik (renderer-frei)
├── packages/shared-game-logic/ Deterministische Spielregeln für Client und Server
├── packages/terrain-engine/   Gelände aus Seed (Rauschen, Höhenfeld, Mesh-Daten) für Client und Server
├── packages/world-engine/     Weltplanung aus Seed (Baumstandorte) für Client und Server
├── packages/web-runtime/      Babylon.js: WebGPU/WebGL 2, Rendering, Kamera, Input, Qualität
├── packages/netcode/          Protokoll, Vorhersage/Abgleich, Interpolation (Client und Server)
├── packages/test-world/       Testwelt als Daten + Dorfbewohner-Simulation (Client und Server)
├── tests/e2e/                 Playwright-Browsertests
└── docs/                      ARCHITECTURE.md, ROADMAP.md
```

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · Plan: [docs/ROADMAP.md](docs/ROADMAP.md)
