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
apps/game-client            Komposition: Szene, Eingabe → Intent, HUD, Debug-API, Netz-Sitzung (Colyseus-SDK)
apps/game-server            Colyseus: Raum „world“, autoritative Simulation, Zustand per Schema
   │
   ├── @reality/netcode            Protokoll, Rate-Limit, Vorhersage/Abgleich, Interpolation – Client UND Server
   ├── @reality/test-world         Testwelt als Daten + Dorfbewohner-Simulation – Client UND Server
   │
   ├── @reality/web-runtime        Browser-Plattform: Babylon.js, WebGPU/WebGL 2, Qualität, Kamera, Input-Adapter
   │        │
   ├── @reality/shared-game-logic  Spielregeln (Charakterbewegung, Kollision) – Client UND Server
   ├── @reality/world-engine       Weltplanung aus Seed: Biome, Vegetation, Bodenbewuchs, Felsen, Dorf – Client UND Server
   ├── @reality/terrain-engine     Gelände aus Seed: Rauschen, Höhenfeld, Mesh-Daten – Client UND Server
   │        │
   └────────┴── @reality/engine-core  ECS, Fixed-Step-Loop, Events, Mathe, Seeds, Diagnose, Qualitätslogik
```

| Paket | Status | Inhalt | Darf importieren |
|---|---|---|---|
| `@reality/engine-core` | implementiert | `World` (ECS), `CoreEngine`, `FixedStepClock`, `EventBus`, `Random` (Seeds), `Vec3`, `FrameStats`, `QualityController`, `ActionMap`, `Transform`, `rayAabbDistance`, `WorldClock` (Spielzeit, Zeitraffer) | nichts |
| `@reality/shared-game-logic` | implementiert | `stepCharacter` (Bewegung, Sprung, Gravitation, Bounds), Kreis-vs-AABB-Kollision, Bewegungssystem, Kampfregeln (`HealthC`, `applyDamage`, Schild-/Heil-Regeneration, Wiederbeleben), Geometrie (Sichtlinie, Strahl vs. Box/Kugel) | engine-core |
| `@reality/web-runtime` | implementiert | `createRenderEngine` (WebGPU → WebGL 2), `BrowserRuntime`, `RenderQuality` (Sichtweiten-Deckel `limitViewDistance`, `excludeFromSunShafts`, Stufen-Anpassung je Spiel `setProfileOverrides`/`tunedProfile`, `shadows.pcfQuality`), `DaylightEnvironment` (Tag-Nacht: Licht, Nebel, Himmelskuppel, Sonne/Mond, gedrosselte Cubemap-Neuberechnung), `dayCycle` (Sonnen-/Mondstand, Himmelszustand je Sonnenhöhe – reine Mathematik, getestet), `skyDome` (Kuppel- und Wolkenkappen-Geometrie, Himmelsfarbe je Blickrichtung, Wolken- und Scheibentexturen – rein, getestet), `ThirdPersonCamera` (Gelände- und Hindernis-Abstand), `FirstPersonCamera` (Pointer Lock, Rückstoß, Wackeln, Head-Bob), `KeyboardInput`, `GamepadInput` (Standard-Belegung, Totzonen, Vibration), `createNormalMap` (Normal Maps aus Canvas-Texturen), `createFoliageTexture` (Blatt-Atlas aus festem Seed, Layout als Parameter), `RenderSync`, `PerformanceOverlay` | engine-core, @babylonjs/core |
| `@reality/terrain-engine` | implementiert (Phase 2) | `createNoise2D`, `fbm`, `HeightField` (`heightAt` = exakt die gerenderten Dreiecke), `generateTerrain` (mit `flatZones` zum Einebnen, z. B. fürs Dorf), `buildTerrainMeshData`, `buildTerrainChunkData`/`chunkEdgeError`/`chooseChunkLevel` (Chunks mit Detailstufen und Schürzen) | engine-core |
| `apps/game-client` | implementiert | Testwelt (Meilenstein 1, ab Phase 2 mit Gelände) | alle obigen |
| `apps/kohorte-neun` | implementiert (Missionen 1–3) | Ego-Shooter: Trupp- und Gegner-KI über `MoveIntent`, Projektile, Granaten, Missionsziele, HUD, Musik, Controller; Mission 1 im Dschungeltal aus `terrain-engine` + `world-engine`; Foto-Materialien der Engine (gemeinsamer `publicDir` mit dem Game-Client); Regenwald-Bäume aus `world-engine` mit Blattkarten-Kronen; Trupp, Trooper und Brute als Skelett-Figuren aus `character-engine` (`soldierBody`: Rüstung, Helm und Waffen an Knochen gebunden, Haltepose der Arme; `SoldierFigure`: Locomotion); Shader-Vorwärmen (`prewarm`); WebGL-2-Rückfall bei WebGPU-Fehlern | engine-core, shared-game-logic, web-runtime, terrain-engine, world-engine, character-engine |
| `apps/game-server` | geplant (Phase 4) | Colyseus-Räume, autoritative Simulation | engine-core, shared-game-logic |
| `@reality/shared-game-logic` | implementiert | `stepCharacter` (Bewegung, Sprung, Gravitation, Bounds), Kreis-vs-AABB-Kollision, Figuren gegeneinander (`separateCharacters`), Bewegungssystem | engine-core |
| `@reality/web-runtime` | implementiert | `createRenderEngine` (WebGPU → WebGL 2), `BrowserRuntime`, `RenderQuality`, `DaylightEnvironment` (Tag-Nacht: Licht, Nebel, Himmelskuppel, Sonne/Mond, gedrosselte Cubemap-Neuberechnung), `dayCycle` (Sonnen-/Mondstand, Himmelszustand je Sonnenhöhe – reine Mathematik, getestet), `skyDome` (Kuppel- und Wolkenkappen-Geometrie, Himmelsfarbe je Blickrichtung, Wolken- und Scheibentexturen – rein, getestet), `ThirdPersonCamera` (Gelände- und Hindernis-Abstand), `KeyboardInput`, `RenderSync`, `PerformanceOverlay` | engine-core, @babylonjs/core |
| `@reality/terrain-engine` | implementiert (Phase 2) | `createNoise2D`, `fbm`, `HeightField` (`heightAt` = exakt die gerenderten Dreiecke), `generateTerrain` (mit `flatZones` zum Einebnen, z. B. fürs Dorf), `buildTerrainMeshData`, `buildTerrainChunkData`/`chunkEdgeError`/`chooseChunkLevel` (Chunks mit Detailstufen und Schürzen) | engine-core |
| `apps/game-client` | implementiert | Testwelt (Meilenstein 1, ab Phase 2 mit Gelände, Aufbau aus `@reality/test-world`); Mehrspieler über `?server=` (`NetSession`: Beitritt/Wiederverbindung, Spuren je Fremdfigur; `RemotePlayers`); Foto-Materialien (`photoMaterials`: CC0-Texturen aus `public/textures`, `planarUv`, Texturdetail je Qualitätsstufe), Wald aus der Baumgeometrie der World Engine und dem Blatt-Atlas der Web-Runtime (`trees`), Dorfbewohner (`Villagers`: NPC-Entitäten und Figuren – bewegt von der lokalen `VillagerSim` oder vom Serverstand) | alle obigen |
| `tools/textures` | implementiert | `fetch_textures.py`: lädt die CC0-Texturen von Poly Haven (MD5-geprüft), skaliert und normiert sie | – |
| `apps/game-server` | implementiert (Phase 4) | Colyseus 0.18 (`@colyseus/core`, WebSocket-Transport, Schema 5): `WorldRoom` (60-Hz-Simulation über `WorldSimulation`, 20-Hz-Patches, Eingaben → `CommandQueue`/`InputGate`, Wiederverbindung 30 s, Weltname als Matchmaking-Filter, Einstellungen nur serverseitig), `createGameServer` (optional statischer Client, `/health`) | engine-core, shared-game-logic, npc-intelligence, netcode, test-world |
| `@reality/test-world` | implementiert (Phase 4) | `planTestWorld(seed)`: Gelände, Dorf, Biome, Bäume, Felsen, Säulen, Tor, Kisten, PBR-Kugeln, Kollisionsboxen in fester Reihenfolge, Bewegungsregeln; `VillagerSim` (Dorfbewohner ohne Grafik: Gehirn + `stepCharacter`), `separateAll`, `nearestNpc` | engine-core, terrain-engine, world-engine, shared-game-logic, npc-intelligence |
| `@reality/netcode` | implementiert (Phase 4) | Protokoll (`InputCommand`, `ClientMessage`, `sanitizeBatch`), `CommandQueue` + `InputGate` (Rate-Limit), `Predictor` (Vorhersage + Abgleich), `CorrectionSmoother`, `SnapshotBuffer` + `lerpCharacter` (Interpolation), `ServerClock`. Ohne Transport und ohne Rendering | engine-core, shared-game-logic |
| `apps/backend-api` | geplant (Phase 6) | Fastify, Accounts, Spielstände | – |
| `apps/reality-editor` | geplant (Phase 7) | Reality Studio | – |
| `RenderOrder`, `GpuTimer` (in web-runtime) | implementiert | Opaque-Sortierung vorne → hinten mit Ebenen (Gelände, Himmel zuletzt); GPU-Zeit pro Frame über Timestamp-/Timer-Queries | – |
| `@reality/world-engine` | teilweise (Phase 2) | `scatterPoints` (Jitter-Raster, je Zelle eigener Seed → chunk-stabil), `planTrees` (Waldflecken, Höhe, Hangneigung, Ausschlusszonen), `groupIntoTiles`/`distanceToTile` (Kacheln für Culling und Streaming), `planVillage`/`houseBounds` (Häuser an zwei Straßen, Brunnen; Höhe aus dem Gelände), `planGroundCover` (Gras/Blumen je Rechteck, kachelunabhängig), `BiomeMap` (Wiese/Wald/Hochland-Anteile; steuert Bäume, Gras, Felsen, Bodenfarbe), `planBoulders`, Baumgeometrie (`buildTreeGeometry`: Nadel-/Laubbaum, `buildTropicalTreeGeometry`: Regenwald-Baum mit Brettwurzeln und Schirmkrone / Unterholz; Rindenröhren + Blattkarten, Atlas-Layout `FOLIAGE_REGIONS`); geplant: Höhenfeld-Streaming. Nur Daten, kein Rendering | engine-core, terrain-engine |
| `@reality/character-engine` | implementiert (Phase 3) | `CharacterDna` (`dnaFromSeed`, `parseDna`), Skelett (`BONES`, `BONE_PARENT`, `rigDimensions`, `solvePose` – Vorwärtskinematik), `Locomotion` (State Machine idle/walk/run/jump/fall/land, Überblendung, Schrittphase), Posen (`animate`, Boden-Ausrichtung), `buildBodyGeometry` (glatter Körper aus Querschnittsringen mit Gesicht, Händen und Schuhen; 2 Knochen-Einflüsse je Vertex für weiche Gelenke). Nur Daten und Mathematik, kein Rendering; die Babylon-Anbindung (`CharacterView`) liegt im Client | engine-core |
| `@reality/npc-intelligence` | implementiert (Tagesabläufe) | Orte und Wegenetz des Dorfs (`buildVillageNav`, `NavGraph` mit A*), Tagespläne (`ScheduleEntry`, `scheduleIndexAt`), `NpcBrain` (Zustandsautomat drinnen / unterwegs / steht, liefert eine Bewegungsabsicht für `stepCharacter`), `defaultVillagers` (fünf Dorfbewohner). Ohne Renderer und ohne KI-Aufrufe; Behavior Trees / Utility AI noch geplant | engine-core, world-engine |
| `packages/physics` | geplant | Rapier (WASM) hinter einer Physics-Schnittstelle | engine-core |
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

**Babylon-Fassade:** Sämtlicher Code importiert Babylon ausschließlich über `@reality/web-runtime/babylon`
(`packages/web-runtime/src/babylon.ts`). Dort wird jedes Feature einzeln aus seinem Babylon-9-Modul importiert
(statt des Gesamtpakets). Ergebnis: Initial-Download 466 KB gzip statt 1.622 KB; Shader werden je Backend
(GLSL oder WGSL) erst bei Bedarf nachgeladen. Neue Babylon-Features werden nur dort ergänzt.
Die Variante `babylon.global.ts` liefert dieselben Symbole aus dem globalen UMD-Build (Build-Modus `cdn`,
siehe README); ein Unit-Test stellt sicher, dass beide Fassaden dieselben Exporte haben.

Es werden nur Babylon-Kernfeatures mit nativen WGSL-Shadern verwendet (PBR, Standard, Post-Processing,
Cascaded Shadows). Dadurch muss Babylon unter WebGPU **keine** GLSL-Konverter (glslang/twgsl) vom CDN laden.

### 4.2 Rendering

| Feature | Umsetzung | Status |
|---|---|---|
| PBR | `PBRMaterial` (Albedo, Roughness, Metallic) | ✅ |
| Umgebungslicht/Reflexionen | Gradient-Himmelskuppel; dieselbe Verlaufsfunktion (`skyGradient.ts`) erzeugt auf der CPU eine 64²-Cubemap, die einmalig per `HDRFiltering` (GGX) vorgefiltert wird. Keine `ReflectionProbe` – deren Render-Target-Cubemap verursachte dunkle Einzelpixel auf rauen PBR-Flächen (siehe ROADMAP) | ✅ |
| Schatten | `CascadedShadowGenerator`, PCF, Kaskaden/Auflösung je Qualitätsstufe | ✅ |
| HDR, Tonemapping, Bloom | `DefaultRenderingPipeline` (HDR, Tonemapping Khronos PBR Neutral, Bloom ab „high“) | ✅ |
| Antialiasing | MSAA 4× (high/ultra) bzw. FXAA (low/medium) | ✅ |
| Instancing | Kisten als GPU-Instanzen einer Quell-Mesh | ✅ |
| Frustum Culling | Babylon-Standard; statische Meshes mit `freezeWorldMatrix()` | ✅ |
| Nebel / Sichtweite | Exp²-Nebel + Far-Plane je Qualitätsstufe | ✅ |
| Ambient Occlusion, LOD, Occlusion Culling | – | geplant (Phase 2) |
| Asset-Loading glTF/KTX2 | – | geplant (Phase 2/3) |

### 4.3 Adaptiver Qualitätsmanager

- `QualityController` (engine-core, reine Logik, getestet): beobachtet Frametimes in Fenstern zu 90 Frames,
  stuft bei p90 > 1,2 × Budget herunter, erst nach 3 Fenstern mit p90 < 0,6 × Budget wieder herauf; Cooldown gegen Pendeln.
  Weil Frametimes an VSync gebunden sind, zusätzlich **Probe-Aufstieg**: nach 20 stabilen Fenstern (p90 ≤ 1,1 × Budget)
  Versuch der nächsten Stufe; scheitert er, Rückkehr und verdoppelte Wartezeit für diese Stufe (max. 8×).
- `QUALITY_PROFILES` (web-runtime, reine Daten): Pixel-Ratio-Deckel, Renderskalierung, Schatten, MSAA/FXAA, Bloom, Sichtweite.
- `RenderQuality.apply(tier)` setzt das Profil in Babylon um (Schatten-Generator wird nur bei Änderung neu gebaut).
- Starttier konservativ per `pickInitialTier` (Backend, mobil, CPU-Kerne). Manuell: `?quality=` oder Taste **Q**.

### 4.4 Eingabe

`ActionMap` (engine-core) bildet physische Tasten und analoge Achsen (`KeyboardEvent.code`, layoutunabhängig – WASD funktioniert
auch auf QWERTZ/AZERTY) auf benannte Aktionen ab. Der Spieler-Input wird im Fixed-Step zu einem
`MoveIntent` übersetzt. Auf Touch-Geräten liefert `TouchControls` (web-runtime) einen virtuellen Stick
(analoge Achse, Vollausschlag = Rennen), eine abschaltbare Sprung-Taste, Halte-Knöpfe (`addActionButton`) und für Ego-Spiele eine Wischfläche zum Zielen (`onLook`); Tastatur und Touch speisen dieselben Aktionen.
**Dieser Intent ist später genau das, was an den autoritativen Server geschickt wird.**

## 5. Gemeinsame Spiellogik (`shared-game-logic`)

`stepCharacter(transform, body, motor, intent, env, dt)` ist deterministisch (Unit-Test prüft Bit-Gleichheit)
und hängt weder von Babylon noch vom DOM ab. Darauf beruhen Client-Prediction und
Server-Reconciliation (Phase 4, siehe 6.1). Die einfache Kreis-vs-AABB-Kollision ist ein Prototyp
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
  Bäume, Farne, Felsen, Moos, Partikel und Geschosse sind Thin Instances (je Sorte und Kachel ein Draw Call);
  alle Ruinenwände sind ein einziges Mesh.
- Keine externen Assets: alle Texturen werden zur Laufzeit auf Canvas gezeichnet, Sounds per WebAudio synthetisiert.
- **Gelände (Mission 1):** `jungleTerrain.ts` beschreibt das Tal als reine Höhenfunktion (Rauschen aus der
  `terrain-engine`, Bergkämme außerhalb des Spielrechtecks, Terrassen unter Ruinen/Zielen – sich berührende
  Terrassen teilen eine Höhe). Daraus entstehen `HeightField` und Mesh; `MissionWorld.groundAt` liefert die
  Bodenhöhe an Bewegungssystem, Geschosse, Granaten (Abprall am Hang), Schuss-Strahl (Abtasten + Bisektion),
  Kamera, Marker und Modelle. Kollider stehen auf dem Gelände (Unterkante unter dem tiefsten Punkt).
  Flache Missionen liefern 0 – derselbe Code.
- **Himmel:** alle Missionen nutzen `DaylightEnvironment` mit fester Uhrzeit (Dschungel 8:42 in den Tropen,
  Lager Sonnenuntergang); eine Missionsfunktion stimmt danach Nebel und Licht nach (Dunst im Dschungel,
  Deckenlicht im Bunker, wo Kuppel und Wolken ausgeblendet sind).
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
- **Eingabe:** Tastatur, Controller und Touch-Knöpfe (`TouchControls`: `TouchFire`, `TouchReload`, …, Stick als `TouchStickX/Y`) melden an dieselbe `ActionMap` (`KeyR`, `Pad:X`, …);
  Sticks werden analog gelesen.

## 6. Geplante Architektur (noch nicht implementiert)
## 6. Netz, KI, Backend (6.1 implementiert, Rest geplant)

### 6.1 Multiplayer (Phase 4) – implementiert

```
Client (60 Hz fest)                                   Server (Raum „world“, 60 Hz fest)
 Eingabe → MoveIntent → Befehl #n ──(30 Hz, Bündel)──▶ CommandQueue → InputGate → stepCharacter
 sofort lokal: stepCharacter (Vorhersage)             Dorfbewohner (VillagerSim), Weltuhr, Abstoßung
 ◀──────────── Zustand (Schema-Deltas, 20 Hz): Spieler (float64 + ack), NPCs (float32), Uhr, Tick ──
 eigener Spieler: Serverstand + Befehle > ack erneut anwenden (Abgleich), Sprung weich ausgleichen
 andere Spieler, NPCs: SnapshotBuffer nach Serverzeit (tick/60), gezeichnet 100 ms in der Vergangenheit
```

- Gleiche Welt auf beiden Seiten: `planTestWorld(seed)` liefert dieselben Kollisionsboxen in derselben Reihenfolge,
  der Client übernimmt die Saat vom Server.
- Der Server wendet je Spieler die Befehle in `seq`-Reihenfolge an, genau einmal, im Mittel höchstens einen pro
  Schritt (`InputGate`, Puffer 30) und bestätigt den letzten (`ack`). Ohne fremde Einflüsse ist die Vorhersage
  exakt (Tests: Abweichung < 10⁻⁹ m); Stöße durch andere Figuren kennt nur der Server, sie erscheinen als Korrektur.
- Wiederverbindung: Abbruch ohne Abmeldung → `onDrop` hält den Platz 30 s; das SDK verbindet selbst neu, ein neu
  geladener Tab nutzt das Token aus `sessionStorage` (`client.reconnect`), der Client nummeriert ab `ack` weiter.
- Einstellungen (Saat, Startzeit, Größe) nur serverseitig (`worldRoomWith`); Clients wählen höchstens einen
  Weltnamen (`?room=`, Matchmaking-Filter).
- Noch nicht: Interessensbereiche, Anmeldung, Lastmessung, Lag-Kompensation (keine Treffer-Abfragen vorhanden).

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
