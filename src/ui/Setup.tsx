import { useEffect, useState } from 'preact/hooks';
import { ACTIVITIES, type ActivityId } from '../domain/proof';
import { joinablePool } from '../domain/liga';
import { dailyRateCents, DURATIONS, jokersFor, STAKES_EUR } from '../domain/rules';
import { now, refreshLiga, startChallenge, useStore } from '../data/store';
import { isNative } from '../native/platform';
import { Back, eur } from './common';

export function Setup({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const s = useStore();
  const [act, setAct] = useState<ActivityId>(isNative() ? 'steps' : 'walk');
  const [stake, setStake] = useState<number>(25);
  const [days, setDays] = useState<number>(7);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'liga' | 'lokal' | null>(null);
  const [loading, setLoading] = useState(false);

  // Beim Öffnen einmal frisch laden, damit der heutige Pool sicher dabei ist
  useEffect(() => {
    setLoading(true);
    void refreshLiga().finally(() => setLoading(false));
  }, []);

  const pool = s.liga ? joinablePool(s.liga, now()) : null;
  const useLiga = (mode ?? (pool ? 'liga' : 'lokal')) === 'liga';
  const cents = useLiga && s.liga ? s.liga.stakeCents : stake * 100;
  const len = useLiga && s.liga ? s.liga.days : days;
  const canStart = agree && !busy && (!useLiga || !!pool);

  return (
    <>
      <Back onClick={onBack} />
      <h2>Deine Challenge</h2>
      <p class="sub">Startet sofort. Heute ist Tag 1, ein Tag läuft von 00:00 bis 23:59 Uhr.</p>
      <div class="lbl">Tagesziel</div>
      <div class="choice">
        {Object.values(ACTIVITIES).map((a) => (
          <button key={a.id} aria-pressed={act === a.id} onClick={() => setAct(a.id)}>
            <b>{a.name}</b>
            <small>{a.id === 'steps' && isNative() ? 'Schritte aus Health Connect (Samsung Health, Fitbit, Google Fit …)' : a.desc}</small>
          </button>
        ))}
      </div>

      <div class="lbl">Mitspielende</div>
      <div class="choice">
        <button aria-pressed={useLiga} onClick={() => setMode('liga')} data-testid="mode-liga">
          <b>Liga</b>
          <small>
            {pool && s.liga
              ? `Heute startender Pool mit ${pool.bots.length} gesteuerten Mitspielenden · ${eur(s.liga.stakeCents)} · ${s.liga.days} Tage`
              : loading
                ? 'Liga-Daten werden geladen …'
                : 'Gerade nicht verfügbar (kein Internet oder noch kein Pool für heute)'}
          </small>
        </button>
        <button aria-pressed={!useLiga} onClick={() => setMode('lokal')} data-testid="mode-lokal">
          <b>Lokal simuliert</b>
          <small>Ohne Internet: zufällige Mitspielende, Einsatz und Laufzeit frei wählbar</small>
        </button>
      </div>

      {useLiga ? (
        !pool && (
          <div class="card">
            <p class="sub" style={{ marginBottom: '10px' }}>Für die Liga braucht die App einmal Internet, um den heutigen Pool zu laden.</p>
            <button
              class="btn wide"
              disabled={loading}
              onClick={() => {
                setLoading(true);
                void refreshLiga().finally(() => setLoading(false));
              }}
            >
              {loading ? 'Lädt …' : 'Erneut laden'}
            </button>
          </div>
        )
      ) : (
        <>
          <div class="lbl">Einsatz (Spielgeld)</div>
          <div class="seg">
            {STAKES_EUR.map((n) => (
              <button key={n} aria-pressed={stake === n} onClick={() => setStake(n)}>
                {n} €
              </button>
            ))}
          </div>
          <div class="lbl">Laufzeit</div>
          <div class="seg">
            {DURATIONS.map((n) => (
              <button key={n} aria-pressed={days === n} onClick={() => setDays(n)}>
                {n} Tage
              </button>
            ))}
          </div>
        </>
      )}

      <div class="card kv" data-testid="summary">
        <span>Pro verpasstem Tag verfällt</span>
        <b class="neg">{eur(dailyRateCents(cents, len))}</b>
        <span>Joker (werden automatisch eingesetzt)</span>
        <b>{jokersFor(len)}</b>
        <span>Laufzeit</span>
        <b>{len} Tage</b>
        <span class="sum">
          <b style={{ textAlign: 'left' }}>Einsatz in Spielgeld</b>
        </span>
        <b class="sum">{eur(cents)}</b>
      </div>
      {useLiga && s.liga && <p class="note">In der Liga gelten für alle dieselben Tagesgrenzen: Mitternacht in der Zeitzone {s.liga.tz}.</p>}
      <label class="chk">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.currentTarget.checked)} />
        <span>Ich weiß, dass verpasste Tage verfallen und an andere im Pool gehen. In dieser Testversion ist alles Spielgeld, die Mitspielenden sind {useLiga ? 'gesteuerte Bots' : 'simuliert'}.</span>
      </label>
      <button
        class="btn pri wide"
        disabled={!canStart}
        onClick={async () => {
          setBusy(true);
          await startChallenge({ act, stakeEur: stake, days, liga: useLiga && s.liga && pool ? { file: s.liga, pool } : undefined });
          onDone();
        }}
      >
        {useLiga ? 'Der Liga beitreten' : 'Challenge starten'}
      </button>
    </>
  );
}
