# HELI STRIKE – AH-64D Apache (Master Prompt 7.0)

Helikopter-Actionspiel im Browser mit dem Apache als erstem spielbaren
Hubschrauber: 3D-Cockpit mit funktionierenden Anzeigen und Bedienelementen,
ein hybrides Flugmodell, einstellbare Flugassistenz in vier Stufen mit sechs
einzeln schaltbaren Funktionen, Tastatur/Maus, Xbox- und PlayStation-Controller.
Der Einsatz ist **Operation Mountain Strike**.

Den tatsächlichen Implementierungsstand (was fertig ist, was vereinfacht ist
und was fehlt) beschreibt [`STATUS.md`](STATUS.md).

## Starten

Es gibt keinen Build-Schritt. Den Ordner `heli-strike/` über einen Webserver ausliefern:

```bash
cd heli-strike
python3 -m http.server 8000      # dann http://localhost:8000 öffnen
```

URL-Parameter: `?q=high|medium|low` (Grafikqualität).

## Tests

```bash
cd heli-strike
npm test                 # 45 Node-Tests (Flugphysik, Assistenz, Schäden, Eingabe, Anzeigen, Umgebung)
node tests/e2e/smoke.mjs # Browser-Test mit Playwright (Tastatur, Maus, Gamepads, Cockpit, Waffen, Mission)
```

Die Node-Tests laufen ohne Browser, weil die Flugphysik vollständig von
Cockpit und Darstellung getrennt ist. Der manuelle Flug wird von einem
„Testpiloten“ nachgewiesen, der nur die Rohsteuerung (Cyclic, Collective,
Pedale) bewegt.

## Steuerung (Standardbelegung, alles umbelegbar)

| Aktion | Tastatur / Maus | Controller (Xbox / PlayStation) |
|---|---|---|
| Cyclic vor/zurück, links/rechts | W/S, A/D | rechter Stick |
| Collective (steigen/sinken) | Umschalt / Strg | linker Stick ↕ |
| Pedale (gieren) | Q / E | linker Stick ↔ |
| Blick (Kopf, Helmvisier) | Maus | R3 halten + rechter Stick |
| Waffe abfeuern | Linksklick | RT / R2 |
| Ziel erfassen / lösen | Rechtsklick | LT / L2 |
| Waffe: Kanone / Raketen / Hellfire | 1 / 2 / 3, F = nächste | RB / R1 |
| Master Arm | M | (Cockpit) |
| Täuschkörper | C | LB / L1 |
| Trimmung setzen / zurücksetzen | T / Y | X / □ |
| Assistenzstufe wechseln | L | (Cockpit) |
| Cockpit-Bedienmodus (Mauszeiger) | Tab | View / Share |
| Cockpit-Element bedienen | Linksklick, Mausrad | A / ✕, Cursor mit rechtem Stick |
| Cockpit / Außenkamera | V | Y / △ |
| Funkmenü | R, Auswahl 1–4, Kanal F1–F4 | D-Pad ← |
| Warnungen quittieren | X | D-Pad → |
| Startautomatik (Kaltstart) | I | (Cockpit) |
| Parkbremse / Landescheinwerfer | P / O | (Cockpit) |
| MPD links/rechts: nächste Seite | [ / ] | (Cockpit) |
| Notabwurf Außenlasten | J (2×) | (Cockpit) |
| HUD ein/aus | H | |
| Zoom | Mausrad | D-Pad ↑/↓ |
| Pause / Menü | Esc | Menu / Options |

Einstellungen → Steuerung: Primär- und Alternativbelegung je Aktion,
Empfindlichkeit, Totzone, Reaktionskurve und Invertierung je Achse (getrennt
für Controller und Tastatur/Maus) sowie umschaltbare Steuerungshilfen
(Tastatur-Glättung, Maus-Flugsteuerung, Freier Blick halten/umschalten,
Zielhilfe, Vibration).

## Flugassistenz

Stufen 1 (stark) bis 4 (manuell) setzen nur Voreinstellungen. Jede Funktion
ist danach einzeln schaltbar und in der Stärke einstellbar – im Menü, im
Cockpit (Assistenz-Tasten unter dem EUFD, MPD-Seite SYS) und per Taste L.

| Funktion | gering (< 45 %) | mittel | stark (≥ 80 %) |
|---|---|---|---|
| Fluglagenstabilisierung | Ratendämpfung (SCAS) | Rate-Command / Attitude-Hold | Stick = Fluglage, Loslassen = Horizontalflug |
| Schwebeflughilfe | Driftdämpfung | Geschwindigkeit 0 halten | Stick = Geschwindigkeit, Position halten |
| Höhenhilfe | Drehmoment-/Rotorschutz | Höhe halten beim Loslassen | Collective = Steigrate |
| Richtungshilfe | Gierdämpfung, Drehmomentausgleich | Kurs halten, Kurvenkoordination | Pedale = Drehrate |
| Trimmhilfe | langsam | automatisch | schnell |
| Landungshilfe | Hinweise | Sinkratenbegrenzung, Collective absetzen | + Ausrichten, Driftausgleich |

Schäden reduzieren die Verfügbarkeit (INS, Radarhöhenmesser, Luftdaten,
Hydraulik, Elektrik, Heckrotor). Die Anzeige wechselt dann auf `DEGR` oder
`FAIL`, und der EUFD meldet `ASSIST DEGR` oder `ASSIST FAIL`.

## Architektur

```
src/
  core/        math.js (Vektor/Quaternion, ohne Three.js), noise.js, storage.js
  data/        apache.js (Fahrzeugdaten), loadouts.js, weather.js, bindings.js
  sim/         HelicopterSim.js (Komposition, rein), atmosphere.js, displayModel.js
  components/  HelicopterInputComponent    Eingabegeräte, Belegung, Achsformung
               FlightPhysicsComponent      Flugmodell (rein, ohne DOM/Three.js)
               FlightAssistComponent       sechs Assistenzfunktionen, Stufen 1–4 (rein)
               FlightDamageComponent       Systemzustand, Treffer, Feuer, Warnsystem (rein)
               CockpitInteractionComponent Zeiger, Tooltip, Klick/Mausrad, Animation
               CockpitDisplayComponent     MPD-Seiten, EUFD, Standby, Assistenz-Panel, Funk
               FlightAudioComponent        prozeduraler WebAudio-Klang, Warntöne
               FlightCameraComponent       Cockpit-Kopfblick, Zoom, Außenkameras
  game/        terrainData.js (rein), world.js, apacheModel.js, cockpitModel.js,
               weapons.js, enemies.js, mission.js, hud.js, effects.js
  ui/          settings.js
  main.js      Spielschleife, Aktionen, Menüs
```

Datenfluss pro Frame:
`HelicopterInputComponent → FlightAssistComponent → FlightPhysicsComponent → FlightDamageComponent`
→ `buildDisplayModel()` → Cockpit-Anzeigen, HUD, Ton. Alle Instrumente lesen aus
dem Anzeigemodell und spiegeln damit den Simulationszustand.

### Neuen Hubschrauber hinzufügen

1. `src/data/<typ>.js` mit derselben Struktur wie `apache.js` anlegen (Masse,
   Trägheit, Rotor, Triebwerke, Steuerwirkung, Aerodynamik, Fahrwerk,
   Stationen, Waffen, Augpunkt).
2. `new HelicopterSim(<TYP>)` verwenden. Physik, Assistenz und Schäden
   brauchen keinen weiteren Code.
3. Eigenes Außenmodell und Cockpit-Modell (`game/…Model.js`) bauen. Die
   Cockpit-Komponenten arbeiten mit der Elementliste aus `buildCockpit()`.

Die Tests decken Fahrzeugdaten über `tests/helpers.mjs → makeSim()` ab und
lassen sich für einen zweiten Typ wiederverwenden.

## Herkunft

Basistechnik (Three.js r170, Rauschfunktion) aus dem Projekt „Stahlfalke“ in
diesem Repository übernommen. Grafik und Ton sind prozedural erzeugt, es gibt
keine externen Assets.
