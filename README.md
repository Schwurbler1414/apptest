# Einsatz – Testversion (Web-App und Android-App)

Fitness-App, in der man einen Betrag auf eine tägliche Aktivität setzt. Diese Version arbeitet
**ohne echtes Geld** (Spielgeld) und **ohne eigenen Server**. Es gibt sie in zwei Formen aus
demselben Code:

- **Android-App** (Capacitor, APK über GitHub Releases): liest echte Schritte aus
  **Health Connect** und tritt in der **Liga** gegen gesteuerte Mitspielende an.
- **Web-App** (PWA auf GitHub Pages) für Android (Chrome) und iPhone (Safari, ab iOS 16.4):
  Schritte über den Bewegungssensor, sonst gleicher Umfang.

Schnellstart fürs Android-Handy: Abschnitt [Android-App installieren](#android-app-installieren).

## Start

```bash
npm install
npm run dev        # Entwicklungsserver, http://localhost:5173
npm run build      # Typprüfung + Produktions-Build nach dist/ (inkl. Service Worker)
npm run preview    # dist/ ausliefern, http://localhost:4173
npm run liga -- --out public/liga/pool.json   # Liga-Datei für die lokale Entwicklung erzeugen
```

## Tests

```bash
npm test           # Unit-Tests (Vitest): Regeln, Zeit, GPS, Schrittzähler, Vertrauenswert,
                   # Health-Connect-Auswertung, Liga-Generator, Abrechnung mit Liga-Bots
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

## Bekannte Grenzen der Android-App

1. **Auf keinem echten Gerät getestet.** Health-Connect-Zugriff, Berechtigungsdialoge, GPS,
   Kamera und Bildschirm-wach-halten im WebView der App sind nur gebaut, nicht ausprobiert.
2. **Health Connect ist nicht fälschungssicher.** Manuelle Einträge werden erkannt; eine App
   mit Schreibrecht kann aber Schritte eintragen und als automatisch ausgeben. Play Integrity
   fehlt noch.
3. **Schritte hängen an der Fitness-App.** Health Connect zählt nicht selbst; manche Apps
   gleichen verzögert ab oder nur, wenn man sie öffnet.
4. **Spaziergang und Gym laufen wie im Browser** (App muss offen bleiben).
5. **Kein Play Store.** Installation und Updates per APK; Play Protect warnt.
6. **Liga statt echter Mitspielender.** Bots, öffentlich nachrechenbar (siehe Liga).

## Bekannte Grenzen im Browser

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

## Health Connect (Android-App)

**Plugin:** [`capacitor-health`](https://github.com/mley/capacitor-health) 8.4 mit Capacitor 8.
Gründe: wird aktiv gepflegt (letzte Version September 2026), liefert mit `queryRecords` jeden
Schritt-Eintrag einzeln samt Quell-App (`metadata.dataOrigin`) und der Angabe, ob er von Hand
eingetragen wurde (`metadata.recordingMethod == MANUAL_ENTRY`), und bringt Verfügbarkeitsprüfung,
Berechtigungsdialog und den Sprung in den Play Store mit. Geprüfte Alternativen:
`@capgo/capacitor-health` (am aktivsten, gibt die Aufzeichnungsart aber nicht heraus),
`@kiwi-health/capacitor-health-connect` (nur Capacitor 7), `capacitor-health-connect` (seit 2024
nicht mehr gepflegt). Einschränkung des gewählten Plugins: Die Aufzeichnungsart kommt nur als
„manuell ja/nein“ an, nicht als aktiv/automatisch/unbekannt.

**Auswertung** (`src/domain/health.ts`, mit Unit-Tests):

- Gewertet werden nur Einträge, die am jeweiligen Tag beginnen.
- Von Hand eingetragene Schritte zählen nicht; sie erscheinen in der Prüfliste und kosten Punkte.
- Schreiben mehrere Apps dieselben Schritte, zählt die Quelle mit den meisten automatisch
  aufgezeichneten Schritten – nicht die Summe.
- Unbekannte Quell-Apps und Einträge mit unmöglicher Schrittfrequenz (> 220 pro Minute) senken
  den Vertrauenswert.
- Bis 02:00 Uhr lässt sich der Vortag nachreichen (Umschalter „Gestern“).

**In der App:** eigener Berechtigungsdialog vor der Systemabfrage; fehlt Health Connect
(Android 9–13), führt ein Knopf in den Play Store; kommen heute keine Schritte an, erklärt ein
Hinweis, dass eine App wie Samsung Health, Fitbit oder Google Fit sie dort eintragen muss.
In der Web-Version gibt es Health Connect nicht: Dort zählt der Bewegungssensor, und der
Entwicklermodus kann Health Connect mit Beispieldaten vorführen.

## Liga: gesteuerte Mitspielende ohne Server

- Jeden Tag startet ein neuer Pool (Laufzeit und Einsatz aus `liga/liga.config.json`, derzeit
  7 Tage und 25 €). In der App tritt man dem heute startenden Pool bei.
- Der Workflow **GitHub Pages** läuft täglich kurz nach Mitternacht (Europe/Berlin), schreibt
  `liga/pool.json` fort und veröffentlicht sie neben der Web-App.
- Die Datei enthält **nur abgeschlossene Tage**. Bereits veröffentlichte Tage werden nie
  verändert: Der Workflow lädt die zuletzt veröffentlichte Datei und hängt nur an.
- Die App lädt die Datei, speichert sie für offline und rechnet die eigenen Tage mit den Bots
  zusammen (Rangliste, Pool, Bonus, Kontrollsumme). Abgerechnet wird, sobald auch der letzte
  Tag der Bots veröffentlicht ist.
- In der Liga gilt für alle Mitternacht in Europe/Berlin als Tagesgrenze.

**Persönlichkeiten anpassen:** `liga/liga.config.json` bearbeiten und committen. Änderungen
wirken nur auf noch nicht veröffentlichte Tage; laufende Pools behalten ihre Besetzung.

| Feld eines Typs | Bedeutung |
| --- | --- |
| `beschreibung` | Text in der Rangliste |
| `quote` | Wahrscheinlichkeit (0–1), an einem normalen Tag das Ziel zu schaffen |
| `quoteWochenende` | abweichende Quote an Samstag und Sonntag |
| `aenderungProTag` | Änderung der Quote je Tag der Challenge (negativ: lässt nach) |
| `jokerTag`, `jokerWahrscheinlichkeit` | pausiert an diesem Wochentag („Mo“ … „So“) bewusst, solange ein Joker übrig ist |
| `schummelt`, `erwischt` | reicht an verpassten Tagen einen gefälschten Nachweis ein; wird er erwischt, steht das in der Rangliste |

Hinweise: Seed und Generator sind öffentlich, wer will, kann die Zukunft also nachrechnen. Wer
das verhindern möchte, legt ein Repository-Secret `LIGA_SEED` an (beliebiger Text). GitHub
schaltet geplante Workflows ab, wenn 60 Tage lang nichts im Repository passiert; dann unter
*Actions* wieder einschalten.

## Android-App bauen und signieren

Der Workflow **Android-App** (`.github/workflows/android.yml`) baut bei jedem Push auf `main`
die APK und veröffentlicht sie als GitHub Release. Fester Download-Link:
`https://github.com/<name>/<repo>/releases/latest/download/einsatz.apk`

Damit sich Updates über die installierte App installieren lassen, wird immer mit demselben
Schlüssel signiert. Er liegt **nur** in den GitHub Secrets, nie im Repository:

| Secret | Inhalt |
| --- | --- |
| `EINSATZ_KEYSTORE_BASE64` | Keystore (PKCS12, Alias `einsatz`), Base64-kodiert |
| `EINSATZ_KEYSTORE_PASSWORD` | Passwort des Keystores |

Anlegen: Repository → *Settings → Secrets and variables → Actions → New repository secret*.
Ohne diese Secrets baut der Workflow nur eine Debug-APK als Artefakt und veröffentlicht nichts.
Einen eigenen Schlüssel erzeugt man so (die Ausgabe nicht weitergeben und sicher aufbewahren –
geht er verloren, muss die App vor dem nächsten Update deinstalliert werden):

```bash
keytool -genkeypair -storetype PKCS12 -keystore einsatz.p12 -alias einsatz \
  -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Einsatz Testversion"
base64 -w0 einsatz.p12   # → Wert für EINSATZ_KEYSTORE_BASE64
```

Lokal bauen (Android Studio bzw. Android SDK und JDK 21 nötig): `npm run android:sync`, dann
`cd android && ./gradlew assembleDebug`.

## Android-App installieren

1. **Prüfen, ob Schritte in Health Connect ankommen.** Einstellungen → Health Connect (bis
   Android 13: App „Health Connect“ aus dem Play Store) → *Daten und Zugriff → Aktivität →
   Schritte*. Steht dort nichts von heute, in Samsung Health / Fitbit / Google Fit die
   Verbindung zu Health Connect einschalten und „Schritte“ schreiben lassen.
2. **APK installieren.** Auf dem Handy den Download-Link oben öffnen, `einsatz.apk` laden und
   antippen. Android fragt, ob der Browser Apps installieren darf („unbekannte Quellen“) –
   erlauben. Play Protect meldet eine unbekannte App – „Trotzdem installieren“.
3. **Berechtigungen und Liga.** App öffnen → „Challenge wählen“ → „7.000 Schritte“ → „Liga“ →
   beitreten. Unter „Schritte zählen“ den Zugriff erlauben (im Health-Connect-Dialog „Schritte“
   einschalten). Ab dem Tagesziel lässt sich der Nachweis einreichen.

## Aufbau

```
src/domain/   reine Logik, ohne Browser-APIs, mit Unit-Tests
  rules.ts    Joker, Verfall, Abrechnung, Pool-Simulation, Tagescode
  time.ts     Tagesgrenzen, Zeitzone, Nachreichfrist
  engine.ts   Tage abschließen, Buchungen erzeugen, abrechnen
  geo.ts      GPS-Strecke, Tempo, Sprünge, Geofence
  steps.ts    Schrittzähler und Rhythmus-Statistik
  proof.ts    Prüflisten und Vertrauenswert je Aktivität
  health.ts   Auswertung der Schritte aus Health Connect
  liga.ts     Generator und Format der Liga-Datei
src/sensors/  dünne Hüllen um Geolocation, Wake Lock, DeviceMotion
src/native/   Android-App: Plattform-Erkennung, Health-Connect-Plugin
android/      Android-Projekt (Capacitor)
liga/         Konfiguration der gesteuerten Mitspielenden
scripts/      Liga-Datei erzeugen, Icons erzeugen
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
