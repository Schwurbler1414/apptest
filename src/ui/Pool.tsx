import { ACTIVITIES } from '../domain/proof';
import { poolPeople, settleChallenge } from '../domain/engine';
import { misses } from '../domain/rules';
import { updateSettings, useStore } from '../data/store';
import { eur } from './common';

export function Pool() {
  const s = useStore();
  const c = s.challenge!;
  const done = !!c.settledAt;
  const pool = c.settledPool ?? s.settings.pool;
  const people = poolPeople(c, pool);
  const st = settleChallenge(c, pool);
  const sorted = [people[0], ...people.slice(1).sort((a, b) => misses(a.results) - misses(b.results))];
  const back = st.totalCents - st.lostCents;
  const bonus = st.shareCents * st.finishers;
  const pc = (x: number) => `${((100 * x) / st.totalCents).toFixed(2)}%`;

  return (
    <>
      <h2>Pool</h2>
      <p class="sub">
        {ACTIVITIES[c.act].name} · {eur(c.stakeCents)} · {people.length} Personen · {done ? 'abgerechnet' : `Stand nach ${c.results.length} von ${c.days} Tagen`}
      </p>
      <div class="stats">
        <div>
          <small>Im Pool</small>
          <b data-testid="pool-lost">{eur(st.lostCents)}</b>
        </div>
        <div>
          <small>Ohne Fehltag</small>
          <b>{st.finishers}</b>
        </div>
        <div>
          <small>Bonus je Person{done ? '' : ', Stand jetzt'}</small>
          <b class="pos">{eur(st.shareCents)}</b>
        </div>
        <div>
          <small>Einsätze gesamt</small>
          <b>{eur(st.totalCents)}</b>
        </div>
      </div>

      <div class="card">
        <b>{done ? 'So wurde abgerechnet' : 'So würde heute abgerechnet'}</b>
        <div class="bar" role="img" aria-label="Aufteilung aller Einsätze">
          <span style={{ width: pc(back), background: 'var(--blue)' }} />
          <span style={{ width: pc(bonus), background: 'var(--ok)' }} />
          <span style={{ width: pc(st.charityCents), background: 'var(--warn)' }} />
        </div>
        <div class="legend">
          <span><i style={{ background: 'var(--blue)' }} />Zurück an alle: {eur(back)}</span>
          <span><i style={{ background: 'var(--ok)' }} />Bonus an Durchzieher: {eur(bonus)}</span>
          <span><i style={{ background: 'var(--warn)' }} />Spende (Rundungsrest): {eur(st.charityCents)}</span>
        </div>
        <p class="sub" style={{ margin: '10px 0 0' }} data-testid="pool-checksum">
          Kontrollsumme: Einsätze − Auszahlungen − Spende = {eur(st.checksum)}
        </p>
      </div>

      <div class="card">
        <b>Simulation der Mitspielenden</b>
        <p class="sub" style={{ margin: '4px 0 0' }}>Ohne Server gibt es keine echten Mitspielenden. Deine Tage stammen aus deinen Nachweisen, alle anderen sind simuliert.</p>
        <label class="f" for="nBots">Weitere Personen im Pool: {pool.count}</label>
        <input id="nBots" type="range" min="1" max="200" step="1" value={pool.count} disabled={done} onInput={(e) => updateSettings({ pool: { ...pool, count: +e.currentTarget.value } })} />
        <label class="f" for="rate">Zuverlässigkeit der anderen: {pool.reliability} % der Tage erfüllt</label>
        <input id="rate" type="range" min="60" max="99" step="1" value={pool.reliability} disabled={done} onInput={(e) => updateSettings({ pool: { ...pool, reliability: +e.currentTarget.value } })} />
      </div>

      <ul class="plist">
        {sorted.map((p) => {
          const m = misses(p.results);
          return (
            <li key={p.id} class={p.id === 'me' ? 'me' : ''}>
              <span>{p.name}</span>
              <span>{m ? <span class="pill bad">{m} verpasst</span> : <span class="pill ok">{done ? 'durchgezogen' : 'im Rennen'}</span>}</span>
              <div class="dots">
                {p.results.slice(-14).map((x, i) => (
                  <span key={i} class={x} />
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
