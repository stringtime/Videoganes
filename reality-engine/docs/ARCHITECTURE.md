# REALITY ENGINE – Architektur

Stand: Meilenstein 1 (Core Foundation). Dieses Dokument trennt strikt zwischen **implementiert** und **geplant**.

## 1. Leitprinzipien

1. **Web-first.** Die Runtime läuft vollständig im Browser (Chrome, Edge, Firefox, Safari). Keine Installation.
2. **Renderer-unabhängiger Kern.** Spiellogik, ECS und Simulation kennen weder Babylon.js noch das DOM.
   Dieselben Systeme laufen im Browser, in Node (Unit-Tests) und später auf dem autoritativen Game-Server.
3. **Deterministische Simulation.** Feste Simulationsschritte (Standard 60 Hz) + Interpolation fürs Rendering.
   Prozedurale Inhalte ziehen ausschließlich aus geseedeten Zufallsströmen.
4. **KI außerhalb der Echtzeit-Schleife.** KI-Aufrufe sind asynchrone Jobs auf dem Server. Kein KI-Aufruf im
   Render-Loop oder im Simulationsschritt. API-Schlüssel verlassen nie den Server.
5. **Schichten nur nach unten abhängig.** Kein Paket importiert aus einer höheren Schicht.

## 2. Schichten und Pakete

```
apps/game-client            Komposition: Szene, Eingabe → Intent, HUD, Debug-API
apps/kohorte-neun           Spiel: Ego-Shooter mit Trupp-KI (nutzt dieselben Pakete)
   │
   ├── @reality/web-runtime        Browser-Plattform: Babylon.js, WebGPU/WebGL 2, Qualität, Kamera, Input-Adapter
   │        │
   ├── @reality/shared-game-logic  Spielregeln (Charakterbewegung, Kollision) – Client UND Server
   │        │
   └────────┴── @reality/engine-core  ECS, Fixed-Step-Loop, Events, Mathe, Seeds, Diagnose, Qualitätslogik
```

| Paket | Status | Inhalt | Darf importieren |
|---|---|---|---|
| `@reality/engine-core` | implementiert | `World` (ECS), `CoreEngine`, `FixedStepClock`, `EventBus`, `Random` (Seeds), `Vec3`, `FrameStats`, `QualityController`, `ActionMap`, `Transform` | nichts |
| `@reality/shared-game-logic` | implementiert | `stepCharacter` (Bewegung, Sprung, Gravitation, Bounds), Kreis-vs-AABB-Kollision, Bewegungssystem, Kampfregeln (`HealthC`, `applyDamage`, Schild-/Heil-Regeneration, Wiederbeleben), Geometrie (Sichtlinie, Strahl vs. Box/Kugel) | engine-core |
| `@reality/web-runtime` | implementiert | `createRenderEngine` (WebGPU → WebGL 2), `BrowserRuntime`, `RenderQuality`, `DaylightEnvironment`, `ThirdPersonCamera`, `FirstPersonCamera` (Pointer Lock, Rückstoß, Wackeln, Head-Bob), `KeyboardInput`, `GamepadInput` (Standard-Belegung, Totzonen, Vibration), `createNormalMap` (Normal Maps aus Canvas-Texturen), `RenderSync`, `PerformanceOverlay` | engine-core, @babylonjs/core |
| `apps/game-client` | implementiert | Testwelt (Meilenstein 1) | alle obigen |
| `apps/kohorte-neun` | implementiert (Mission 1) | Ego-Shooter: Trupp- und Gegner-KI über `MoveIntent`, Projektile, Granaten, Missionsziele, HUD | alle obigen |
| `apps/game-server` | geplant (Phase 4) | Colyseus-Räume, autoritative Simulation | engine-core, shared-game-logic |
| `apps/backend-api` | geplant (Phase 6) | Fastify, Accounts, Spielstände | – |
| `apps/reality-editor` | geplant (Phase 7) | Reality Studio | – |
| `packages/world-engine`, `terrain-engine` | geplant (Phase 2) | Terrain, Biome, Streaming | engine-core |
| `packages/character-engine`, `animation` | geplant (Phase 3) | Character DNA, Animation | – |
| `packages/npc-intelligence` | geplant | Behavior Trees, Utility AI, Tagesabläufe | engine-core |
| `packages/physics` | geplant | Rapier (WASM) hinter einer Physics-Schnittstelle | engine-core |
| `packages/multiplayer-client` | geplant (Phase 4) | Colyseus-Client, Prediction, Reconciliation | shared-game-logic |
| `packages/ai-orchestrator` | geplant (Phase 5) | Agenten, Schemas, Job-Queue (nur serverseitig) | – |
| `packages/persistence`, `asset-pipeline` | geplant | Speicherformat, glTF/KTX2/Meshopt | – |

Geplante Pakete werden **erst angelegt, wenn sie echten Code enthalten** – keine leeren Platzhalter.

## 3. Engine-Kern (`engine-core`)

### 3.1 Frame-Ablauf

```
Browser rAF ─► BrowserRuntime.frame()
                 ├─ CoreEngine.advance(realSeconds)
                 │    ├─ FixedStepClock: n Schritte à 1/60 s (max. 5 pro Frame, Rest wird verworfen)
                 │    ├─ n × fixed systems   (player-input → transform-snapshot → character-movement)
                 │    └─ 1 × frame systems    (render-sync mit Interpolation α → camera-follow)
                 ├─ scene.render()
                 └─ FrameStats + QualityController (adaptive Qualität)
```

- **Fixed systems** sind deterministisch und renderer-frei → später 1:1 auf dem Server.
- **Frame systems** dürfen Babylon kennen (nur im Client registriert).
- Ein Tab-Wechsel setzt den Akkumulator zurück, damit keine „verpasste“ Zeit nachsimuliert wird.

### 3.2 ECS

- `Entity` = Zahl, monoton vergeben, **nie wiederverwendet** (veraltete Handles können nicht auf neue Entities zeigen).
- Komponenten-Typen sind typisierte Tokens (`defineComponent<T>('Name')`). `world.query(A, B)` liefert
  vollständig typisierte Tupel `[entity, a, b]` als Snapshot – Entities dürfen während der Iteration zerstört werden.
- Speicherung: eine `Map` pro Komponententyp (sparse). Bewusst einfach; ein Archetyp-/SoA-Speicher kann
  später hinter derselben API eingesetzt werden, sobald Profiling es rechtfertigt.

### 3.3 Reproduzierbarkeit

`Random(seed)` (mulberry32, String-Seeds via FNV-1a). `rng.fork('label')` erzeugt unabhängige, stabile
Teilströme – ein zusätzlicher Zufallszug im Kisten-Generator verschiebt nicht das Bodenmuster.
Die Testwelt ist über `?seed=` reproduzierbar.

## 4. Browser-Runtime (`web-runtime`)

### 4.1 Grafik-Backend

`createRenderEngine(canvas, 'auto' | 'webgpu' | 'webgl2')`:

1. WebGPU, falls `navigator.gpu` + Adapter verfügbar (`WebGPUEngine.initAsync`).
2. Sonst WebGL 2 (`Engine`). Der Grund des Fallbacks wird protokolliert.
3. WebGL 1 wird **abgelehnt** (`UnsupportedBrowserError`) – keine Float-Render-Targets/MSAA-Targets garantiert.

Es werden nur Babylon-Kernfeatures mit nativen WGSL-Shadern verwendet (PBR, Standard, Post-Processing,
Cascaded Shadows). Dadurch muss Babylon unter WebGPU **keine** GLSL-Konverter (glslang/twgsl) vom CDN laden.

### 4.2 Rendering

| Feature | Umsetzung | Status |
|---|---|---|
| PBR | `PBRMaterial` (Albedo, Roughness, Metallic) | ✅ |
| Umgebungslicht/Reflexionen | Gradient-Himmelskuppel, einmalig per `ReflectionProbe` in eine Cubemap gerendert | ✅ |
| Schatten | `CascadedShadowGenerator`, PCF, Kaskaden/Auflösung je Qualitätsstufe | ✅ |
| HDR, Tonemapping, Bloom | `DefaultRenderingPipeline` (HDR, ACES, Bloom ab „high“) | ✅ |
| Antialiasing | MSAA 4× (high/ultra) bzw. FXAA (low/medium) | ✅ |
| Instancing | Kisten als GPU-Instanzen einer Quell-Mesh | ✅ |
| Frustum Culling | Babylon-Standard; statische Meshes mit `freezeWorldMatrix()` | ✅ |
| Nebel / Sichtweite | Exp²-Nebel + Far-Plane je Qualitätsstufe | ✅ |
| Ambient Occlusion, LOD, Occlusion Culling | – | geplant (Phase 2) |
| Asset-Loading glTF/KTX2 | – | geplant (Phase 2/3) |

### 4.3 Adaptiver Qualitätsmanager

- `QualityController` (engine-core, reine Logik, getestet): beobachtet Frametimes in Fenstern zu 90 Frames,
  stuft bei p90 > 1,2 × Budget herunter, erst nach 3 Fenstern mit p90 < 0,6 × Budget wieder herauf; Cooldown gegen Pendeln.
- `QUALITY_PROFILES` (web-runtime, reine Daten): Pixel-Ratio-Deckel, Renderskalierung, Schatten, MSAA/FXAA, Bloom, Sichtweite.
- `RenderQuality.apply(tier)` setzt das Profil in Babylon um (Schatten-Generator wird nur bei Änderung neu gebaut).
- Starttier konservativ per `pickInitialTier` (Backend, mobil, CPU-Kerne). Manuell: `?quality=` oder Taste **Q**.

### 4.4 Eingabe

`ActionMap` (engine-core) bildet physische Tasten (`KeyboardEvent.code`, layoutunabhängig – WASD funktioniert
auch auf QWERTZ/AZERTY) auf benannte Aktionen ab. Der Spieler-Input wird im Fixed-Step zu einem
`MoveIntent` übersetzt. **Dieser Intent ist später genau das, was an den autoritativen Server geschickt wird.**

## 5. Gemeinsame Spiellogik (`shared-game-logic`)

`stepCharacter(transform, body, motor, intent, env, dt)` ist deterministisch (Unit-Test prüft Bit-Gleichheit)
und hängt weder von Babylon noch vom DOM ab. Damit sind die Voraussetzungen für Client-Prediction +
Server-Reconciliation in Phase 4 bereits erfüllt. Die einfache Kreis-vs-AABB-Kollision ist ein Prototyp
und wird in der Physik-Phase durch Rapier ersetzt.

Kampfregeln und Geometrie (`combat.ts`, `geometry.ts`) sind ebenso renderer-frei: Schaden, Regeneration,
Wiederbeleben, Sichtlinien und Trefferstrahlen laufen später unverändert auf dem Server.

## 5a. Erstes Spiel: Kohorte Neun II (`apps/kohorte-neun`)

Zeigt, dass ein komplettes Spiel nur aus den Engine-Paketen gebaut werden kann:

- **Simulation im Fixed-Step:** Spieler, Trupp-KI und Gegner-KI setzen nur `MoveIntent`s; bewegt werden alle
  Figuren vom gemeinsamen `character-movement`-System. Danach Projektile, Granaten, Regeln (Regeneration, Ziele).
- **Darstellung pro Frame:** `RenderSync` interpoliert die Figuren, `FirstPersonCamera` folgt der interpolierten
  Spielerposition, Effekte und HUD werden aktualisiert.
- **Draw-Call-Sparen:** Figuren werden aus Primitiven gebaut und pro beweglichem Teil zu einem Mesh mit
  Vertex-Farben verschmolzen (`ModelBuilder`), danach per `instantiateHierarchy` als GPU-Instanzen gespawnt.
  Bäume, Farne, Felsen, Moos, Partikel und Geschosse sind Thin Instances (je Sorte ein Draw Call);
  alle Ruinenwände sind ein einziges Mesh.
- Keine externen Assets: alle Texturen werden zur Laufzeit auf Canvas gezeichnet, Sounds per WebAudio synthetisiert.
- **Missionen als Daten:** `data.ts` beschreibt Karte, Wände (Türen mit `door`-Id), Gegner und Ziele
  (`reach`, `clear`, `hold` mit Wellen und optionalem `open`, `rescue`). `buildMissionWorld` baut daraus je Thema
  (Dschungel, Bunker, Lager) Umgebung, Kollisionsboxen, Lichter und Deko; beim Missionswechsel werden Welt,
  `RenderQuality` und die `StaticBoxC`-Entitäten neu erzeugt, geöffnete Türen entfernen ihre Kollider aus der ECS-Welt.
- **Treffer-Aufblitzen:** Figuren-Vorlagen registrieren einen instanzierten Farbpuffer; jede Instanz hat ihre eigene
  Farbe, die beim Treffer kurz hochgedreht wird – ohne zusätzliche Draw Calls.
- **Adaptive Musik (`music.ts`):** jedes Level hat ein eigenes Arrangement – Dschungel mit Marimba, Flöte und
  Handtrommeln, Bunker mit kaltem Puls-Bass, Glocken und Metallschlägen, Lager mit gezupften Arpeggios, Horn,
  Marschtrommel und Pauke. Die Kampfintensität (Gegner in der Nähe, Halteziele, Schaden) blendet Schichten ein;
  die Melodie ist ein Zufallsgang über die Tonleiter des Levels. Noten werden auf der Audio-Uhr vorausgeplant.
- **Laser-Sounds (`audio.ts`):** jede Waffe hat ein eigenes Profil (Tonhöhen-Sweep, FM-Brummen, Filter, Schichten).
- **Grafikstufen (`RenderQuality`):** ab „medium“ Bloom, Filmlook (Korn, Schärfen, leichte chromatische Aberration)
  und volumetrische Sonnenstrahlen (nur der Lichtpass in reduzierter Auflösung); ab „high“ zusätzlich SSAO.
  Alle Canvas-Texturen erhalten abgeleitete Normal Maps, damit Risse, Planken und Platten Relief zeigen.
- **Eingabe:** Tastatur und Controller melden Tasten an dieselbe `ActionMap` (`KeyR`, `Pad:X`, …);
  Sticks werden analog gelesen.

## 6. Geplante Architektur (noch nicht implementiert)

### 6.1 Multiplayer (Phase 4)

- Colyseus über WebSockets, 2–32 Spieler/Raum, Server-Tick zunächst 20–30 Hz (zu messen, nicht fix).
- Client sendet nur `MoveIntent` + Sequenznummer; Server führt `stepCharacter` autoritativ aus.
- Client-Prediction mit denselben Funktionen, Reconciliation bei Abweichung, Interpolation für Fremdspieler.
- Delta-basierte Zustandsübertragung (Colyseus Schema), Wiederverbindung mit Session-Token.

### 6.2 KI-System (Phase 5)

- Agenten: World Builder, Character Builder, NPC Intelligence, Game Designer, Quality Controller.
- Ausschließlich serverseitig, asynchrone Jobs, Ausgaben gegen strukturierte Schemas validiert.
- KI erzeugt **Weltdefinitionen/Parameter**, die deterministische prozedurale Generatoren ausführen.
- NPC-Grundverhalten (Behavior Trees, Utility AI, Tagesabläufe) läuft lokal ohne KI-API.
- Provider austauschbar; Claude API als erster Provider. Schlüssel nur in Server-Umgebungsvariablen.

### 6.3 Backend & Persistenz (Phase 6)

Node.js + Fastify + PostgreSQL (Tabellen gemäß Spezifikation: users, player_profiles, worlds, world_regions,
characters, npc_memories, world_events, inventories, multiplayer_sessions, save_states, assets).
Große Assets in Object Storage/CDN, nicht in der Datenbank. Redis erst bei nachgewiesenem Bedarf.

### 6.4 Plattform-Modell

Ein Engine-Kern, mehrere Spiele unter `games/` mit eigener Konfiguration (Regeln, Assets, Welten).
Wird eingeführt, sobald es ein zweites Spiel gibt.
