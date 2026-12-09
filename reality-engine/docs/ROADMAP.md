# REALITY ENGINE – Roadmap

Regel: Kein neues großes System, bevor der vorherige Meilenstein im Browser getestet ist.

## Phase 1 – Core Foundation  ✅ abgeschlossen (2026-12-09)

| Ziel | Status |
|---|---|
| pnpm-Monorepo, TypeScript strict, Vite, Vitest, Playwright | ✅ |
| Engine-Kern: ECS, Fixed-Step-Loop, Events, Seeds, Diagnose | ✅ |
| Babylon.js-Runtime mit WebGPU → WebGL-2-Fallback | ✅ (WebGL 2 im Container getestet; WebGPU auf echter Hardware bestätigt: Intel Gen-11, Chrome) |
| Adaptive Qualitätsstufen | ✅ (inkl. Probe-Aufstieg bei VSync-Begrenzung, siehe unten) |
| Erste interaktive 3D-Szene: Spielfigur, Third-Person-Kamera, PBR, Schatten | ✅ |
| Build- und Testsystem (`pnpm check`, `pnpm test:e2e`) | ✅ |
| Touch-Steuerung (virtueller Stick, Sprung-Taste) | ✅ (emuliert getestet) |
| Bundle-Größe: gezielte Babylon-Imports | ✅ 478 KB statt 1.622 KB gzip initial |
| Build-Variante `cdn` (Babylon per SRI-gepinntem CDN-Script) | ✅ |
| Umgebungsbeleuchtung ohne Pixelartefakte (CPU-Himmels-Cubemap, einmalig vorgefiltert) | ✅ (WebGL 2 im Container, WebGPU auf echter Hardware bestätigt) |

**Abnahme:** Szene, Steuerung und Kamera vom Nutzer auf echter Hardware getestet („Steuerung fühlt sich gut an“).
**Noch offene Querschnitts-Tests (blockieren Phase 2 nicht):** Firefox, Safari, Touch auf echtem Gerät.

**Ergebnis echte Hardware (WebGPU, Intel Gen-11 iGPU, Chrome):** Stufe medium (automatisch gewählt) 60 FPS,
16,7 / 18,2 ms (⌀ / p95). Stufe high 55 FPS, p95 33,5 ms; ultra 30 FPS, 33,6 / 60,3 ms – für diese iGPU zu schwer, medium ist die richtige Wahl.
Nach dem Umgebungslicht-Fix: medium 59 FPS, 16,8 / 18,2 ms; Kugeln auf ultra ohne dunkle Pixel.

**Dunkle Einzelpixel – Ursache und Fix:** Die frühere Vermutung „SwiftShader-Artefakt“ war falsch: Die Pixel traten auch
auf echter GPU unter WebGPU auf. Eingegrenzt per Bisektion und Babylon-PBR-Debugmodi: Schatten, Bias, MSAA, Bloom,
HDR/Tonemapping, Normalen und Mipmaps sind unschuldig; der Fehler steckt bereits im Sample der Umgebungs-Radiance
(Debugmodus 41). Er tritt nur mit der `ReflectionProbe`-Render-Target-Cubemap als `environmentTexture` auf – auch nach
GGX-Vorfilterung, die Texel selbst sind sauber (kein NaN/Inf). Mit einer auf der CPU erzeugten Cubemap gleichen Inhalts
verschwinden sie. Lösung: `DaylightEnvironment` erzeugt die Himmels-Cubemap deterministisch auf der CPU aus demselben
Farbverlauf wie die Himmelskuppel (`skyGradient.ts`) und filtert sie einmalig per `HDRFiltering` vor; bis dahin bzw.
bei Fehlschlag bleibt das Umgebungslicht aus. Nebeneffekt: Reflexionen zeigen jetzt korrekt Himmel oben, Boden unten.

**Adaptive Qualität und VSync:** Gemessen wird die Zeit zwischen Frames, die an VSync gebunden ist (60 Hz: ≥ 16,7 ms).
Das Kriterium „deutlich unter Budget“ greift dort nie. Beobachtet auf echter Hardware: nach dem Gelände-Update stufte die
Automatik einmal auf low herunter und blieb dort. Lösung (umgesetzt): **Probe-Aufstieg** – nach 20 stabilen Fenstern
(≈ 30 s, p90 ≤ 1,1 × Budget) wird die nächste Stufe versucht; ist sie zu langsam, geht es zurück, und die Wartezeit für
diese Stufe verdoppelt sich (bis 8×). Die Diagnoseanzeige zeigt den letzten automatischen Wechsel samt Grund und p90.
Präzisere Alternative für später: GPU-Zeit per WebGPU-Timestamp-Queries.

**Schwarzer Frame beim automatischen Wechsel (behoben):** Auf echter Hardware wurde der Bildschirm beim Wechsel
medium → low kurz schwarz. Ursache: Der Wechsel wurde im Frame *nach* `scene.render()` angewandt; die neue
Auflösungsstufe ändert die Canvas-Größe, das leert die Canvas, und der Browser zeigte diesen leeren Frame an
(nachgewiesen im Container: Canvas-Alpha 0 im Frame nach dem Wechsel). Jetzt wird die Entscheidung vorgemerkt und zu
Beginn des nächsten Frames vor dem Rendern angewandt – im selben Test kein leerer Frame mehr. Manuelles Umschalten (Q)
war nicht betroffen, weil es außerhalb des Render-Frames passiert. Das Overlay zeigt die letzten zwei automatischen
Wechsel mit Zeitpunkt („@37 s“), damit sich Probe-Versuche von echter Überlast unterscheiden lassen.

## Phase 2 – World Engine  ← aktuell

| Ziel | Status |
|---|---|
| Paket `@reality/terrain-engine`: Seed-Rauschen (deterministisch, ohne `Math.sin`/`hypot`), Höhenfeld, Mesh-Daten | ✅ |
| Gelände 480 × 480 m (2-m-Raster): flaches Plateau um den Spawn, Hügel, Bergkranz am Horizont | ✅ |
| Spielfigur läuft auf dem Gelände (`groundHeight`), Boden-Snap bergab, Sprung am Hang | ✅ |
| Kamera bleibt über dem Gelände (Neigung wird begrenzt, Nutzerneigung wird gemerkt) | ✅ |
| Objekte (Säulen, Tor, Kisten) stehen auf dem Gelände; Spielbereich ±100 m | ✅ |
| Paket `@reality/world-engine`: Baumplanung aus Seed (Waldflecken, Baumgrenze, Hangneigung, Ausschlusszonen) | ✅ |
| Wald: ~1 650 Bäume (Nadel/Laub) als Thin Instances, Stamm-Kollision im Spielbereich | ✅ |
| Wald in 48-m-Kacheln (Sichtkegel-Culling, je Kachel ein Draw Call pro Baumart); Schatten nur von Kacheln im Schattenbereich | ✅ |
| Gras und Blumen (`planGroundCover`): globales Zellraster → jede Kachelung liefert dieselben Büschel; Wiesenflecken, weniger im Wald, keine an steilen Hängen/in der Höhe, trockener Farbton an Hängen | ✅ |
| Bodenbewuchs in 16-m-Kacheln um die Kamera nachgeladen (max. 2 Kacheln/Frame, ≈ 1 ms je Kachel), Thin Instances, keine Schatten; Reichweite/Dichte je Stufe (low 20 m/45 %, medium 30 m/70 %, high 45 m, ultra 60 m); zum Rand hin weich ausgedünnt statt Aufploppen | ✅ |
| Taste G / Touch-Knopf „Gras“ schaltet den Bewuchs zum Vergleich ab; Overlay zeigt Büschel und Kacheln | ✅ |
| Biom-Karte (`BiomeMap`): Wiese, Wald, Hochland als Anteile (Summe 1) aus Höhe + Rauschen; Hochland auch als Felsflecken auf Hügeln; Spawn und Dorf sind Lichtungen (Wiese) | ✅ |
| Biome steuern Bäume (dicht im Wald, vereinzelt auf Wiesen, wenige Nadelbäume im Hochland), Gras (dünn im Wald, trocken im Hochland, Blumen nur auf Wiesen) und die Bodenfarbe (dunkler Waldboden, ockerfarbenes Hochland) | ✅ |
| Felsbrocken (`planBoulders`): vor allem im Hochland, viele kleine, einige große; verbeultes Ikosaeder, hart schattiert; 48-m-Kacheln mit Thin Instances, Schatten nur nah; Box-Kollision im Spielbereich | ✅ |
| Wald und Felsen teilen sich die Kachel-/Schattenlogik (`TiledInstances`) | ✅ |
| Dorf aus Seed (`planVillage`): zwei Straßen mit Platz und Brunnen, 8–24 Häuser (bei Standard-Seed 9), Türen zur Straße, ohne Überlappung | ✅ |
| Gelände unter dem Dorf eingeebnet (`flatZones`, weicher Übergang); Erdweg vom Spawn ins Dorf; Bäume und Kisten ausgespart | ✅ |
| Dorf als ein Mesh (ein Draw Call, Vertex-Farben); Box-Kollision je Haus und am Brunnen | ✅ |
| Kamera rückt vor Häuser/Brunnen, wenn sie dahinter stünde, und gleitet danach weich zurück (`obstacleDistance`) | ✅ |
| Gelände in 6 × 6 Chunks à 80 m; Detailstufe je Chunk nach Kameraabstand (2/4/8/16-m-Raster bis 50/120/220 m, darüber gröbste), Wechsel mit 10 m Hysterese, max. 2 Umbauten pro Frame | ✅ |
| Volle Auflösung immer unter der Figur (Chunk-Abstand 0 → Stufe 0) – Figur steht exakt auf dem gezeichneten Boden; bei Stufe 0 sind die Chunks dreiecksgenau das frühere Gesamt-Mesh (Unit-Test) | ✅ |
| Schürzen an Chunk-Rändern, Tiefe = gemessener größter Randversatz der gröbsten Stufe + 0,3 m → keine Risse zwischen Stufen | ✅ |

**Bekannte Grenzen:** keine Steigungsbegrenzung (die Figur läuft jede Steigung hinauf); das Gelände ist ein einziges
Mesh (58 000 Vertices) ohne LOD und wird immer ganz gezeichnet; auf Stufe low (ohne Schatten) ist das Relief schwächer
lesbar – Vertex-Tönung an Hängen und in der Höhe hilft nur teilweise.
Dorf: Häuser sind geschlossene Blöcke (keine Innenräume, Türen sind nur Farbflächen); alle Häuser achsparallel;
Wegeführung nur als Bodentönung, kein eigenes Mesh. Messung der Dorf-Kosten auf echter GPU steht aus.
Gras: kein Wind (bräuchte eigenen Vertex-Shader für WebGL und WebGPU; WGSL lässt sich im Container nicht prüfen);
Ausdünnung pro Kachel, daher leichte Dichtesprünge an Kachelgrenzen im Randbereich; die Figur drückt das Gras nicht nieder.
Kosten im Software-Renderer des Containers (medium, Spawn): 232 → 292 ms/Frame mit Gras (+26 %); echte GPU: Messung mit G steht aus.
Gelände-LOD: am Spawn 16,4 k statt 58 k Vertices; im Container unverändert ≈ 295 ms/Frame (dort begrenzt die Pixellast, nicht die Vertices).
Das Höhenfeld selbst wird weiter beim Start ganz erzeugt (≈ 58 k Werte); gestreamt wird nur das Render-Mesh. Für eine größere Welt
muss als Nächstes auch das Höhenfeld chunkweise entstehen. Bäume weit weg stehen auf dem feinen Höhenfeld, das grobe Mesh kann dort
leicht darüber oder darunter liegen (nur in großer Entfernung sichtbar).
Biome: Übergänge nur weich überblendet, keine eigenen Grenzobjekte; Felsen haben eine einzige Grundform (Vielfalt durch
Größe/Drehung/Streckung); die Kamera fährt durch Felsen (Kamera-Kollision nur mit Häusern und Brunnen); Gras wächst
auch unter Felsen (vom Fels verdeckt). Der Spielbereich (±100 m) ist flach (−8 … +6 m), das „Hochland“ dort sind
Felsflecken auf Hügeln; echtes Höhen-Hochland liegt im Bergkranz außerhalb.
Bäume: noch kein LOD; die Kamera kann durch Kronen und Stämme fahren (bewusst: Kamera-Kollision nur mit Häusern und Brunnen, sonst springt sie im Wald); Kollision nur am Stamm (Box), Kronen sind nicht begehbar. Planung aller Bäume dauert ≈ 15 ms beim Laden.

**Wald-Performance:** Die erste Fassung (ein Mesh je Baumteil über die ganze Welt) kostete auf echter Hardware
(WebGPU, Intel Gen-11) auf medium 42 FPS, 23,7 / 50,1 ms statt 59–60 FPS; die Automatik stufte auf low ab. Ursache
laut Messung: nichts war cullbar, und beide Schattenkaskaden zeichneten jeden Baum. Nach Kachelung + Zusammenführen
von Stamm und Krone (Vertex-Farben) + Schatten nur im Nahbereich sinkt die Indexlast des Waldes am selben Standort
von 723 k auf 111 k (−85 %); im Software-Renderer des Containers sinken die Wald-Mehrkosten pro Frame etwa um die Hälfte.
Messung auf echter GPU steht aus.

**Feldtest danach (WebGPU, Intel Gen-11):** Automatik startete auf high, ging nach 4 s auf medium (51 ms, noch in der
Ladephase) und nach 11 s auf low (34 ms). Fest auf medium im Wald: 47 FPS, 21,4 / 35,6 ms – medium liegt dort knapp
über dem 60-FPS-Budget; mit VSync wird jeder Frame über 16,7 ms auf 33 ms gestreckt. Darauf:
- **Aufwärmphase:** die ersten 3 Messfenster nach dem Start zählen nicht (Shader-Kompilierung, Uploads).
- **Zeichenreihenfolge vorne → hinten** für undurchsichtige Objekte, Gelände und Himmel zuletzt (`RenderOrder`).
  Babylon sortiert standardmäßig nach Material, das Gelände wurde zuerst schattiert und dann von jedem Baum überdeckt.
  Babylon berechnet `_distanceToCamera` nur für transparente Objekte – die Distanz wird deshalb selbst berechnet.
  Container (Software-Rendering) an derselben Waldposition: 299 → 236 ms/Frame (−21 %), an (−40, −5): 274 → 238 ms.
  Taste O schaltet zum Vergleich auf die Material-Reihenfolge zurück.
- **GPU-Zeit im Overlay** über WebGPU-Timestamp-Queries (WebGL: Timer-Query, falls vorhanden; im Container nicht).
  Anders als die Bildzeit ist sie nicht auf den VSync-Takt gerundet. Messung auf echter GPU steht aus.
  Apple-GPU (Safari, WebGPU): Feature gemeldet, aber keine Werte – Overlay zeigt „keine Werte“.
- **Entscheidung des Nutzers: medium halten.** Auf medium stuft die Automatik erst ab, wenn der *Durchschnitt* unter
  40 FPS fällt (`holdTier: 'medium'`, `holdFps: 40`); ~45–50 FPS dort spielen sich besser als low. Über medium gilt
  weiter das strenge 60-FPS-Ziel, hochgestuft wird nur, wenn eine Stufe stabil 60 FPS hält.
- **Touch:** Leiste „Qualität / Reihenfolge / Diagnose“ ersetzt Q / O / F3 auf Handy und Tablet; hochkant unter dem Titel.
  Handy (Apple-GPU, WebGPU): Automatik hat sich per Probe bis high hochgearbeitet, 54–60 FPS.

## Spiele auf der Engine

| Ziel | Status |
|---|---|
| Erstes Spiel auf der Engine: Kohorte Neun II, Mission 1 (Ego-Kamera, Kampfregeln, Trupp-KI) | ✅ (im Browser getestet) |
| Kohorte Neun II: Missionen 2 und 3 (Bunker mit Türen, Lager mit Rettung), Treffer-Aufblitzen, adaptive Musik, `GamepadInput` | ✅ (im Browser getestet, Controller mit simuliertem Gamepad) |
| Kohorte Neun II auf die Engine-Version aus Phase 2/3 gehoben: Babylon nur noch über die Fassade `@reality/web-runtime/babylon` (Bundle 7,0 → 2,25 MB, CDN-Variante wie beim Game-Client), Himmel aus `DaylightEnvironment` (Kuppel, Wolken, Sonne je Tageszeit) für alle drei Missionen, Front-to-Back-Reihenfolge (`RenderOrder`) | ✅ (im Browser getestet) |
| Mission 1 neu gebaut: Dschungeltal als Höhenfeld (`terrain-engine`: `HeightField`, `buildTerrainMeshData`) mit Hügelboden, Bergkämmen als Kartenrand und eingeebneten Terrassen unter Ruinen, Zielen und Spawn; ~1 500 Bäume (Kämme per `scatterPoints` aus der `world-engine`, in 48-m-Kacheln, Schatten nur am Tal); Farne und Gras per `scatterPoints` in 24-m-Kacheln, Dichte nach Stufe; Spielfiguren, Geschosse, Granaten, Kamera, Marker und Shuttle folgen der Bodenhöhe | ✅ (im Browser getestet) |
| Touch-Steuerung für Tablet/Handy: `TouchControls` der Engine um Halte-Knöpfe (`addActionButton`, optional mit Zielen beim Ziehen), Blick-Wischfläche (`onLook`) und abschaltbaren Sprung-Knopf erweitert; Kohorte: Stick links (voll ausgelenkt = sprinten), Feuer/Laden/Granate/Beleben/Halten/Ziel rechts, Wischen zum Zielen (leicht gebremst über Gegnern), Pause/Musik/Vollbild oben; ohne Pointer Lock; HUD rückt im Touch-Modus nach oben | ✅ (im Browser mit Touch-Emulation getestet; echtes iPad steht aus) |

**Kohorte Neun II – bekannte Grenzen Mission 1:** Sichtlinien der KI ignorieren Geländehügel (nur Wände und Bäume
verdecken; der Talboden schwankt nur um wenige Meter); das Gelände ist ein einziges Mesh ohne Detailstufen
(240 × 240 m, 2-m-Raster, ≈ 14 600 Vertices – für die kleine Karte genügt das); Bodenbewuchs wird beim Laden der
Mission für die aktuelle Stufe erzeugt, nicht um die Kamera nachgeladen; Kosten auf echter GPU noch nicht gemessen.

**Kohorte Neun II – nächste Schritte:** Mission 1 auf echter Hardware messen (F3/F4); Missionen 2 und 3 ebenfalls auf
Gelände/Weltplanung umstellen; Figuren aus der Character Engine (Skelett, Laufzyklen) statt Primitiv-Modellen;
Touch-Steuerung auf echtem iPad abstimmen (Empfindlichkeit, Knopfgrößen); Lautstärkeregler und Einstellungen speichern; Spielstand (freigeschaltete Missionen) speichern.

## Meilenstein „REALITY WEB WORLD“ (Phasen 2–6, schrittweise)

1. **Phase 2 – World Engine:** ✅ Heightmap-Terrain aus Seed, ✅ Wald per Instancing, ✅ kleines Dorf aus prozeduralen Gebäuden, ✅ Gras und Blumen (gestreamt), ✅ Gelände-Chunks mit LOD, ✅ Biome (Wiese, Wald, Hochland) mit Felsbrocken; offen: Höhenfeld chunkweise erzeugen (größere Welt).
2. **Tag-Nacht-Wechsel:** ✅ Weltuhr (`WorldClock`, 1 Spieltag = 24 min, Start per `?time=`), ✅ Sonnen- und Mondstand aus der Uhrzeit (Breite 48°, feste Deklination), ✅ Himmels-, Umgebungs- und Nebelfarben je Sonnenhöhe (Stützstellen −18° … 25°), ✅ Sonne/Mond als Scheiben, Mondlicht nachts, ✅ Himmels-Cubemap gedrosselt neu berechnet (CPU + Vorfilterung, höchstens alle 2 s und nur bei sichtbarer Änderung), ✅ Taste T / Touch-Knopf „Zeit“ spult vor (×1 / ×30 / ×300).
   **Nachbesserung nach Feldtest („Himmel sehr trist, kein Blau, keine Sonne, keine Wolken“):** Ursache war ein Fehler – die Himmelskuppel (500 m) lag hinter der Sichtweite der Kamera (150–400 m je Stufe) und wurde vollständig abgeschnitten; sichtbar war nur die einfarbige Hintergrundfarbe, durch ACES zusätzlich ergraut. Behoben: Kuppel, Sonne/Mond und Wolken folgen der Kamera und skalieren mit `maxZ` (0,98 ×); E2E-Test sichert das ab. Dazu: Himmelstextur nach Richtung (Sonnenhof, Horizontglühen zur Sonne hin, Mondhof), Blau beginnt knapp über dem Horizont, ziehende Wolkenschicht (prozedural, kachelbar, als Kugelkappe hinter der Welt, je Tageszeit eingefärbt), weiche Sonnen-/Mondscheiben, Tonemapping Khronos PBR Neutral statt ACES (Farben und Weiß bleiben erhalten), Nebel tagsüber dünner, Kamera kann nach oben schauen (rückt dabei an die Figur heran statt in den Boden).
   Bekannte Grenzen: keine Sterne; Wolken flach (keine Volumen, kein Schattenwurf), Wolkenlicht hängt nicht von der Richtung zur Sonne ab; Umgebungslicht (Cubemap) ohne Sonnenhof; Mond immer voll; Deklination fest (keine Jahreszeiten); Uhr noch nicht serverseitig synchronisiert (kommt mit Phase 4); Kosten auf echter GPU nicht gemessen. Tonemapping-Wechsel ändert den Gesamteindruck aller Materialien leicht (heller, gesättigter).
3. **Phase 3 – Character Engine:** ✅ Character DNA (`dnaFromSeed`, `parseDna` mit Grenzen: Größe, Statur, Kopf, Beinlänge, Frisur, Ärmel, Farben), ✅ Skelett mit 17 Knochen (glTF-/Mixamo-ähnliche Namen: hips, spine, chest, neck, head, Arme/Beine `.L`/`.R`), ✅ Figur als Low-Poly-Mesh aus der DNA, per Babylon-`Skeleton` gehäutet, ✅ Animations-State-Machine idle / walk / run / jump / fall / land mit Überblendung (Blend-Tree nach Geschwindigkeit, Schrittphase nach zurückgelegter Strecke), ✅ prozedurale Posen, Füße am Boden (Hüfte so abgesenkt, dass die tiefste Sohle auf 0 steht), ✅ Spielerfigur ersetzt die Kapsel, Taste K / Touch-Knopf „Figur“ wechselt die DNA (`?look=` als Start).
   **Bewusste Abweichung:** kein glTF-Import – das Projekt enthält keine glTF-Figuren, und ein ungetesteter Lader wäre eine Scheinimplementierung. Die Knochennamen sind so gewählt, dass glTF-Figuren später darauf abgebildet werden können.
   Bekannte Grenzen: kein Fuß-IK (Füße können an Hängen leicht schweben oder einsinken, beim Abbremsen kurz rutschen); starre Hautbindung (1 Knochen je Vertex, keine weichen Gelenke); keine Gesichter; Posen von Hand gebaut statt aus Animationsdateien; Kosten auf echter GPU nicht gemessen.
4. **NPCs:** fünf NPCs mit Tagesabläufen (State Machine + Zeitplan), lokal ohne KI-API.
5. **Phase 4 – Multiplayer:** Colyseus-Server, 2 Spieler in derselben Welt, Prediction/Interpolation, Reconnect.
6. **Phase 6 – Persistenz:** Fastify + PostgreSQL, serverseitiges Speichern von Spielerposition und Weltzustand.

## Danach

- Phase 5 – AI Worldbuilding (Claude-Integration serverseitig, Schemas, Job-Queue)
- Phase 7 – Reality Studio (Editor)
- Phase 8 – Production (CDN, Monitoring, Skalierung, Sicherheit)
