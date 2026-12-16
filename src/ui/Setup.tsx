import { useState } from 'preact/hooks';
import { ACTIVITIES, type ActivityId } from '../domain/proof';
import { dailyRateCents, DURATIONS, jokersFor, STAKES_EUR } from '../domain/rules';
import { startChallenge } from '../data/store';
import { Back, eur } from './common';

export function Setup({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const [act, setAct] = useState<ActivityId>('walk');
  const [stake, setStake] = useState<number>(25);
  const [days, setDays] = useState<number>(7);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const cents = stake * 100;

  return (
    <>
      <Back onClick={onBack} />
      <h2>Deine Challenge</h2>
      <p class="sub">Startet sofort. Heute ist Tag 1, ein Tag läuft von 00:00 bis 23:59 Uhr in deiner jetzigen Zeitzone.</p>
      <div class="lbl">Tagesziel</div>
      <div class="choice">
        {Object.values(ACTIVITIES).map((a) => (
          <button key={a.id} aria-pressed={act === a.id} onClick={() => setAct(a.id)}>
            <b>{a.name}</b>
            <small>{a.desc}</small>
          </button>
        ))}
      </div>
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
      <div class="card kv" data-testid="summary">
        <span>Pro verpasstem Tag verfällt</span>
        <b class="neg">{eur(dailyRateCents(cents, days))}</b>
        <span>Joker (werden automatisch eingesetzt)</span>
        <b>{jokersFor(days)}</b>
        <span class="sum">
          <b style={{ textAlign: 'left' }}>Einsatz in Spielgeld</b>
        </span>
        <b class="sum">{eur(cents)}</b>
      </div>
      <label class="chk">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.currentTarget.checked)} />
        <span>Ich weiß, dass verpasste Tage verfallen und an andere im Pool gehen. In dieser Testversion ist alles Spielgeld, die Mitspielenden sind simuliert.</span>
      </label>
      <button
        class="btn pri wide"
        disabled={!agree || busy}
        onClick={async () => {
          setBusy(true);
          await startChallenge({ act, stakeEur: stake, days });
          onDone();
        }}
      >
        Challenge starten
      </button>
    </>
  );
}
