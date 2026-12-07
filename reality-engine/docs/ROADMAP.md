# REALITY ENGINE – Roadmap

Regel: Kein neues großes System, bevor der vorherige Meilenstein im Browser getestet ist.

## Phase 1 – Core Foundation  ← aktuell

| Ziel | Status |
|---|---|
| pnpm-Monorepo, TypeScript strict, Vite, Vitest, Playwright | ✅ |
| Engine-Kern: ECS, Fixed-Step-Loop, Events, Seeds, Diagnose | ✅ |
| Babylon.js-Runtime mit WebGPU → WebGL-2-Fallback | ✅ (WebGL 2 im Browser getestet; WebGPU-Pfad implementiert, auf echter GPU noch zu testen) |
| Adaptive Qualitätsstufen | ✅ |
| Erste interaktive 3D-Szene: Spielfigur, Third-Person-Kamera, PBR, Schatten | ✅ |
| Build- und Testsystem (`pnpm check`, `pnpm test:e2e`) | ✅ |

| Erstes Spiel auf der Engine: Kohorte Neun II, Mission 1 (Ego-Kamera, Kampfregeln, Trupp-KI) | ✅ (im Browser getestet) |
| Kohorte Neun II: Missionen 2 und 3 (Bunker mit Türen, Lager mit Rettung), Treffer-Aufblitzen, adaptive Musik, `GamepadInput` | ✅ (im Browser getestet, Controller mit simuliertem Gamepad) |

**Kohorte Neun II – nächste Schritte:** Bildrate und Controller auf echter Hardware messen; Touch-Steuerung;
Lautstärkeregler und Einstellungen speichern; Spielstand (freigeschaltete Missionen) speichern.

**Offen vor Abschluss von Phase 1:** WebGPU-Pfad auf echter Hardware (Chrome/Edge) prüfen; Firefox- und Safari-Test;
Touch-Steuerung für Mobilgeräte; Bundle-Größe von Babylon reduzieren (gezielte Imports statt Barrel).

## Meilenstein „REALITY WEB WORLD“ (Phasen 2–6, schrittweise)

1. **Phase 2 – World Engine:** Heightmap-Terrain aus Seed (ersetzt die flache Ebene, `groundHeight` ist bereits Schnittstelle),
   Biome, Vegetation per Instancing, kleines Dorf aus prozeduralen Gebäuden, Chunk-Streaming, LOD.
2. **Tag-Nacht-Wechsel:** Sonnenstand aus Weltzeit, dynamische Himmelsfarben, Neuberechnung der Reflexionen.
3. **Phase 3 – Character Engine:** glTF-Charaktere, Animations-State-Machine (idle/walk/run/jump), Character DNA.
4. **NPCs:** fünf NPCs mit Tagesabläufen (State Machine + Zeitplan), lokal ohne KI-API.
5. **Phase 4 – Multiplayer:** Colyseus-Server, 2 Spieler in derselben Welt, Prediction/Interpolation, Reconnect.
6. **Phase 6 – Persistenz:** Fastify + PostgreSQL, serverseitiges Speichern von Spielerposition und Weltzustand.

## Danach

- Phase 5 – AI Worldbuilding (Claude-Integration serverseitig, Schemas, Job-Queue)
- Phase 7 – Reality Studio (Editor)
- Phase 8 – Production (CDN, Monitoring, Skalierung, Sicherheit)
