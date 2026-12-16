import { useEffect, useRef, useState } from 'preact/hooks';
import { GEO, inGeofence, type Fix } from '../domain/geo';
import { evaluateGym, fmtDur, type Evaluation, type GymInput } from '../domain/proof';
import { dayCode } from '../domain/rules';
import { dayForProof, dayNumber } from '../domain/time';
import { kvDel, kvGet, kvSet } from '../data/db';
import { getState, now, setStudio, submitProof, useStore, useTicker } from '../data/store';
import { fixOnce, keepAwake, watchFixes } from '../sensors/sensors';
import { Back, Result } from './common';
import type { ProofProps } from './Proof';

export const GYM_RADIUS_M = 100;

interface GymSession {
  checkIn: GymInput['checkIn'];
  pings: { inside: number; outside: number };
  photo?: { t: number; code: string; blob: Blob };
}

/** Live-Kamera: Es gibt bewusst keinen Datei-Upload. Der Tagescode wird ins Bild eingebrannt. */
function Camera({ code, onShot, onCancel }: { code: string; onShot: (blob: Blob) => void; onCancel: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState('');
  const [ready, setReady] = useState(false);
  useTicker(1000);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let gone = false;
    if (!navigator.mediaDevices?.getUserMedia) {
      setErr('Dieser Browser bietet keinen Kamerazugriff.');
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false })
      .then((st) => {
        if (gone) return st.getTracks().forEach((t) => t.stop());
        stream = st;
        if (video.current) {
          video.current.srcObject = st;
          void video.current.play().then(() => setReady(true));
        }
      })
      .catch(() => setErr('Kamerazugriff wurde abgelehnt oder ist nicht möglich.'));
    return () => {
      gone = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const stamp = new Date(now()).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });

  function shoot() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const k = Math.min(1, 960 / v.videoWidth);
    const cv = document.createElement('canvas');
    cv.width = Math.round(v.videoWidth * k);
    cv.height = Math.round(v.videoHeight * k);
    const g = cv.getContext('2d')!;
    g.drawImage(v, 0, 0, cv.width, cv.height);
    const h = Math.round(cv.height * 0.1);
    g.fillStyle = '#e8472a';
    g.fillRect(0, cv.height - h, cv.width, h);
    g.fillStyle = '#fff';
    g.font = `700 ${Math.round(h * 0.5)}px sans-serif`;
    g.textBaseline = 'middle';
    g.fillText(`Einsatz · Code ${code}`, h * 0.3, cv.height - h / 2);
    g.textAlign = 'right';
    g.font = `500 ${Math.round(h * 0.34)}px sans-serif`;
    g.fillText(stamp, cv.width - h * 0.3, cv.height - h / 2);
    cv.toBlob((b) => b && onShot(b), 'image/jpeg', 0.8);
  }

  return (
    <>
      <h2>Foto mit Tagescode</h2>
      <p class="sub">Nur Live-Aufnahme, kein Upload aus der Galerie. Der Code wird ins Bild eingebrannt.</p>
      {err ? (
        <p class="err">{err}</p>
      ) : (
        <div class="cam">
          <video ref={video} playsInline muted autoPlay />
          <div class="code">
            <span data-testid="code">Code {code}</span>
            <span>{stamp}</span>
          </div>
        </div>
      )}
      <button class="btn pri wide" disabled={!ready} onClick={shoot}>
        Auslösen
      </button>
      <button class="btn wide" onClick={onCancel}>
        Abbrechen
      </button>
    </>
  );
}

function BlobImg({ blob }: { blob: Blob }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url ? <img class="thumb" src={url} alt="Aufgenommenes Foto mit eingeblendetem Tagescode" /> : null;
}

export function ProofGym({ onDone, goal }: ProofProps) {
  const c = useStore().challenge!;
  useTicker(1000);
  const key = `gym:${c.id}`;
  const [loaded, setLoaded] = useState(false);
  const [ses, setSes] = useState<GymSession | null>(null);
  const [fix, setFix] = useState<Fix | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [cam, setCam] = useState(false);
  const [ev, setEv] = useState<Evaluation | null>(null);
  const [shot, setShot] = useState<Blob | null>(null);
  const sesRef = useRef<GymSession | null>(null);
  const lastPing = useRef(0);
  /** Ankunftszeit des letzten Fixes (echte Uhr) */
  const seenAt = useRef(0);
  sesRef.current = ses;

  const update = (next: GymSession | null) => {
    setSes(next);
    sesRef.current = next;
    void (next ? kvSet(key, next) : kvDel(key));
  };

  useEffect(() => {
    void kvGet<GymSession>(key).then((v) => {
      // Sitzung von einem bereits abgeschlossenen Tag verwerfen
      if (v && dayForProof(v.checkIn.t, now(), c) === null) v = undefined;
      setSes(v ?? null);
      setLoaded(true);
    });
    const stopAwake = keepAwake();
    const stop = watchFixes(
      (f) => {
        setFix(f);
        seenAt.current = Date.now();
        setErr('');
        const s = sesRef.current;
        const studio = getState().challenge?.studio;
        // Zwischenmessung höchstens alle 30 s, solange die App offen ist
        if (s && studio && f.acc <= GEO.maxAccuracyM && f.t - lastPing.current >= 30_000) {
          lastPing.current = f.t;
          const inside = inGeofence(f, studio, GYM_RADIUS_M).inside;
          update({ ...s, pings: { inside: s.pings.inside + (inside ? 1 : 0), outside: s.pings.outside + (inside ? 0 : 1) } });
        }
      },
      setErr,
      getState().settings.clockOffsetMs,
    );
    return () => {
      stop();
      stopAwake();
    };
  }, []);

  const studio = c.studio;
  const where = fix && studio ? inGeofence(fix, studio, GYM_RADIUS_M) : null;
  const goodFix = !!fix && fix.acc <= GEO.maxAccuracyM;

  /**
   * Aktuelle Position. Die laufende Ortung meldet sich bei unverändertem Standort nicht
   * unbedingt neu – dann wird kurz aktiv nachgefragt und sonst die letzte Messung genommen.
   */
  async function freshFix(): Promise<Fix> {
    const age = () => Date.now() - seenAt.current;
    if (fix && age() < 20_000) return fix;
    const asked = await Promise.race([fixOnce(getState().settings.clockOffsetMs).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 8000))]);
    if (asked) return asked;
    if (fix && age() < 5 * 60_000) return fix;
    throw new Error('Kein aktueller Standort. Bitte kurz warten, bis das GPS-Signal da ist.');
  }
  const stamp = (f: Fix) => ({ t: now(), accM: f.acc, ...inGeofence(f, c.studio!, GYM_RADIUS_M) });

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setErr('');
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Das hat nicht geklappt.');
    }
    setBusy(false);
  }

  const saveStudio = () =>
    run(async () => {
      const f = await freshFix();
      if (f.acc > GEO.maxAccuracyM) throw new Error(`Standort zu ungenau (± ${Math.round(f.acc)} m). Versuch es am Eingang oder am Fenster noch einmal.`);
      await setStudio({ lat: f.lat, lon: f.lon, accM: f.acc, setAt: now() });
    });

  const checkIn = () =>
    run(async () => {
      const f = await freshFix();
      const s = stamp(f);
      if (!s.inside) throw new Error(`Du bist ${Math.round(s.distanceM)} m vom Studio entfernt. Einchecken geht nur im Umkreis von ${GYM_RADIUS_M} m.`);
      lastPing.current = f.t;
      update({ checkIn: s, pings: { inside: 0, outside: 0 } });
    });

  const checkOut = () =>
    run(async () => {
      const s = sesRef.current!;
      const f = await freshFix();
      const day = dayNumber(s.checkIn.t, c);
      const input: GymInput = { checkIn: s.checkIn, checkOut: stamp(f), pings: s.pings, photo: s.photo ? { t: s.photo.t, code: s.photo.code } : null, expectedCode: dayCode(c.seed, day), goalMs: goal, radiusM: GYM_RADIUS_M };
      const e = evaluateGym(input);
      const p = await submitProof(e, `${fmtDur(input.checkOut!.t - s.checkIn.t)} im Studio`, s.checkIn.t, { photo: s.photo?.blob });
      if (!p) setErr('Dieser Nachweis kam zu spät: Der Tag des Check-ins ist bereits abgeschlossen.');
      setShot(s.photo?.blob ?? null);
      update(null);
      setEv(e);
    });

  if (!loaded) return null;
  if (ev)
    return (
      <>
        <h2>Gym</h2>
        {err && <p class="err">{err}</p>}
        <Result ev={ev} onDone={onDone}>
          {shot && (
            <div class="card">
              <b>Dein Foto</b>
              <BlobImg blob={shot} />
            </div>
          )}
        </Result>
      </>
    );
  if (cam && ses)
    return (
      <Camera
        code={dayCode(c.seed, dayNumber(ses.checkIn.t, c))}
        onCancel={() => setCam(false)}
        onShot={(blob) => {
          update({ ...ses, photo: { t: now(), code: dayCode(c.seed, dayNumber(ses.checkIn.t, c)), blob } });
          setCam(false);
        }}
      />
    );

  const gps = !fix ? 'Warte auf GPS-Signal …' : `GPS ± ${Math.round(fix.acc)} m${where ? ` · ${Math.round(where.distanceM)} m vom Studio` : ''}`;
  const stay = ses ? now() - ses.checkIn.t : 0;

  return (
    <>
      <Back onClick={onDone} />
      <h2>Gym</h2>
      {!studio ? (
        <>
          <p class="sub">Schritt 1 von 1 vorab: Leg einmalig fest, wo dein Studio ist.</p>
          <div class="card">
            <b>Studio-Standort festlegen</b>
            <p class="sub" style={{ margin: '4px 0 10px' }}>Stell dich ins Studio und tippe auf den Knopf. Der Standort gilt für die ganze Challenge und lässt sich nicht mehr ändern.</p>
            <p class="note" data-testid="gps">{gps}</p>
            <button class="btn pri wide" disabled={busy || !goodFix} onClick={saveStudio}>
              Hier ist mein Studio
            </button>
          </div>
        </>
      ) : !ses ? (
        <>
          <p class="sub">Ziel: {fmtDur(goal)} im Studio, dazu ein Live-Foto mit Tagescode.</p>
          <div class="card">
            <div class="row between">
              <b>Check-in</b>
              {where && <span class={`pill ${where.inside ? 'ok' : 'bad'}`}>{where.inside ? 'im Studio' : 'nicht im Studio'}</span>}
            </div>
            <p class="note" data-testid="gps">{gps}</p>
            <button class="btn pri wide" disabled={busy || !where?.inside} onClick={checkIn}>
              Jetzt einchecken
            </button>
          </div>
          <p class="note">Zwischen Check-in und Check-out darfst du die App schließen. Solange sie offen ist, misst sie zwischendurch nach.</p>
        </>
      ) : (
        <div data-testid="checkedin">
          <p class="sub">Eingecheckt um {new Date(ses.checkIn.t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr</p>
          <div class="card center">
            <div class="sub" style={{ margin: 0 }}>Aufenthalt</div>
            <div class="big" data-testid="stay">{fmtDur(stay)}</div>
            <div class="progress">
              <div style={{ width: `${Math.min(100, (stay / goal) * 100)}%` }} />
            </div>
            <div class="sub">{stay >= goal ? 'Ziel erreicht' : `Ziel ${fmtDur(goal)}`}</div>
          </div>
          <div class="card">
            <div class="row between">
              <b>Foto mit Tagescode</b>
              <span class={`pill ${ses.photo ? 'ok' : ''}`}>{ses.photo ? 'aufgenommen' : 'fehlt noch'}</span>
            </div>
            {ses.photo && <BlobImg blob={ses.photo.blob} />}
            <button class="btn wide" style={{ marginTop: '10px' }} onClick={() => setCam(true)}>
              {ses.photo ? 'Neues Foto aufnehmen' : 'Kamera öffnen'}
            </button>
          </div>
          <p class="note" data-testid="gps">{gps}</p>
          <button class={`btn wide ${stay >= goal && ses.photo ? 'pri' : 'hot'}`} disabled={busy} onClick={checkOut}>
            {stay < goal ? 'Vorzeitig auschecken (Ziel nicht erreicht)' : ses.photo ? 'Auschecken und einreichen' : 'Ohne Foto auschecken'}
          </button>
        </div>
      )}
      {err && <p class="err">{err}</p>}
    </>
  );
}
