# Einsatz – erste lauffähige Version (PWA)

Fitness-App, in der man einen Betrag auf eine tägliche Aktivität setzt. Diese Version läuft
komplett lokal im Browser, **ohne echtes Geld** (Spielgeld) und **ohne Server**. Sie dient dazu,
die Regeln und vor allem die echten Nachweise auf dem Handy auszuprobieren: Android (Chrome)
und iPhone (Safari, ab iOS 16.4).

## Start

```bash
npm install
npm run dev        # Entwicklungsserver, http://localhost:5173
npm run build      # Typprüfung + Produktions-Build nach dist/ (inkl. Service Worker)
npm run preview    # dist/ ausliefern, http://localhost:4173
```

## Tests

```bash
npm test           # Unit-Tests (Vitest): Regeln, Zeit, GPS, Schrittzähler, Vertrauenswert
npm run e2e        # Playwright-Durchlauf im Handy-Viewport (baut vorher, läuft mit --trace off)
```

Der Playwright-Lauf nutzt ein bereits installiertes Chromium. Auf einem frischen Rechner
einmalig `npx playwright install chromium` ausführen. Er dauert rund eine Minute, weil
Spaziergang, Gym und Schritte in Echtzeit mit simuliertem Standort, Testkamera und
simulierten Sensordaten durchgespielt werden.

## Was die App kann

- **Installierbare PWA**: Manifest, Service Worker (Workbox, alle Dateien vorab im Cache),
  offline nutzbar, Homescreen-Icon. Schriften (Archivo, Inter) sind eingebettet.
- **Challenge einrichten**: 7.000 Schritte / 30 Min. Spaziergang / 45 Min. Gym, Einsatz
  10 / 25 / 50 / 100 €, Laufzeit 7 oder 30 Tage. Alles liegt in IndexedDB.
- **Nachweise mit Browser-Sensoren**
  - *Spaziergang/Lauf*: `watchPosition` + Screen Wake Lock, Strecke, Dauer, Tempo; nebenbei
    Schrittzählung. Geprüft werden Dauer, Tempo (3–15 km/h), Anteil schneller Abschnitte,
    Sprünge (> 36 km/h über ≥ 50 m), GPS-Genauigkeit, Lücken und ob die Schritte zur Strecke passen.
    Eine unterbrochene Aufzeichnung wird beim erneuten Öffnen fortgesetzt.
  - *Schritte*: Zählung über `DeviceMotionEvent` (Peak-Erkennung), sammelt sich über mehrere
    Sitzungen am Tag. Geprüft werden Schrittfrequenz, Gleichmäßigkeit des Rhythmus und der
    GPS-Ortswechsel (gegen Handy-Schütteln).
  - *Gym*: Studio-Standort einmal festlegen, Check-in und Check-out im Geofence (100 m),
    Mindestaufenthalt, Foto nur über die Live-Kamera (`getUserMedia`, kein Datei-Upload) mit
    eingebranntem Tagescode und Zeitstempel.
  - Daraus entsteht ein **Vertrauenswert 0–100** mit sichtbarer Prüfliste:
    ≥ 80 erfüllt, 40–79 „wird geprüft“, < 40 abgelehnt.
- **Pool**: simulierte Mitspielende (Anzahl und Zuverlässigkeit einstellbar), laufende und
  endgültige Abrechnung mit Bonus, Spende und Kontrollsumme.
- **Konto**: Buchungsjournal, das nur angehängt wird.
- **Entwicklermodus** (versteckt): unter „Mehr“ fünfmal auf die Versionszeile tippen.
  Tag beenden, bis zum Ende vorspulen, Datum/Uhrzeit simulieren, kurze Ziele (20 Sek.
  Spaziergang, 30 Schritte, 15 Sek. Gym), Tag ohne Sensoren erfüllen, Prüf-Entscheidung
  simulieren, Sensor-Rohdaten exportieren, alle Daten zurücksetzen.

## Regeln, wie sie umgesetzt sind

- Alle Beträge intern in Cent als Integer.
- Joker: 2 bei 30 Tagen, 1 bei 7 Tagen; werden automatisch eingesetzt, sobald ein Tag ohne
  gültigen Nachweis endet.
- Ein Tag läuft 00:00–23:59 in der Zeitzone beim Start (auch über Sommer-/Winterzeit korrekt).
  Ein Nachweis zählt für den Tag, an dem die Aufzeichnung begann, und kann bis 02:00 am
  Folgetag eingereicht werden. Erst um 02:00 wird der Tag abgeschlossen.
- Verpasster Tag nach Jokern: Tagessatz (Einsatz ÷ Tage) verfällt.
- Bonus = verfallene Summe ÷ Zahl der Durchzieher (kein verpasster Tag; Joker-Tage sind
  erlaubt), Rundungsrest an „Spende“. Kontrollsumme Einsätze − Auszahlungen − Spende = 0.

Entscheidungen, die das Konzept offen lässt bzw. von denen diese Version abweicht:

| Thema | Umsetzung hier |
| --- | --- |
| Tagessatz geht nicht in ganzen Cent auf (z. B. 10 € ÷ 30) | Kumulativ abgerundet: der n-te verpasste Tag kostet `floor(E·n/T) − floor(E·(n−1)/T)`. So ergeben alle Tage zusammen exakt den Einsatz. |
| Niemand zieht durch | Der ganze Pool geht an die Spende. |
| „Wird geprüft“ | Zählt vorläufig als erfüllt und wird bei der Abrechnung als erfüllt gewertet, weil es kein Prüfteam gibt. Im Entwicklermodus lässt sich die Entscheidung simulieren. |
| Teilnahmegebühr aus dem Prototyp (8 %) | Nicht enthalten, da es keine Zahlungen gibt. |
| Start des Pools | Sofort; der Tag der Einrichtung ist Tag 1. |
| Gym-Aufenthalt | Check-in und Check-out statt durchgehender Messung, weil der Browser im Hintergrund keinen Standort liefert. Solange die App offen ist, misst sie zwischendurch nach. |

## Bekannte Grenzen im Browser – Gründe für eine spätere native App

1. **Kein Health Connect / kein System-Schrittzähler.** Schritte werden nur gezählt, solange
   die App sichtbar und der Bildschirm an ist. 7.000 Schritte so zu sammeln ist im Alltag
   unpraktisch; nativ käme der Wert aus Health Connect.
2. **Keine Aufzeichnung im Hintergrund.** GPS und Bewegungssensor pausieren, sobald die App
   in den Hintergrund geht oder der Bildschirm sperrt. Deshalb der Wake Lock (kostet Akku).
3. **Keine Geräte-Integrität.** Play Integrity / App Attest gibt es im Browser nicht.
   Gerootete Geräte, Emulatoren oder manipulierter Code sind nicht erkennbar.
4. **Simulierte Standorte sind nicht erkennbar.** Der Browser meldet Mock Location nicht.
   Ein sauber in Gehtempo abgespieltes Fake-GPS fällt nur auf, wenn die Schritte fehlen –
   und auch die lassen sich durch Schütteln erzeugen.
5. **Foto ohne Inhaltsprüfung.** Das Foto kommt sicher aus der Live-Kamera und trägt den
   Tagescode, aber niemand prüft, ob ein Studio zu sehen ist. Der Tagescode wird lokal
   erzeugt; ein Server müsste ihn ausgeben und prüfen.
6. **Studio-Standort frei wählbar.** Man kann auch das eigene Wohnzimmer als Studio
   festlegen. Ein Server müsste gegen bekannte Studios prüfen.
7. **Alles liegt lokal.** IndexedDB lässt sich über die Entwicklerwerkzeuge verändern, die
   Uhr des Geräts lässt sich verstellen, Mitspielende sind simuliert. „Journal nur anhängen“
   ist hier eine Eigenschaft des Codes, keine Garantie gegen Manipulation.
8. **Schwellenwerte sind an synthetischen Messreihen kalibriert.** Die Testdaten in
   `tests/fixtures/traces.ts` sind erzeugt, nicht auf einem Handy aufgezeichnet. Schrittzähler
   und Schüttler-Erkennung müssen mit echten Aufnahmen nachjustiert werden (Export im
   Entwicklermodus: Schritte → „Sensor-Rohdaten exportieren“).
9. **iPhone zusätzlich:** kein Zugriff auf Apple Health; der Bewegungssensor muss nach jedem
   App-Start neu erlaubt werden; der Wake Lock funktioniert in der installierten App erst ab
   iOS 18.4 zuverlässig; Safari kann Daten nicht installierter Websites nach einigen Tagen
   ohne Nutzung löschen. Es gibt keine native iOS-App – auf dem iPhone läuft dieselbe Web-App.

## Aufbau

```
src/domain/   reine Logik, ohne Browser-APIs, mit Unit-Tests
  rules.ts    Joker, Verfall, Abrechnung, Pool-Simulation, Tagescode
  time.ts     Tagesgrenzen, Zeitzone, Nachreichfrist
  engine.ts   Tage abschließen, Buchungen erzeugen, abrechnen
  geo.ts      GPS-Strecke, Tempo, Sprünge, Geofence
  steps.ts    Schrittzähler und Rhythmus-Statistik
  proof.ts    Prüflisten und Vertrauenswert je Aktivität
src/sensors/  dünne Hüllen um Geolocation, Wake Lock, DeviceMotion
src/data/     IndexedDB (idb) und App-Zustand
src/ui/       Bildschirme (Preact)
tests/        Vitest
e2e/          Playwright
```

## Veröffentlichen mit GitHub Pages

Standort, Bewegungssensor, Kamera und Service Worker brauchen HTTPS (oder `localhost`).
GitHub Pages liefert HTTPS kostenlos; bei einem kostenlosen Konto muss das Repository
dafür öffentlich sein. Die Seite ist dann für alle aufrufbar, enthält aber keine Daten –
alles bleibt auf dem jeweiligen Gerät.

1. Projekt in ein GitHub-Repository pushen (Branch `main`).
2. Im Repository unter *Settings → Pages → Build and deployment* als Quelle
   **GitHub Actions** wählen.
3. Der Workflow `.github/workflows/pages.yml` läuft bei jedem Push auf `main`: `npm ci`,
   Unit-Tests, `npm run build`, Veröffentlichung von `dist/`.
4. Die App liegt danach unter `https://<name>.github.io/<repo>/`.

Der Repository-Name muss nirgends eingetragen werden: Der Build nutzt relative Pfade
(`base: './'` in `vite.config.ts`), `start_url` und `scope` im Manifest sind relativ, und der
Service Worker registriert sich im eigenen Ordner. Geprüft mit einem Build, der unter einem
Unterpfad `/mein-repo/` ausgeliefert wurde (Start, Icons, Offline-Betrieb).

## Auf dem Handy installieren

1. Auf dem Android-Handy **Chrome** öffnen und `https://<name>.github.io/<repo>/` aufrufen.
2. Menü ⋮ → **„App installieren“** (bzw. „Zum Startbildschirm hinzufügen“). In der App gibt
   es unter „Mehr“ auch einen Knopf dafür, sobald Chrome die Installation anbietet.
3. Die App vom Startbildschirm starten. Sie läuft dann im Vollbild und auch ohne Internet.
4. Beim ersten Nachweis fragt Chrome nach Berechtigungen – jeweils **„Beim Verwenden der
   App zulassen“**: Standort (alle Aktivitäten), Kamera (Gym), ggf. Bewegungssensoren.
   Für den Standort in den Android-Einstellungen „Genauen Standort verwenden“ aktiv lassen.
5. Zum schnellen Ausprobieren: unter „Mehr“ fünfmal auf die Versionszeile tippen und im
   Entwicklermodus „Kurze Ziele“ einschalten (20 Sek. Spaziergang, 30 Schritte, 15 Sek. Gym).

Hinweise für den Test:

- Während einer Aufzeichnung die App offen lassen. Der Bildschirm bleibt an (Wake Lock);
  im Energiesparmodus kann Android das verweigern – dann zeigt die App „kann ausgehen“.
- Updates kommen automatisch: Nach einem neuen Push lädt die App beim nächsten Start die
  neue Version (ggf. einmal schließen und wieder öffnen).
- Die Daten liegen im Browser-Speicher dieser Seite. „Websitedaten löschen“ in Chrome oder
  das Deinstallieren der App löscht Challenge und Journal.

## Auf dem iPhone installieren

Dieselbe Adresse funktioniert auf dem iPhone. Eine native iOS-App gibt es nicht.

1. In **Safari** `https://<name>.github.io/<repo>/` öffnen.
2. Teilen-Symbol (Quadrat mit Pfeil nach oben) → **„Zum Home-Bildschirm“** → „Hinzufügen“.
   Einen Installieren-Knopf wie unter Android gibt es auf dem iPhone nicht.
3. Die App vom Home-Bildschirm starten. Bitte installiert nutzen, damit Safari die Daten
   nicht nach einigen Tagen löscht.
4. Berechtigungen erlauben: Standort („Beim Verwenden der App“, genauer Standort), Kamera
   (Gym) und – nach Tipp auf „Zählen starten“ bzw. „Aufzeichnung starten“ – Bewegung und
   Ausrichtung.
5. Bleibt der Bildschirm bei einer Aufzeichnung nicht an (Anzeige „kann ausgehen“):
   Einstellungen → Anzeige & Helligkeit → Automatische Sperre vorübergehend auf „Nie“.

Stand der iPhone-Unterstützung: Der Code ist für Safari angepasst (Farben ohne `light-dark()`,
Home-Bildschirm-Icon und Metadaten, Abfrage des Bewegungssensors aus einem Tipp heraus,
Kamera mit `playsinline`/`autoplay`, abgesicherte GPS-Zeitstempel). **Getestet wurde das
weder auf einem iPhone noch in WebKit** – die automatischen Tests laufen nur in Chromium.

## Ohne Veröffentlichung testen (USB)

Auf dem Rechner `npm run build && npm run preview`, Handy mit aktiviertem USB-Debugging
anschließen, `adb reverse tcp:4173 tcp:4173` ausführen und auf dem Handy
`http://localhost:4173` in Chrome öffnen. `localhost` gilt als sicherer Kontext, alle
Sensoren funktionieren. Ist die App einmal geladen, sollte sie dank Service Worker auch
ohne Kabel weiterlaufen (auf dem Handy noch nicht ausprobiert).
