# Street Football

Arcade-Straßenfußball im Browser: 4 gegen 4 im Käfig, Banden statt Aus, Tricks, Pannas und Street Fever.

**Spielen:** `index.html` öffnen (Doppelklick reicht, keine Installation, läuft offline).

## Steuerung

| Aktion | Tastatur | Gamepad |
|---|---|---|
| Laufen | WASD / Pfeiltasten | linker Stick |
| Sprint | Shift | RB / RT |
| Pass · ohne Ball: Spieler wechseln / Ball fordern | J oder X | A |
| Schuss (halten = fester) · ohne Ball: Tackling | K oder C | B |
| Lupfer · vor dem Tor: Heber | L oder V | X |
| Trick (mit Richtung) | Q oder Y | rechter Stick / LB |
| Ball hochlupfen (Jonglieren) | E oder B | Y |
| Kamera wechseln | F | Back |
| Pause | Esc / P | Start |

### Handy & Tablet

Auf Touch-Geräten schaltet sich die Touch-Steuerung automatisch ein (in den Optionen: Automatisch / Immer an / Aus).

- **Bewegen:** irgendwo auf die linke Bildschirmhälfte tippen – dort erscheint der Stick. Über den Rand hinaus ziehen = Sprint.
- **Knöpfe rechts:** Schuss (halten = fester), Pass, Trick, Lupfer, Hoch, Sprint. Die Beschriftung wechselt je nach Situation (ohne Ball: *Wechsel* / *Tackling*, Mitspieler am Ball: *Fordern*, beim Jonglieren: *Welt* / *Volley* / *Runter*, in Tornähe: *Heber*); Knöpfe ohne Funktion werden abgeblendet.
- **Tricks:** Trick antippen = Trick in Laufrichtung, über den Trick-Knopf wischen = Trick in Wischrichtung.
- Quer- und Hochformat werden unterstützt (eigene Kamera fürs Hochformat), „Vollbild“ im Hauptmenü und Pausenmenü sperrt – wo der Browser es erlaubt – auf Querformat.
- Grafik „Automatisch“ senkt auf Handys Schattenqualität und Pixeldichte und passt die Auflösung während des Spiels an die Bildrate an. Wechselt man die App, pausiert das Spiel.

## Modi

- **Klassik** – erster mit 5 Toren oder Führung bei Abpfiff, sonst Golden Goal
- **Panna-Regeln** – jeder Tunnel zählt einen Punkt
- **Trick-Battle** – nur Style-Punkte zählen
- **Freestyle-Training** – Tricks in Ruhe üben

Analyse des Vorbilds, Grafik-Konzept und Roadmap: siehe [KONZEPT.md](KONZEPT.md).

three.js (MIT-Lizenz) liegt unter `vendor/`. Alle Grafiken, Sounds und die Musik werden im Spiel prozedural erzeugt.

## Teams & Schwierigkeit

- **24 Teams:** 6 frei erfundene Street-Crews und 18 Stadt-Teams – die 18 Städte der 1. Liga 2026/27 (inkl. der Aufsteiger Gelsenkirchen, Elversberg und Paderborn) in den Vereinsfarben. Vereinsnamen, Wappen und echte Spieler sind nicht lizenziert und deshalb nicht enthalten; die Kader sind erfunden. Jedes Team lässt sich im Match-Setup über „✎ Umbenennen“ umbenennen (wird nur lokal im Browser gespeichert). „Alle Teams“ öffnet eine Übersicht zum schnellen Auswählen.
- **Schwierigkeit:** Anfänger, Leicht, Normal, Schwer, Legende – direkt im Match-Setup und in den Optionen. Dazu eine **Feinjustierung**: Spieltempo (Ruhig/Normal/Schnell), Gegner-Torwart (Schwach/Normal/Stark), Gegner-Zweikämpfe (Zahm/Normal/Hart) und deine Schusshilfe (Aus/Normal/Stark).
