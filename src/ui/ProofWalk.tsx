import { useEffect, useRef, useState } from 'preact/hooks';
import { TrackMeter, type Fix, type TrackStats } from '../domain/geo';
import { evaluateWalk, fmtDur, fmtKm, type Evaluation } from '../domain/proof';
import { StepDetector } from '../domain/steps';
import { dayForProof } from '../domain/time';
import { kvDel, kvGet, kvSet } from '../data/db';
import { getState, now, submitProof, useStore } from '../data/store';
import { keepAwake, watchFixes, watchMotion } from '../sensors/sensors';
import { Back, Result } from './common';
import type { ProofProps } from './Proof';

interface Saved {
  startedAt: number;
  fixes: Fix[];
  steps: number;
  motion: boolean;
}

interface Rec {
  startedAt: number;
  meter: TrackMeter;
  fixes: Fix[];
  det: StepDetector;
  baseSteps: number;
  motion: boolean;
  lastAcc: number | null;
  stops: (() => void)[];
}

export function Route({ path }: { path: TrackStats['path'] }) {
  const W = 320;
  const H = 150;
  let d = '';
  if (path.length > 1) {
    const lat0 = path[0].lat;
    const kx = Math.cos((lat0 * Math.PI) / 180);
    const xs = path.map((p) => p.lon * kx);
    const ys = path.map((p) => -p.lat);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const span = Math.max(Math.max(...xs) - minX, Math.max(...ys) - minY, 1e-6);
    const k = (Math.min(W, H) - 24) / span;
    const ox = (W - (Math.max(...xs) - minX) * k) / 2;
    const oy = (H - (Math.max(...ys) - minY) * k) / 2;
    d = xs.map((x, i) => `${i ? 'L' : 'M'}${(ox + (x - minX) * k).toFixed(1)} ${(oy + (ys[i] - minY) * k).toFixed(1)}`).join(' ');
  }
  return (
    <svg class="route" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Aufgezeichnete Route">
      <defs>
        <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="1" fill="var(--mute)" opacity=".35" />
        </pattern>
      </defs>
      <rect width={W} height={H} fill="url(#grid)" />
      {d && <path d={d} fill="none" stroke="var(--blue)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />}
    </svg>
  );
}

export function ProofWalk({ onDone, goal }: ProofProps) {
  const c = useStore().challenge!;
  const key = `walk:${c.id}`;
  const [phase, setPhase] = useState<'idle' | 'rec' | 'result'>('idle');
  const [, force] = useState(0);
  const [err, setErr] = useState('');
  const [awake, setAwake] = useState<boolean | null>(null);
  const [resumed, setResumed] = useState(false);
  const [ev, setEv] = useState<Evaluation | null>(null);
  const rec = useRef<Rec | null>(null);

  const steps = (r: Rec) => (r.motion ? r.baseSteps + r.det.steps : null);
  const save = (r: Rec) => kvSet(key, { startedAt: r.startedAt, fixes: r.fixes, steps: steps(r) ?? 0, motion: r.motion } satisfies Saved);
  const stopSensors = (r: Rec) => {
    r.stops.forEach((f) => f());
    r.stops = [];
  };

  function start(saved?: Saved) {
    const r: Rec = { startedAt: saved?.startedAt ?? now(), meter: new TrackMeter(), fixes: saved?.fixes ?? [], det: new StepDetector(), baseSteps: saved?.steps ?? 0, motion: saved?.motion ?? false, lastAcc: null, stops: [] };
    r.fixes.forEach((f) => r.meter.push(f));
    rec.current = r;
    setErr('');
    r.stops.push(
      watchFixes(
        (f) => {
          r.fixes.push(f);
          r.meter.push(f);
          r.lastAcc = f.acc;
          setErr('');
        },
        setErr,
        getState().settings.clockOffsetMs,
      ),
    );
    r.stops.push(keepAwake(setAwake));
    void watchMotion((sm) => {
      r.motion = true;
      r.det.push(sm);
    }).then((m) => (rec.current === r && r.stops.length ? r.stops.push(m.stop) : m.stop()));
    let n = 0;
    const id = setInterval(() => {
      force((x) => x + 1);
      if (++n % 15 === 0) void save(r);
    }, 1000);
    r.stops.push(() => clearInterval(id));
    setPhase('rec');
  }

  async function finish() {
    const r = rec.current;
    if (!r) return;
    stopSensors(r);
    rec.current = null;
    const track = r.meter.stats();
    const e = evaluateWalk({ track, steps: steps(r), goalMs: goal });
    const p = await submitProof(e, `${fmtKm(track.distanceM)} in ${fmtDur(track.durationMs)}`, r.startedAt);
    await kvDel(key);
    if (!p) setErr('Dieser Nachweis kam zu spät: Der Tag der Aufzeichnung ist bereits abgeschlossen.');
    setEv(e);
    setPhase('result');
  }

  useEffect(() => {
    // unterbrochene Aufzeichnung fortsetzen (z. B. nach versehentlichem Schließen)
    void kvGet<Saved>(key).then((sv) => {
      if (!sv || rec.current) return;
      const last = sv.fixes[sv.fixes.length - 1]?.t ?? sv.startedAt;
      if (dayForProof(sv.startedAt, now(), c) !== null && now() - last < 30 * 60_000) {
        setResumed(true);
        start(sv);
      } else void kvDel(key);
    });
    return () => {
      const r = rec.current;
      if (r) {
        stopSensors(r);
        void save(r);
        rec.current = null;
      }
    };
  }, []);

  const r = rec.current;
  const st = r?.meter.stats();
  const dur = st?.durationMs ?? 0;

  return (
    <>
      {phase !== 'rec' && <Back onClick={onDone} />}
      <h2>Spaziergang</h2>
      {phase === 'idle' && (
        <>
          <p class="sub">Ziel: {fmtDur(goal)} am Stück in Geh- oder Lauftempo (3–15 km/h).</p>
          <div class="card">
            <p class="sub">Die App zeichnet deine Route per GPS auf und zählt nebenbei Schritte. Lass sie dabei geöffnet – der Bildschirm bleibt an, weil der Browser im Hintergrund nichts aufzeichnen darf.</p>
            <button class="btn pri wide" onClick={() => start()}>
              Aufzeichnung starten
            </button>
          </div>
        </>
      )}
      {phase === 'rec' && r && st && (
        <div data-testid="recording">
          <p class="sub">
            {resumed ? 'Aufzeichnung fortgesetzt · ' : ''}
            {st.medianAccM === null ? 'Warte auf GPS-Signal …' : 'Aufzeichnung läuft'}
          </p>
          <div class="card" style={{ padding: '8px' }}>
            <Route path={st.path} />
          </div>
          <div class="progress" aria-label="Fortschritt zum Ziel">
            <div style={{ width: `${Math.min(100, (dur / goal) * 100)}%` }} />
          </div>
          <p class="note">{dur >= goal ? 'Ziel erreicht – du kannst beenden.' : `Noch ${fmtDur(goal - dur)} bis zum Ziel`}</p>
          <div class="live">
            <div>
              <small>Dauer</small>
              <b data-testid="dur">{fmtDur(dur)}</b>
            </div>
            <div>
              <small>Strecke</small>
              <b data-testid="dist">{fmtKm(st.distanceM)}</b>
            </div>
            <div>
              <small>Ø Tempo</small>
              <b>{st.avgKmh.toLocaleString('de-DE', { maximumFractionDigits: 1 })} km/h</b>
            </div>
            <div>
              <small>Schritte</small>
              <b>{steps(r)?.toLocaleString('de-DE') ?? '–'}</b>
            </div>
            <div>
              <small>GPS</small>
              <b>{r.lastAcc === null ? '–' : `± ${Math.round(r.lastAcc)} m`}</b>
            </div>
            <div>
              <small>Bildschirm</small>
              <b>{awake ? 'bleibt an' : awake === false ? 'kann ausgehen' : '…'}</b>
            </div>
          </div>
          {awake === false && <p class="note">Wake Lock nicht verfügbar: Bitte verhindere selbst, dass der Bildschirm ausgeht.</p>}
          {err && <p class="err">{err}</p>}
          <button class={`btn wide ${dur >= goal ? 'pri' : 'hot'}`} onClick={finish}>
            {dur >= goal ? 'Beenden und einreichen' : 'Vorzeitig beenden (Ziel nicht erreicht)'}
          </button>
        </div>
      )}
      {phase === 'result' && ev && (
        <>
          {err && <p class="err">{err}</p>}
          <Result ev={ev} onDone={onDone} />
        </>
      )}
    </>
  );
}
