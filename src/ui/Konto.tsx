import { forfeitCents, misses } from '../domain/rules';
import { useStore } from '../data/store';
import { eur } from './common';

export function Konto() {
  const s = useStore();
  const c = s.challenge!;
  const bal = s.journal.reduce((a, l) => a + l.cents, 0);
  const locked = c.settledAt ? 0 : c.stakeCents - forfeitCents(c.stakeCents, c.days, misses(c.results));
  return (
    <>
      <h2>Konto</h2>
      <p class="sub">Spielgeld. Jede Buchung wird angehängt, nie geändert.</p>
      <div class="card">
        <small class="sub">Saldo dieser Challenge</small>
        <div class={`big ${bal < 0 ? 'neg' : 'pos'}`} data-testid="balance">{eur(bal)}</div>
        {!c.settledAt && <p class="sub" style={{ margin: '8px 0 0' }}>Davon noch im Einsatz gebunden: {eur(locked)}</p>}
      </div>
      <ul class="led" data-testid="journal">
        {[...s.journal].reverse().map((l) => (
          <li key={l.seq}>
            <span>
              {l.title}
              <small>
                Nr. {l.seq} · Tag {l.day} · {l.sub}
              </small>
            </span>
            {l.lockedCents ? (
              <b class="neg">
                {eur(l.lockedCents)}
                <small>vom Einsatz</small>
              </b>
            ) : (
              <b class={l.cents < 0 ? 'neg' : l.cents > 0 ? 'pos' : ''}>
                {l.cents > 0 ? '+' : ''}
                {eur(l.cents)}
              </b>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
