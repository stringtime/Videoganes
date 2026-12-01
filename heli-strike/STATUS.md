# Implementierungsstand – HELI STRIKE, Master Prompt 7.0 (Apache)

Stand: 2026-12-01. Dieses Dokument trennt ehrlich zwischen **umgesetzt und
getestet**, **vereinfacht** und **nicht umgesetzt**. Nichts davon ist eine
optische Attrappe: Jede Anzeige, jeder Schalter und jede Taste, die im Spiel
sichtbar ist, wirkt auf die Simulation.

## Wichtige Vorbemerkungen

* **Master Prompt 6.0 lag nicht vor.** Im Repository gibt es weder den
  Prompt noch frühere Heli-Strike-Dateien oder eine Beschreibung von
  „Operation Mountain Strike“. Übernommen wurde die Technik des vorhandenen
  Hubschrauberspiels „Stahlfalke“ (Branch `claude/kind-mayer-hyedgh`:
  Three.js, Browser, kein Build). Die Mission wurde nach dem Namen neu
  entworfen. Anforderungen aus 6.0, die hier nicht genannt sind, fehlen
  deshalb möglicherweise.
* **Ein praktischer Spieltest durch Menschen hat noch nicht stattgefunden.**
  Laut Abschnitt 7 gilt das System erst danach als fertig. Geprüft wurden
  Node-Tests (Flugmodell mit einem automatischen Testpiloten) und ein
  Browser-Test mit Playwright auf Software-Rendering (2–15 FPS). Das
  Steuergefühl, die Bildrate auf echter Grafikhardware und echte Controller
  sind **nicht** verifiziert.

## Entwicklungsreihenfolge (Abschnitt 8)

| # | Schritt | Stand |
|---|---|---|
| 1 | Cockpit-Grundmodell | umgesetzt: Pilotensitz mit Instrumentenbrett, Glareshield, 2 MPDs mit Tastenrahmen, EUFD, Standby-Instrumenten, Assistenz-Panel, Konsolen, Collective, Cyclic, Pedalen, Kanzelrahmen. Die Geometrie ist prozedural und einfach (Boxen), keine detaillierten Modelle oder Texturen. |
| 2 | Grundlegende Flugsteuerung | umgesetzt, getestet |
| 3 | Flugphysik | umgesetzt, getestet (14 Tests) |
| 4 | Flugassistenz | umgesetzt, getestet (14 Tests) |
| 5 | Cockpit-Anzeigen | umgesetzt (6 MPD-Seiten, EUFD, Standby, Funk, Assistenz), Anzeigemodell getestet |
| 6 | Interaktive Bedienelemente | umgesetzt, im Browser getestet |
| 7 | Schäden und Warnsysteme | umgesetzt, getestet (10 Tests) |
| 8 | Kamera und Sound | umgesetzt; Ton nur prozedural, nicht mit Kopfhörern abgehört |
| 9 | Integration in Operation Mountain Strike | umgesetzt (6 Missionsziele, Funk, FARP), im Browser teilweise getestet |
| 10 | Optimierung und Spieltests | **offen**: kein Profiling auf echter GPU, kein Spieltest mit Menschen |

## 1. Cockpit (Hybrid)

**Direkt interaktiv** (Maus-Zeiger mit Tooltip im Bedienmodus `Tab` oder per
Controller-Cursor, zusätzlich Tasten):
* Flugsteuerung: Cyclic, Collective und Pedale sind animiert und zeigen die
  tatsächliche Stellung. Am Cyclic sind Pilot und Trimmung zu sehen, die
  Stabilisierung bewegt ihn nicht.
* Blickrichtung: Kopfbewegung mit Maus oder Stick, Zoom, Zentrieren, Kopf
  bewegt sich mit Beschleunigung und Vibration.
* Waffenauswahl und Zielerfassung: MPD-Seite WPN (GUN/RKT/MSL, ACQ, Feuerstoß,
  Salve, Sicht HMD/TADS, Täuschkörper AUTO/MAN, Notabwurf mit Bestätigung),
  Master-Arm-Schalter mit Schutzklappe.
* MPDs: je 6 Seitentasten oben und je 5 Funktionstasten links und rechts,
  Helligkeitsregler.
* Funk: Bedienteil mit Kanalwahlknopf und Sendetaste, Funkmenü mit
  kontextabhängigen Meldungen, die echte Wirkung haben (Startfreigabe nach
  Checkliste, Lagebild, Zielmarkierung durch JTAC, Wetter).
* Systemschalter: Leistungshebel TW1/TW2 (OFF/IDLE/FLY), Startautomatik,
  Parkbremse, Landescheinwerfer, Suchscheinwerfer, Kollisionslicht,
  Feuergriffe, Löschflaschen PRI/RES.
* Warnungen: MASTER WARNING und MASTER CAUTION blinken und werden durch Klick
  quittiert. Der EUFD listet Warnungen, Hinweise und Meldungen.

**Vereinfacht oder automatisiert**:
* Anlassen: Die Startautomatik übernimmt APU, TW1, TW2 und FLY. Die Hebel
  lassen sich auch einzeln stellen.
* Routineprüfung: BIT/Checkliste (SYS R5) prüft Triebwerke, Rotor, Warnungen,
  Kraftstoff, Feuergriffe und Hydraulik automatisch. Ohne bestandene
  Checkliste gibt der Turm keine Startfreigabe.
* Kraftstoffsystem: Tanks werden automatisch ausgeglichen, Außentanks werden
  zuerst geleert. Es gibt keinen manuellen Crossfeed.
* Nicht umgesetzt sind Elektrik-Verteilung, IFF, Transponder, Laser-Code
  (fest 1688), Datenlink, FCR-Radar, NVS/Nachtsicht und der Copilot/Gunner-Sitz.

## 2. Flugmodell

Umgesetzt in `FlightPhysicsComponent`, unabhängig von Darstellung und DOM:
* Rotorschub nach Impulstheorie mit Luftdichte, Rotordrehzahl², ETL,
  Bodeneffekt, axialer Durchströmung (Steigen kostet Schub, Sinken gibt
  Schub zurück) und Vortex Ring State.
* Leistungsbedarf aus induzierter, Profil-, Steig-/Vortriebs- und
  Heckrotorleistung, mit Leistungsminimum um 130 km/h.
* Zwei Triebwerke mit Spool-Verzögerung, Governor, Leistungsgrenze abhängig
  von Dichte und Temperatur, TGT und Kraftstoffverbrauch.
* Rotordrehzahl aus der Energiebilanz: Droop bei Leistungsmangel, Überdrehzahl,
  Autorotation (getestet: ~ −14 m/s bei 100 % Nr).
* Drehmomentreaktion (die Nase dreht ohne Pedal nach rechts), Heckrotor,
  Windfahnen-Effekt, Geschwindigkeitsstabilität, Dihedral, Dämpfungen, kleine
  Scheibenneigung durch die Cyclic.
* Masse und Schwerpunkt aus Kraftstoff, Munition und Außenlasten, Trägheit
  skaliert mit der Masse. Asymmetrische Lasten verschieben den seitlichen
  Schwerpunkt und erfordern Trimmung.
* Fahrwerk als drei Feder-Dämpfer-Punkte mit Roll-, Brems- und
  Seitenreibung auf geneigtem Gelände. Rumpf-Kontaktpunkte, Rotorblatt-
  Bodenberührung.
* Wind mit Höhenprofil, Böen, Turbulenz (stärker über rauem Gelände) sowie
  Hang-Auf- und Abwind. Wetter-Presets: klar, böig, Sturm/Regen, heiß & hoch.

Vereinfachungen: Die Steuerwirkung ist als Winkelbeschleunigung
parametriert, es gibt kein Blattelement-Modell. Das Drehmoment wird in Prozent
eines festen Getriebelimits angegeben. Vereisung fehlt. Retreating Blade Stall
ist nur angedeutet (Moment und Vibration über 0,93 Vne).

## 3. Flugassistenz

Sechs unabhängige Funktionen mit Ein/Aus, Stärke und Modus (siehe README),
die Stufen 1–4 als Presets und ein Benutzerdefiniert-Zustand.
Umschaltungen wirken sofort und ohne Sprung im Collective (getestet). Schäden
setzen Funktionen auf DEGR oder FAIL (getestet für INS, Hydraulik und Heckrotor).

## 4. Steuerung und Plattformen

* Tastatur und Maus, Xbox- und PlayStation-Controller über die
  Standardbelegung der Gamepad API. Typ und Tastensymbole (A/B/X/Y bzw.
  ✕/○/□/△) werden erkannt.
* Jede Aktion hat eine Primär- und eine Alternativbelegung. Die Belegung
  geschieht im Menü per Druck auf Taste, Maustaste oder Controller-Taste bzw.
  durch Bewegen einer Achse. Tastenachsen werden als Tastenpaar belegt.
  Gespeichert wird in `localStorage`.
* Je Achse und Gerät einstellbar: Empfindlichkeit, Totzone, Reaktionskurve
  und Invertierung.
* Umschaltbare Steuerungshilfen: Tastatur-Glättung, Maus-Flugsteuerung,
  Freier Blick halten/umschalten, Zielhilfe, Blick invertieren, Vibration.
* **Mobil (Touch/Gyro): nur vorbereitet.** Die Eingabekette hat eine Quelle
  `TouchGyroSource` mit festem Interface. Sie ist **inaktiv**, es gibt weder
  Touch-Bedienelemente noch Gyro-Steuerung.
* Echte Controller wurden nicht getestet, nur emulierte im Browser-Test.
  Controller ohne „standard“-Mapping (manche Browser/OS-Kombinationen mit
  PlayStation-Controllern) können abweichen und müssen dann umbelegt werden.

## 5. Instrumente und HUD

* MPD-Seiten: FLT (künstlicher Horizont, Geschwindigkeits- und Höhenband, VS,
  Schiebekugel, Kurs, TQ/NR/G, Wind, Dichtehöhe, Höhenhaltung,
  Schwebeflug-Ansicht), TSD (Karte mit Route, Wegpunkt, Peilung, Entfernung,
  ETA, Geländewarnung relativ zur eigenen Höhe, Bedrohungsringe, Ziele),
  WPN (Stationen, Munition, Ziel, Laser, Reichweite), ENG (Nr, TQ/TGT je
  Triebwerk mit Grenzen, Ng, Verbrauch, Zustand, Hydraulik), FUEL (Tanks,
  Außentanks, Verbrauch, Restzeit, Gewicht, Schwerpunkt, Leck), SYS
  (Assistenzstatus, Systemzustand, BIT).
* EUFD: Warnungsliste, Funkfrequenz, Kraftstoff, Trimmung, Missionszeit.
  Standby: Fahrtmesser (kt), Horizont, Höhenmesser (ft).
* HUD (IHADSS-Stil): 14 einzeln schaltbare Elemente, Farbe, Helligkeit, Größe.
* Das Anzeigemodell wird getestet. Ob die gezeichneten Pixel stimmen, wurde
  nur per Screenshot geprüft. Die TADS-Wärmebildkamera als Videobild fehlt:
  „SIGHT TADS“ legt nur die Visierlinie fest nach vorn.

## 6. Architektur

Die acht geforderten Komponenten existieren unter diesen Namen. Physik,
Assistenz, Schäden, Atmosphäre und Gelände sind reine Module ohne Three.js
und DOM und laufen in Node. Ein neuer Hubschrauber braucht eine Datendatei
und eigene 3D-Modelle (siehe README).

## 7. Tests

`npm test` führt 45 Node-Tests aus, `node tests/e2e/smoke.mjs` den Browser-Test.

| Anforderung | Test |
|---|---|
| Start und Landung | physics: Start/Landung manuell, Bodenstabilität; assist: Landungshilfe; env: Landung auf FOB-Gelände; e2e: Start mit Tastatur |
| Schwebeflug | physics: Schwebeflug-Drehmoment; assist: Positionshaltung im Seitenwind, alle Windrichtungen |
| Vorwärts-/Rückwärts-/Seitwärtsflug | physics: Richtungsflug; e2e: Vorwärtsflug mit Tastatur |
| Drehbewegungen | physics: Pedalkurven, Drehmomentreaktion; assist: Kurshaltung; e2e |
| Flugassistenz alle Stufen | assist: Stufen 1/2/4 frei, Presets 1–4, Einzelfunktionen, stoßfreies Umschalten |
| Wind und Wetter | physics: Seitenwind-Drift, Hitze/Höhe; env: Dichte, Böen, Aufwind |
| Beladung und Gewicht | physics: Last/Höhe/Temperatur, Heavy & High, Notabwurf, Schwerpunkt; assist: Trimmhilfe bei asymmetrischer Last |
| Schadensauswirkungen | damage: Trefferzonen, Feuer + Löschen, Triebwerks-, Heckrotor-, Hydraulikausfall, harte Landung, Überdrehmoment, Leck |
| Cockpit-Interaktionen | e2e: MPD-Taste, Assistenz-Taste, Master Warning |
| Anzeigeaktualisierung | env: Anzeigemodell folgt dem Zustand; e2e: Warnungen im Modell |
| Tastatur, Maus, Controller | input: Achsformung, Belegungen, Geräteerkennung; e2e: Tastatur, Maus, emulierter Xbox- und PS-Controller, Neubelegung |

Letzter Browser-Test (2026-12-01): alle 26 Prüfungen bestanden, zusammengesetzt aus zwei Läufen.
Der erste Lauf bestand bis auf die beiden Cockpit-Klicks. Nach der Korrektur (Blick vorher zentrieren)
bestand der zweite Lauf diese und alle vorherigen Prüfungen. Die übrigen Prüfungen (Waffen, Mission,
HUD, Pause) stammen aus dem ersten Lauf. Ein vollständig grüner Einzellauf liegt noch nicht vor.

## Bekannte Einschränkungen

* Grafik: einfache, flach schattierte Geometrie, Gelände 384×384 Zellen,
  keine Texturen, keine Schadensdarstellung am Modell (nur Rauch).
* KI: Flak, MANPADS, Schützenpanzer und Pickups zielen und feuern, Fahrzeuge
  folgen der Straße. Es gibt keine feindlichen Luftfahrzeuge, keine
  Ausweichmanöver und keine Infanterie.
* Funk: nur Text mit Funkgeräusch, keine Sprachausgabe.
* Speichern des Missionsfortschritts fehlt. Einstellungen werden gespeichert.
