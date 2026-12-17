import { useEffect, useMemo, useState } from 'preact/hooks';
import { evaluateHealthSteps, summarizeHealth, type HealthSummary } from '../domain/health';
import type { Evaluation } from '../domain/proof';
import { dayNumber, dayStart } from '../domain/time';
import { bestProof, now, submitProof, useStore } from '../data/store';
import { healthProvider, type HealthState } from '../native/health';
import { Back, Result } from './common';
import type { ProofProps } from './Proof';

const n = (x: number) => x.toLocaleString('de-DE');

/** Schritte aus Health Connect lesen, auswerten und als Nachweis einreichen. */
export function ProofHealth({ onDone, goal, onUseSensor }: ProofProps & { onUseSensor: () => void }) {
  const s = useStore();
  const c = s.challenge!;
  const provider = useMemo(() => healthProvider(s.settings.devMode && s.settings.healthDemo), []);
  const today = dayNumber(now(), c);
  // Gestern lässt sich bis 02:00 Uhr nachreichen, solange der Tag noch offen ist
  const canYesterday = today > 1 && c.results.length < today - 1 && bestProof(s.proofs, today - 1)?.verdict !== 'ok';
  const [day, setDay] = useState(Math.min(today, c.days));
  const [state, setState] = useState<HealthState | null>(null);
  const [sum, setSum] = useState<HealthSummary | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [asked, setAsked] = useState(false);
  const [ev, setEv] = useState<Evaluation | null>(null);

  async function load(forDay = day) {
    setBusy(true);
    setErr('');
    try {
      const st = await provider.state();
      setState(st);
      if (st === 'ready') {
        const from = dayStart(forDay, c);
        const to = dayStart(forDay + 1, c);
        setSum(summarizeHealth(await provider.read(from, Math.min(to, Math.max(from + 1, now()))), from, to));
        setLoadedAt(Date.now());
      }
    } catch {
      setErr('Die Schritte ließen sich nicht aus Health Connect lesen.');
    }
    setBusy(false);
  }

  useEffect(() => {
    void load();
    // nach der Rückkehr aus Health Connect oder einer Fitness-App neu lesen
    const onVis = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [day]);

  async function allow() {
    setBusy(true);
    setAsked(true);
    await provider.requestPermission();
    await load();
  }

  async function submit() {
    if (!sum) return;
    setBusy(true);
    const e = evaluateHealthSteps(sum, goal);
    const p = await submitProof(e, `${n(sum.counted)} Schritte aus ${sum.best?.label ?? 'Health Connect'}`, sum.lastAt ?? now(), { day, source: provider.demo ? 'dev' : 'sensor' });
    if (!p) setErr('Dieser Nachweis kam zu spät: Der Tag ist bereits abgeschlossen.');
    setEv(e);
    setBusy(false);
  }

  if (ev)
    return (
      <>
        <h2>Schritte</h2>
        {err && <p class="err">{err}</p>}
        <Result ev={ev} onDone={onDone} />
      </>
    );

  const sensorLink = (
    <button class="btn link wide" onClick={onUseSensor}>
      Stattdessen mit dem Bewegungssensor zählen
    </button>
  );

  return (
    <>
      <Back onClick={onDone} />
      <h2>Schritte</h2>
      <p class="sub">
        Tag {day} · Ziel {n(goal)} Schritte · Quelle: Health Connect{provider.demo ? ' (Beispieldaten im Entwicklermodus)' : ''}
      </p>

      {state === null && <p class="note">Health Connect wird geprüft …</p>}

      {state === 'unsupported' && (
        <div class="card">
          <b>Health Connect gibt es nur in der Android-App</b>
          <p class="sub">Im Browser kann Einsatz nicht auf Health Connect zugreifen. Hier zählt der Bewegungssensor, solange die Seite offen ist.</p>
          {sensorLink}
        </div>
      )}

      {state === 'missing' && (
        <div class="card" data-testid="hc-missing">
          <b>Health Connect fehlt</b>
          <p class="sub" style={{ marginBottom: '10px' }}>
            Auf Android 9 bis 13 ist Health Connect eine eigene App von Google. Installiere oder aktualisiere sie im Play Store und komm dann hierher zurück. Ab Android 14 gehört Health Connect zum System.
          </p>
          <button class="btn pri wide" onClick={() => provider.openStore()}>
            Health Connect im Play Store öffnen
          </button>
          <button class="btn wide" disabled={busy} onClick={() => load()}>
            Erneut prüfen
          </button>
          {sensorLink}
        </div>
      )}

      {state === 'no-permission' && (
        <div class="card" data-testid="hc-permission">
          <b>Zugriff auf deine Schritte</b>
          <p class="sub" style={{ marginBottom: '8px' }}>Einsatz liest aus Health Connect ausschließlich Schritte, und nur lesend:</p>
          <ul class="plain" style={{ marginBottom: '12px' }}>
            <li>
              <b>Anzahl und Zeitraum</b>
              <span>um deine Schritte dem richtigen Tag zuzuordnen</span>
            </li>
            <li>
              <b>Quell-App und Aufzeichnungsart</b>
              <span>von Hand eingetragene Schritte zählen nicht</span>
            </li>
          </ul>
          <p class="note">Die Daten bleiben auf diesem Gerät. Im nächsten Dialog bitte „Schritte“ erlauben.</p>
          <button class="btn pri wide" disabled={busy} onClick={allow}>
            Zugriff erlauben
          </button>
          {asked && !busy && (
            <>
              <p class="err">Der Zugriff wurde nicht erteilt. Android fragt nur wenige Male nach – danach geht es nur noch direkt in Health Connect unter „App-Berechtigungen“ → Einsatz.</p>
              <button class="btn wide" onClick={() => provider.openSettings()}>
                Health Connect öffnen
              </button>
            </>
          )}
          {sensorLink}
        </div>
      )}

      {state === 'ready' && sum && (
        <div data-testid="hc-data">
          {canYesterday && (
            <div class="seg">
              <button aria-pressed={day === today} onClick={() => setDay(today)}>
                Heute
              </button>
              <button aria-pressed={day === today - 1} onClick={() => setDay(today - 1)}>
                Gestern (bis 02:00)
              </button>
            </div>
          )}
          <div class="card center">
            <div class="big" data-testid="hc-steps">{n(sum.counted)}</div>
            <div class="sub" style={{ margin: '4px 0 0' }}>von {n(goal)} Schritten gewertet</div>
            <div class="progress">
              <div style={{ width: `${Math.min(100, (sum.counted / goal) * 100)}%` }} />
            </div>
          </div>

          {sum.counted === 0 ? (
            <div class="card" data-testid="hc-empty">
              <b>{sum.empty ? 'Heute sind noch keine Schritte in Health Connect angekommen' : 'Keine automatisch aufgezeichneten Schritte'}</b>
              <p class="sub" style={{ margin: '4px 0 10px' }}>
                Health Connect zählt nicht selbst. Eine App wie Samsung Health, Fitbit oder Google Fit muss deine Schritte dort eintragen. Öffne diese App, suche in ihren Einstellungen nach „Health Connect“ und erlaube ihr, Schritte zu schreiben. Manche Apps übertragen nur, wenn man sie öffnet, oder mit etwas Verzögerung.
              </p>
              <button class="btn wide" onClick={() => provider.openSettings()}>
                Health Connect öffnen
              </button>
            </div>
          ) : (
            <div class="card">
              <div class="lbl" style={{ marginTop: 0 }}>Quellen in Health Connect</div>
              <ul class="plain" data-testid="hc-origins">
                {sum.origins.map((o) => (
                  <li key={o.origin}>
                    <b>
                      {o.label}
                      {o === sum.best ? ' · gewertet' : ''}
                    </b>
                    <span>
                      {n(o.steps)} automatisch aufgezeichnet
                      {o.manualSteps > 0 ? ` · ${n(o.manualSteps)} von Hand eingetragen (zählen nicht)` : ''}
                      {!o.known ? ' · unbekannte App' : ''}
                    </span>
                  </li>
                ))}
              </ul>
              {sum.origins.filter((o) => o.steps > 0).length > 1 && <p class="note">Mehrere Apps melden oft dieselben Schritte. Gewertet wird deshalb nur die Quelle mit den meisten, nicht die Summe.</p>}
            </div>
          )}

          {err && <p class="err">{err}</p>}
          <button class="btn wide" disabled={busy} onClick={() => load()}>
            {busy ? 'Liest …' : 'Aktualisieren'}
          </button>
          <button class={`btn wide ${sum.counted >= goal ? 'pri' : ''}`} disabled={busy || sum.counted < goal} onClick={submit}>
            {sum.counted >= goal ? 'Nachweis einreichen' : `Noch ${n(goal - sum.counted)} Schritte bis zum Einreichen`}
          </button>
          <p class="note">Stand {loadedAt ? new Date(loadedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '–'} Uhr. Fehlen Schritte, öffne kurz deine Fitness-App, damit sie mit Health Connect abgleicht.</p>
        </div>
      )}
      {state !== 'ready' && err && <p class="err">{err}</p>}
    </>
  );
}
