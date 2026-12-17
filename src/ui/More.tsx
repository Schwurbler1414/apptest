import { useEffect, useState } from 'preact/hooks';
import { devEndDay, devFinish, devFulfill, devSetClock, now, resetAll, updateSettings, useStore, currentDay, bestProof } from '../data/store';
import { Back } from './common';
import { isIos } from '../sensors/sensors';
import { isNative, RELEASES_URL } from '../native/platform';

const LIMITS: [string, string][] = [
  ['Schritte nur bei offener App', 'Der Browser hat keinen Zugriff auf Health Connect (Android) bzw. Apple Health (iPhone) oder den Schrittzähler des Systems. Gezählt wird über den Beschleunigungssensor, und nur solange die App sichtbar und der Bildschirm an ist. Die Android-App liest Schritte dagegen aus Health Connect.'],
  ['Keine Aufzeichnung im Hintergrund', 'GPS und Bewegungssensor pausieren, sobald du die App verlässt oder den Bildschirm sperrst. Während einer Aufzeichnung hält die App den Bildschirm deshalb wach.'],
  ['Gerät und App nicht prüfbar', 'Es gibt im Browser kein Play Integrity bzw. App Attest. Gerootete oder gejailbreakte Geräte, Emulatoren oder veränderter App-Code lassen sich nicht erkennen.'],
  ['Simulierte Standorte nicht erkennbar', 'Fake-GPS-Apps (Mock Location) meldet der Browser nicht. Die App prüft nur Plausibilität: Tempo, Sprünge, Genauigkeit und ob Schritte zur Strecke passen.'],
  ['Foto ohne Inhaltsprüfung', 'Das Gym-Foto kommt sicher aus der Live-Kamera und trägt den Tagescode. Ob darauf ein Studio zu sehen ist, prüft in dieser Version niemand.'],
  ['Alles liegt nur auf diesem Gerät', 'Ohne Server sind Mitspielende simuliert, Daten lassen sich lokal verändern, und es gibt kein Prüfteam für Fälle mit „wird geprüft“.'],
];

/** Grenzen der Android-App (Capacitor): Schritte kommen aus Health Connect, der Rest läuft wie im Browser. */
const NATIVE_LIMITS: [string, string][] = [
  ['Schritte hängen an deiner Fitness-App', 'Health Connect zählt nicht selbst. Samsung Health, Fitbit, Google Fit oder eine andere App muss die Schritte dort eintragen – manche tun das verzögert oder nur, wenn man sie öffnet.'],
  ['Health Connect ist nicht fälschungssicher', 'Von Hand eingetragene Schritte erkennt Einsatz und zählt sie nicht. Eine App mit Schreibrecht kann aber Schritte eintragen und als automatisch aufgezeichnet ausgeben. Play Integrity gibt es in dieser Version noch nicht.'],
  ['Aufzeichnungsart nur als ja oder nein', 'Einsatz erfährt zu jedem Eintrag die Quell-App und ob er von Hand eingetragen wurde, aber nicht, ob er aktiv (Training) oder nebenbei aufgezeichnet wurde.'],
  ['Spaziergang und Gym nur bei offener App', 'GPS-Aufzeichnung und Gym-Check-in laufen wie im Browser: Die App muss dabei geöffnet bleiben, der Bildschirm bleibt an.'],
  ['Foto ohne Inhaltsprüfung', 'Das Gym-Foto kommt sicher aus der Live-Kamera und trägt den Tagescode. Ob darauf ein Studio zu sehen ist, prüft in dieser Version niemand.'],
  ['Mitspielende sind Bots', 'In der Liga trittst du gegen gesteuerte Mitspielende an, deren Ergebnisse täglich veröffentlicht werden. Deine eigenen Daten verlassen das Gerät nicht; es gibt keinen Server und kein Prüfteam.'],
  ['Updates von Hand', 'Die App kommt nicht aus dem Play Store. Eine neue Version installierst du, indem du die neue APK herunterlädst und öffnest – deine Daten bleiben dabei erhalten.'],
];

const IOS_LIMITS: [string, string][] = [
  ['iPhone: bitte zum Home-Bildschirm hinzufügen', 'Safari kann die Daten nicht installierter Websites nach einigen Tagen ohne Nutzung löschen. Installiert bleibt deine Challenge erhalten, und die App läuft im Vollbild.'],
  ['iPhone: Bildschirm bleibt nicht immer an', 'Der Wake Lock braucht mindestens iOS 16.4, in der installierten App erst ab iOS 18.4 zuverlässig. Zeigt die Aufzeichnung „kann ausgehen“, stell die automatische Sperre vorübergehend auf „Nie“.'],
  ['iPhone: Sensoren fragen jedes Mal nach', 'Den Bewegungssensor musst du nach jedem Neustart der App erneut erlauben; nach einer fortgesetzten Aufzeichnung zählt die App deshalb keine Schritte mit.'],
];

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
}
let deferred: InstallEvent | null = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e as InstallEvent;
});

export function More({ onBack }: { onBack?: () => void }) {
  const s = useStore();
  const [taps, setTaps] = useState(0);
  const [canInstall, setCanInstall] = useState(!!deferred);
  useEffect(() => {
    const h = () => setCanInstall(true);
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);
  const ios = isIos();
  const native = isNative();
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

  return (
    <>
      {onBack && <Back onClick={onBack} />}
      <h2>Mehr</h2>
      <p class="sub">Testversion ohne echtes Geld und ohne Server.</p>
      {!native && !ios && (
        <p class="note">
          Für echte Schritte aus Health Connect gibt es Einsatz auch als Android-App:{' '}
          <a href={RELEASES_URL}>zur APK auf GitHub</a>
        </p>
      )}

      {native ? (
        <p class="sub">Android-App {__APP_VERSION__}. Schritte kommen aus Health Connect.</p>
      ) : (
        <h3>App installieren</h3>
      )}
      {native ? null : standalone ? (
        <p class="sub">Die App ist installiert und funktioniert auch ohne Internet.</p>
      ) : canInstall ? (
        <button class="btn pri wide" onClick={() => deferred?.prompt().then(() => setCanInstall(false))}>
          Zum Startbildschirm hinzufügen
        </button>
      ) : ios ? (
        <p class="sub" data-testid="install-ios">
          In Safari: Teilen-Symbol (Quadrat mit Pfeil nach oben) → „Zum Home-Bildschirm“ → „Hinzufügen“. Danach läuft die App im Vollbild und auch offline. Auf dem iPhone geht das nur über dieses Menü, einen Installieren-Knopf gibt es nicht.
        </p>
      ) : (
        <p class="sub">In Chrome: Menü ⋮ → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“. Danach läuft die App auch offline.</p>
      )}

      <h3>Grenzen dieser Version</h3>
      <p class="sub">{native ? 'Was diese Testversion (noch) nicht kann:' : 'Als Web-App im Browser kann Einsatz manches nicht, was eine native App könnte:'}</p>
      <ul class="plain" data-testid="limits">
        {(native ? NATIVE_LIMITS : [...LIMITS, ...(ios ? IOS_LIMITS : [])]).map(([t, d]) => (
          <li key={t}>
            <b>{t}</b>
            <span>{d}</span>
          </li>
        ))}
      </ul>

      {s.settings.devMode && <Dev />}

      <button
        class="version"
        data-testid="version"
        onClick={() => {
          if (s.settings.devMode) return;
          if (taps + 1 >= 5) void updateSettings({ devMode: true });
          setTaps(taps + 1);
        }}
      >
        Einsatz {__APP_VERSION__}
        {!s.settings.devMode && taps >= 2 && ` · noch ${5 - taps}× tippen für den Entwicklermodus`}
      </button>
    </>
  );
}

function toInput(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function Dev() {
  const s = useStore();
  const c = s.challenge;
  const active = !!c && !c.settledAt;
  const [when, setWhen] = useState(toInput(now()));
  const day = currentDay();
  const todayOk = active && bestProof(s.proofs, day)?.verdict === 'ok';
  return (
    <div class="dev" data-testid="dev">
      <h3>Entwicklermodus</h3>
      <p class="sub">
        App-Uhr: {new Date(now()).toLocaleString('de-DE')}
        {s.settings.clockOffsetMs !== 0 && ' (simuliert)'}
        {c && ` · Zeitzone der Challenge: ${c.tz}`}
      </p>
      <label class="chk">
        <input type="checkbox" checked={s.settings.shortGoals} onChange={(e) => updateSettings({ shortGoals: e.currentTarget.checked })} />
        <span>Kurze Ziele zum Testen: 20 Sek. Spaziergang, 30 Schritte, 15 Sek. Gym</span>
      </label>
      <label class="chk">
        <input type="checkbox" checked={s.settings.healthDemo} onChange={(e) => updateSettings({ healthDemo: e.currentTarget.checked })} />
        <span>Health Connect mit Beispieldaten vorführen (nur im Browser; Nachweise gelten als Entwickler-Nachweis)</span>
      </label>
      <button class="btn wide" disabled={!active || todayOk || day > (c?.days ?? 0)} onClick={() => devFulfill()}>
        Heute ohne Sensoren als erfüllt markieren
      </button>
      <button class="btn wide" disabled={!active} onClick={() => devEndDay()}>
        Tag beenden (Uhr auf 02:01 am Folgetag)
      </button>
      <button class="btn wide" disabled={!active} onClick={() => devFinish(true)}>
        Bis zum Ende vorspulen: restliche Tage erfüllt
      </button>
      <button class="btn wide" disabled={!active} onClick={() => devFinish(false)}>
        Bis zum Ende vorspulen: ohne weitere Nachweise
      </button>
      <label class="f" for="simdate">Datum und Uhrzeit simulieren</label>
      <input id="simdate" type="datetime-local" value={when} onInput={(e) => setWhen(e.currentTarget.value)} />
      <div class="row" style={{ marginTop: '8px' }}>
        <button class="btn" disabled={!when} onClick={() => devSetClock(new Date(when).getTime())}>
          Uhr stellen
        </button>
        <button class="btn" disabled={s.settings.clockOffsetMs === 0} onClick={() => devSetClock(null)}>
          Echte Uhrzeit
        </button>
      </div>
      <p class="note">Bereits abgeschlossene Tage bleiben abgeschlossen, auch wenn du die Uhr zurückstellst. In der Liga lassen sich deine Tage vorspulen, abgerechnet wird aber erst mit den echten Bot-Ergebnissen.</p>
      <button
        class="btn hot wide"
        onClick={() => {
          if (confirm('Alle Daten dieser App auf diesem Gerät löschen?')) void resetAll();
        }}
      >
        Alle Daten zurücksetzen
      </button>
      <button class="btn link wide" onClick={() => updateSettings({ devMode: false, shortGoals: false, healthDemo: false })}>
        Entwicklermodus ausblenden
      </button>
    </div>
  );
}
