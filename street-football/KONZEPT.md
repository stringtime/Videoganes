# Street Football – Analyse & Konzept

Ziel: ein Street-Football-Arcadespiel im Browser im Stil der bekannten Street-Fußballspiele der 2000er/2010er –
Kleinfeld, Banden, Tricks, Style-Meter, Spezialschuss. Dieses Dokument beantwortet zwei Fragen:

1. **Was macht das Original aus** – und was davon steckt schon im Prototyp?
2. **Wie erreichen wir die Grafik** – heute im Prototyp und als Ausbaustufe?

---

## 0. Rechtlicher Rahmen (wichtig, bevor wir „klonen“)

Spielmechaniken und Genres sind nicht geschützt – konkrete Inhalte und Marken schon. Deshalb:

| Dürfen wir übernehmen (Genre/Mechanik) | Müssen wir selbst machen |
|---|---|
| Kleinfeld 4v4/5v5, Käfig mit Banden statt Aus | Name „FIFA“, „EA“, Logos, Menüdesign des Originals |
| Trick-Steuerung per Richtung/rechtem Stick | Lizenzierte Spieler, Vereine, Nationalteams |
| Style-Punkte, Combos, Meter → Spezialmodus | Original-Arenen, -Grafiken, -Animationen, -Charaktere |
| Panna als Wertung, Jonglieren, Volleys | Original-Soundtrack und Kommentar |
| Spielmodi-Ideen (Panna-Regeln, Trick-Battle …) | Markenbegriffe des Originals (z. B. der Name des Spezialmeters) |

Darum heißt bei uns alles anders: eigene Crews („Hinterhof Kings“, „Kanal Kobras“ …), eigene Arenen,
eigener Beat, **Street-Meter** und **Street Fever** als Spezialmodus. Der Titel „Street Football“ ist ein
generischer Begriff.

---

## 1. Was das Original hat – und was der Prototyp davon schon kann

Legende: ✅ im Prototyp · 🟡 teilweise / vereinfacht · ⏳ Roadmap

### Gameplay-Kern

| Feature (Genre-typisch) | Status | Umsetzung im Prototyp |
|---|---|---|
| Kleinfeld mit Torwart (4 gegen 4) | ✅ | 3 Feldspieler + Keeper je Crew |
| Kein Aus – Ball prallt von Banden/Zaun ab | ✅ | Banden, Zaun und Decke mit Abprall-Physik, Doppelpass mit der Wand möglich |
| Trick-Steuerung per Richtung | ✅ | `Q` + Richtung bzw. rechter Stick (Gamepad) |
| Bodentricks | ✅ | Übersteiger, Regenbogen, Zurückzieher, Roulette, Elastico |
| Panna (Tunnel) mit Gegner-Reaktion | ✅ | Gegner stolpert/dreht sich, Zeitlupe, eigene Wertung |
| Jonglieren / Air-Tricks | ✅ | Ball hochlupfen, automatische Kontakte, „Um die Welt“ |
| Volley & Fallrückzieher aus dem Jonglieren | ✅ | Fallrückzieher automatisch, wenn man mit dem Rücken zum Tor steht |
| Ausweichen durch Tricks | ✅ | Tackling während eines Tricks geht ins Leere („Ausgetanzt!“) |
| Style-Punkte mit Combo-Multiplikator | ✅ | bis ×4 |
| Risiko: ungesicherte Punkte gehen bei Ballverlust verloren | ✅ | Combo-Pot wird durch Pass oder Tor gesichert |
| Meter → Spezialmodus mit unhaltbarem Schuss | ✅ | Street Fever: 15 s schneller, Feuerball-Schuss, Fever-Tor zählt doppelt |
| Schuss mit Aufladen, Lupfer, Heber | ✅ | `K` halten, `L` = Lupfer bzw. Heber vor dem Tor |
| Tackling & Rutschgrätsche | ✅ | `K` ohne Ball, mit Sprint = Grätsche |
| Kopfball / Brustannahme | 🟡 | automatische Annahme hoher Bälle; gezielte Kopfbälle ⏳ |
| Spezielle Abschlüsse (Rabona, Skorpion, Hacke) | ⏳ | Animationssystem ist vorbereitet |
| KI mit Schwierigkeitsgraden | ✅ | 4 Stufen; KI dribbelt, passt, trickst, presst, deckt |
| Torwart-KI mit Paraden | ✅ | Hechtsprünge, Fangen, Abprallen, Abwurf |
| Spielerwechsel / Ball fordern | ✅ | `J` ohne Ball |

### Modi & Meta

| Feature | Status | Notiz |
|---|---|---|
| Klassisches Match (Tore oder Zeit) | ✅ | inkl. Golden Goal |
| Panna-Regeln (Panna zählt als Punkt) | ✅ | |
| Trick-/Style-Battle | ✅ | Tore sichern den Pot doppelt |
| Freestyle-/Trainingsmodus | ✅ | Sparringspartner + Keeper, Trickliste eingeblendet |
| „Last Man Standing“ (Torschütze verlässt das Feld) | ⏳ | einfach zu ergänzen |
| Futsal (ohne Banden, Halle) | ⏳ | Banden-Kollision abschaltbar machen + Hallen-Arena |
| Karriere / Tour mit eigenem Spieler | ⏳ | „Kiez-Tour“: Gegner-Leiter, Freischaltungen, Speicherstand |
| Spieler-Editor (Look, Frisur, Kleidung) | 🟡 | Figuren sind schon parametrisch (Haut, Frisur, Bart, Stirnband, Größe, Statur) – UI fehlt |
| Mehrere Crews mit Werten | ✅ | 6 Crews mit Tempo/Technik/Schuss/Abwehr |
| Lokaler Mehrspieler | ⏳ | zweites Gamepad → zweites Team |
| Online-Mehrspieler | ⏳ | siehe Roadmap |
| Statistiken / Ergebnis-Screen | ✅ | Tore, Style, Schüsse, Tricks, Pannas, Tacklings, Pässe, Ballbesitz |

### Präsentation

| Feature | Status | Notiz |
|---|---|---|
| Verschiedene Straßen-Arenen | ✅ | Hinterhof-Käfig, Dach bei Nacht, Hafen-Docks |
| Zuschauer, die mitgehen | ✅ | Sprite-Publikum springt bei Toren/Tricks |
| Torjubel | ✅ | 4 Jubel-Varianten, Mitspieler laufen hin, Gegner verzweifeln |
| Wiederholung nach Toren | ✅ | Kamerafahrt in Zeitlupe, überspringbar |
| Zeitlupe bei Highlights | ✅ | Panna, Fever, Tor, Fallrückzieher |
| Eigener Soundtrack | ✅ | prozeduraler Boom-Bap-Beat (WebAudio), keine fremde Musik |
| Soundeffekte & Publikum | ✅ | alles synthetisch (Schuss, Pfosten, Pfiff, Jubel …) |
| MC / Kommentator | ⏳ | eingesprochene Samples oder Web Speech API |
| Trick-Einblendungen, Combo-Anzeige | ✅ | schwebende Texte, Meter mit Pot-Anzeige |
| Gamepad, Tastatur, Touch | ✅ | Touch: schwebender Stick (Sprint durch Überziehen), 6 kontextabhängige Buttons, Wisch-Tricks, Vibration, Hochformat-Kamera, adaptive Auflösung |

---

## 2. Wie erreichen wir die Grafik?

### 2.1 Welcher Look?

Die Street-Reihe hatte zwei Phasen: **stilisiert/überzeichnet** (große Köpfe, knallige Farben, Comic-Energie)
und später **realistisch** (Engine eines großen Fußballspiels, Motion-Capture, lizenzierte Gesichter).

| | Stilisiert (Empfehlung) | Realistisch |
|---|---|---|
| Machbar im Browser | sehr gut, läuft auch auf Handys | nur stark abgespeckt |
| Aufwand Assets | gering – mittel | sehr hoch (Mocap, Scans, Hunderte Animationen) |
| Downloadgröße | klein (Prototyp: < 1 MB ohne Engine) | 100 MB+ |
| Eigene Identität / rechtlich sauber | ja | Gefahr, „wie das Original“ auszusehen |

**Empfehlung:** stilisiert bleiben – eigener Comic-/Graffiti-Look mit Cel-Shading. Das ist im Browser
schön, schnell und unverwechselbar.

### 2.2 So macht es der Prototyp (Stufe 1 – fertig)

Alles wird **zur Laufzeit erzeugt**, es gibt keine externen Grafikdateien:

- **Engine:** [three.js](https://threejs.org) (WebGL 2), lokal eingebunden → läuft offline und per Doppelklick.
- **Cel-Shading:** `MeshToonMaterial` mit 4-stufiger Verlaufstextur + **Konturlinien** (Inverted-Hull-Shader:
  Rückseiten entlang der Normalen aufgebläht und schwarz gezeichnet).
- **Figuren:** prozedurales Skelett aus Gelenk-Gruppen (Hüfte, Oberkörper, Kopf, Arme, Beine, Knie, Füße),
  leicht überzeichnete Proportionen. Varianten: Hautton, 10 Frisuren, Bart, Stirnband, Größe, Statur,
  Rückennummer.
- **Animation:** prozedural per Pose-Funktion (Laufzyklus + über 25 Aktionen wie Schuss, Tricks, Hechtsprung,
  Jubel). Weil die Pose eine reine Funktion des Zustands ist, funktionieren Wiederholungen ohne Video-Aufnahme.
- **Texturen:** per Canvas generiert – Asphalt mit Rissen, Spielfeld mit abgenutzten Linien, Backstein,
  Fassaden mit beleuchteten Fenstern, **Graffiti** (Bubble-Letters mit Tropfen), Werbebanden, Container,
  Zaun, Netz, Zuschauer.
- **Licht:** Hemisphären- + Richtungslicht mit weichen Echtzeit-Schatten, Punktlichter für Laternen/Neon,
  Nebel und Himmelsverlauf je Arena (Abendsonne, Nacht mit Sternen, Sonnenuntergang).
- **Effekte:** eigenes GPU-Partikelsystem (Staub, Funken, Konfetti, Feuer-Schweif), Kamerawackeln,
  Zeitlupe, Farbgrading per CSS-Filter (Fever = gesättigt/warm, Wiederholung = leicht sepia), Vignette.

### 2.3 Ausbaustufe für „richtig schicke“ Grafik (Stufe 2)

| Baustein | Vorgehen | Werkzeuge / Quellen |
|---|---|---|
| **Build-Setup** | auf ES-Module + Bundler umstellen (dann sind alle three.js-Addons nutzbar) | Vite, aktuelles three.js |
| **Figuren** | eigene stilisierte Charaktere modellieren, riggen, als glTF/GLB exportieren | Blender; CC0-Basismodelle (z. B. Quaternius, Kenney) als Start |
| **Animationen** | Motion-Capture-Clips statt prozeduraler Posen; `AnimationMixer` mit Überblendung, Root-Motion für Tricks, Fuß-IK für Ballkontakt | Mixamo (kostenlose Animationsbibliothek), eigenes Video-Mocap, Blender-Retargeting |
| **Gesichter & Emotionen** | Blendshapes (Jubeln, Ärgern), Augen folgen dem Ball | Blender Shape Keys |
| **Arenen** | modulare Baukästen in Blender, Licht + Umgebungsverdeckung vorberechnen (Lightmaps) | Blender Bake; CC0-PBR-Texturen (Poly Haven, ambientCG); HDRI-Himmel (Poly Haven) |
| **Post-Processing** | Bloom (Neon, Fever-Ball), SSAO/GTAO, Farb-LUT pro Arena, Bewegungsunschärfe bei Schüssen, Tiefenschärfe in Wiederholungen, SMAA | three.js `EffectComposer` oder pmndrs `postprocessing` |
| **Publikum** | instanzierte 3D-Zuschauer mit Vertex-Animation-Textures statt Sprites | `InstancedMesh` |
| **Effekte** | Ball-Abdrücke (Decals), Netz-Physik, Schockwelle beim Fever-Schuss | Decal-Geometrie, Vertex-Shader |
| **Performance** | Draw-Calls bündeln, LODs, komprimierte Assets, Qualitätsstufen für Mobilgeräte | Draco/Meshopt, KTX2-Texturen |
| **Zukunft** | WebGPU-Renderer für mehr Effekte bei gleicher Leistung | three.js `WebGPURenderer` |

Alternativen zu three.js, falls das Projekt größer wird: **Babylon.js** (viele Features eingebaut),
**PlayCanvas** (Web-Editor), oder **Godot/Unity** mit Web-Export (komfortable Editoren, aber größere
Downloads und längere Ladezeiten).

---

## 3. Roadmap (Vorschlag)

1. **Gameplay-Tiefe:** Last Man Standing, Futsal, gezielte Kopfbälle/Flanken, Spezialschüsse
   (Rabona, Skorpion), Wand-Doppelpass-Bonus, lokaler 2-Spieler-Modus.
2. **Meta:** Spieler-Editor, „Kiez-Tour“-Karriere mit Freischaltungen, Speicherstand (localStorage).
3. **Grafik-Upgrade:** Stufe 2 aus Abschnitt 2.3 – zuerst Build-Setup + Post-Processing (großer Effekt,
   wenig Aufwand), dann glTF-Figuren mit Mocap-Animationen.
4. **Online:** Ranglisten, danach Online-Matches (WebSocket- oder WebRTC-Server, serverseitige Physik).

---

## 4. Technik des Prototyps

```
street-football/
├── index.html          Menüs, HUD, CSS – Einstiegspunkt
├── vendor/three.min.js three.js r159 (MIT, letzte Version mit klassischem Script-Build)
└── js/
    ├── core.js         Spielfeldmaße, Crews, Modi, Schwierigkeiten, Trickliste
    ├── textures.js     prozedurale Canvas-Texturen
    ├── models.js       Figuren, Toon-Material, Konturen, Posen/Animation
    ├── venues.js       Käfig + drei Arenen, Licht, Publikum
    ├── audio.js        WebAudio-Synth: Effekte, Publikum, Beat
    ├── input.js        Tastatur, Gamepad, Touch
    ├── fx.js           Partikel
    ├── match.js        Spiellogik: Physik, Tricks, KI, Torwart, Meter, Tore, Wiederholung, Kamera
    ├── ui.js           Menüs, HUD, Banner, Ergebnis
    └── main.js         Renderer, Hauptschleife, Einstellungen
```

Kein Build-Schritt nötig: `index.html` öffnen (Doppelklick genügt) oder den Ordner über einen
beliebigen Webserver ausliefern.
