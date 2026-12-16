import { useEffect, useRef, useState } from 'preact/hooks';
import { TrackMeter } from '../domain/geo';
import { evaluateSteps, fmtKm, type Evaluation } from '../domain/proof';
import { addStepTimes, cadencePerMin, emptyCadence, StepDetector, type CadenceStats, type Sample } from '../domain/steps';
import { kvGet, kvSet } from '../data/db';
import { currentDay, getState, now, submitProof, useStore } from '../data/store';
import { isIos, keepAwake, watchFixes, watchMotion } from '../sensors/sensors';
import { Back, Result } from './common';
import type { ProofProps } from './Proof';

/** Tagesstand: Schritte sammeln sich über mehrere Sitzungen. */
interface StepsDay {
  steps: number;
  cadence: CadenceStats;
  gpsDistM: number;
  gpsSeen: boolean;
  firstAt: number;
}

interface Session {
  det: StepDetector;
  meter: TrackMeter;
  cadence: CadenceStats;
  samples: number;
  raw: Sample[];
  stops: (() => void)[];
}

const RAW_MAX = 12_000; // ca. 3–4 Minuten bei 60 Hz

export function ProofSteps({ onDone, goal }: ProofProps) {
  const s = useStore();
  const c = s.challenge!;
  const day = useRef(currentDay()).current;
  const key = `steps:${c.id}:${day}`;
  const [base, setBase] = useState<StepsDay | null>(null);
  const [counting, setCounting] = useState(false);
  const [, force] = useState(0);
  const [err, setErr] = useState('');
  const [gpsErr, setGpsErr] = useState('');
  const [ev, setEv] = useState<Evaluation | null>(null);
  const ses = useRef<Session | null>(null);
  const baseRef = useRef<StepsDay | null>(null);

  useEffect(() => {
    void kvGet<StepsDay>(key).then((v) => {
      const b = v ?? { steps: 0, cadence: emptyCadence(), gpsDistM: 0, gpsSeen: false, firstAt: 0 };
      baseRef.current = b;
      setBase(b);
    });
    return () => void pause();
  }, []);

  /** Tagesstand inklusive laufender Sitzung */
  function merged(): StepsDay {
    const b = baseRef.current!;
    const x = ses.current;
    if (!x) return b;
    x.cadence = addStepTimes(x.cadence, x.det.takeStepTimes());
    const t = x.meter.stats();
    return { steps: b.steps + x.det.steps, cadence: x.cadence, gpsDistM: b.gpsDistM + t.distanceM, gpsSeen: b.gpsSeen || t.medianAccM !== null, firstAt: b.firstAt || now() };
  }

  async function start() {
    const b = baseRef.current!;
    const x: Session = { det: new StepDetector(), meter: new TrackMeter(), cadence: { ...b.cadence, lastT: null }, samples: 0, raw: [], stops: [] };
    setErr('');
    setGpsErr('');
    const m = await watchMotion((sm) => {
      x.samples++;
      x.det.push(sm);
      if (getState().settings.devMode) {
        x.raw.push(sm);
        if (x.raw.length > RAW_MAX) x.raw.splice(0, RAW_MAX / 4);
      }
    });
    if (!m.supported)
      return setErr(
        isIos()
          ? 'Der Zugriff auf den Bewegungssensor wurde nicht erlaubt. Schließ die App vollständig, öffne sie neu und tippe bei der Nachfrage auf „Erlauben“.'
          : 'Dieser Browser gibt den Bewegungssensor nicht frei. Schritte lassen sich hier nicht zählen.',
      );
    ses.current = x;
    x.stops.push(m.stop);
    x.stops.push(watchFixes((f) => (x.meter.push(f), setGpsErr('')), setGpsErr, getState().settings.clockOffsetMs));
    x.stops.push(keepAwake());
    let n = 0;
    const id = setInterval(() => {
      force((v) => v + 1);
      n++;
      if (n === 4 && x.samples === 0) setErr('Der Bewegungssensor liefert keine Daten. Auf diesem Gerät lassen sich keine Schritte zählen.');
      if (n % 10 === 0) void kvSet(key, merged());
    }, 1000);
    x.stops.push(() => clearInterval(id));
    setCounting(true);
  }

  async function pause() {
    const x = ses.current;
    if (!x) return;
    x.stops.forEach((f) => f());
    const m = merged();
    ses.current = null;
    baseRef.current = m;
    setBase(m);
    setCounting(false);
    await kvSet(key, m);
  }

  async function submit() {
    await pause();
    const m = baseRef.current!;
    const e = evaluateSteps({ steps: m.steps, goal, cadence: m.cadence, gpsDistanceM: m.gpsSeen ? m.gpsDistM : null });
    const p = await submitProof(e, `${m.steps.toLocaleString('de-DE')} Schritte`, m.firstAt || now(), { day });
    if (!p) setErr('Dieser Nachweis kam zu spät: Der Tag ist bereits abgeschlossen.');
    setEv(e);
  }

  function exportRaw() {
    const x = ses.current;
    if (!x) return;
    const blob = new Blob([JSON.stringify({ note: 'Einsatz Rohdaten: t in ms, x/y/z in m/s² inkl. Schwerkraft', countedSteps: x.det.steps, samples: x.raw })], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `einsatz-sensor-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (!base) return null;
  if (ev)
    return (
      <>
        <h2>Schritte</h2>
        {err && <p class="err">{err}</p>}
        <Result ev={ev} onDone={onDone} />
      </>
    );

  const m = merged();
  const cad = cadencePerMin(m.cadence);
  return (
    <>
      {!counting && <Back onClick={onDone} />}
      <h2>Schritte</h2>
      <p class="sub">Tag {day} · Ziel {goal.toLocaleString('de-DE')} Schritte</p>
      <div class="card center">
        <div class="big" data-testid="steps">{m.steps.toLocaleString('de-DE')}</div>
        <div class="sub" style={{ margin: '4px 0 0' }}>von {goal.toLocaleString('de-DE')} Schritten heute</div>
        <div class="progress">
          <div style={{ width: `${Math.min(100, (m.steps / goal) * 100)}%` }} />
        </div>
      </div>
      <div class="live">
        <div>
          <small>Schritte/Min.</small>
          <b>{cad ? Math.round(cad) : '–'}</b>
        </div>
        <div>
          <small>GPS-Strecke</small>
          <b>{m.gpsSeen ? fmtKm(m.gpsDistM) : '–'}</b>
        </div>
        <div>
          <small>Status</small>
          <b>{counting ? 'zählt' : 'pausiert'}</b>
        </div>
      </div>
      <p class="note">Gezählt wird nur, solange diese Seite offen und der Bildschirm an ist – der Browser hat keinen Zugriff auf den Schrittzähler des Systems. Trag das Handy am Körper oder in der Hand. GPS läuft mit, damit Schütteln am Schreibtisch auffällt.</p>
      {err && <p class="err">{err}</p>}
      {gpsErr && counting && <p class="err">{gpsErr}</p>}
      {counting ? (
        <button class="btn wide" onClick={pause}>
          Pausieren
        </button>
      ) : (
        <button class="btn pri wide" onClick={start}>
          {m.steps ? 'Weiterzählen' : 'Zählen starten'}
        </button>
      )}
      <button class={`btn wide ${m.steps >= goal ? 'pri' : ''}`} disabled={m.steps < goal} onClick={submit}>
        {m.steps >= goal ? 'Nachweis einreichen' : `Noch ${(goal - m.steps).toLocaleString('de-DE')} Schritte bis zum Einreichen`}
      </button>
      {s.settings.devMode && counting && (
        <button class="btn link wide" onClick={exportRaw}>
          Sensor-Rohdaten der letzten Minuten exportieren (JSON)
        </button>
      )}
    </>
  );
}
