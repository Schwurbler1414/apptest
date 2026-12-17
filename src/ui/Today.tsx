import { ACTIVITIES } from '../domain/proof';
import { comparableDays, settleChallenge, sourceComplete } from '../domain/engine';
import { dailyRateCents, forfeitCents, jokersFor, jokersUsed, misses, type DayStatus } from '../domain/rules';
import { dayNumber, dayStart, graceEnd } from '../domain/time';
import { bestProof, devResolveReview, leaveChallenge, now, poolSource, refreshLiga, useStore } from '../data/store';
import { Calendar, eur, Legend } from './common';
import { poolPeople } from '../domain/engine';

function left(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000));
  return `${Math.floor(m / 60)} Std. ${m % 60} Min.`;
}

export function Today({ onProof }: { onProof: () => void }) {
  const s = useStore();
  const c = s.challenge!;
  if (c.settledAt) return <End />;
  const a = ACTIVITIES[c.act];
  const t = now();
  const day = dayNumber(t, c);
  const over = day > c.days;
  if (day < 1) return <NotStarted />;
  const lost = forfeitCents(c.stakeCents, c.days, misses(c.results));
  const src = poolSource(s);
  const people = poolPeople(c, src);
  const st = settleChallenge(c, src);
  const waiting = c.results.length >= c.days && !sourceComplete(c, src);
  const still = people.filter((p) => misses(p.results) === 0).length;
  const best = over ? null : bestProof(s.proofs, day);
  const todayStatus: DayStatus | null = best?.verdict === 'ok' ? 'done' : best?.verdict === 'review' ? 'review' : null;
  // Gestern ist bis 02:00 noch offen (Nachreichen)
  const openYesterday = !over && day > 1 && c.results.length < day - 1 && bestProof(s.proofs, day - 1)?.verdict !== 'ok';

  let status = <span class="pill">offen</span>;
  let cta = (
    <button class="btn pri wide" onClick={onProof}>
      {a.verb}
    </button>
  );
  if (best?.verdict === 'ok') {
    status = <span class="pill ok">erfüllt</span>;
    cta = <p class="sub">Heute erledigt (Vertrauenswert {best.score}). Bis morgen!</p>;
  } else if (best?.verdict === 'review') {
    status = <span class="pill warn">wird geprüft</span>;
    cta = (
      <>
        <p class="sub" style={{ marginBottom: '8px' }}>Vertrauenswert {best.score}: Der Tag zählt vorläufig. Du kannst einen besseren Nachweis nachlegen.</p>
        <button class="btn wide" onClick={onProof}>
          Neuen Nachweis erbringen
        </button>
      </>
    );
  } else if (best) {
    status = <span class="pill bad">abgelehnt</span>;
    cta = (
      <>
        <p class="sub" style={{ marginBottom: '8px' }}>Nachweis nicht anerkannt (Vertrauenswert {best.score}). Du hast bis 23:59 Uhr Zeit für einen neuen.</p>
        <button class="btn pri wide" onClick={onProof}>
          Erneut versuchen
        </button>
      </>
    );
  }

  return (
    <>
      <p class="sub" style={{ margin: '4px 0 0' }} data-testid="daylabel">
        {over ? `Alle ${c.days} Tage vorbei` : `Tag ${day} von ${c.days}`} · {a.name}
      </p>
      <h2>Heute</h2>
      {over ? (
        waiting ? (
          <div class="card" data-testid="waiting">
            <b>Warten auf die Liga</b>
            <p class="sub" style={{ marginBottom: '10px' }}>
              Deine {c.days} Tage sind abgeschlossen. Die Ergebnisse der Mitspielenden für den letzten Tag werden kurz nach Mitternacht veröffentlicht; danach wird automatisch abgerechnet. Dafür braucht die App einmal Internet.
            </p>
            <button class="btn wide" onClick={() => refreshLiga()}>
              Jetzt nachsehen
            </button>
          </div>
        ) : (
          <div class="card">
            <b>Abrechnung läuft</b>
            <p class="sub">Bis 02:00 Uhr können noch Daten nachgereicht werden, danach wird der Pool abgerechnet (in {left(graceEnd(c.days, c) - t)}).</p>
          </div>
        )
      ) : (
        <div class="card" data-testid="today">
          <div class="row between">
            <b>{a.name}</b>
            {status}
          </div>
          <p class="sub" style={{ margin: '6px 0 10px' }}>
            Noch {left(dayStart(day + 1, c) - t)} bis Mitternacht · es stehen <b class="neg">{eur(dailyRateCents(c.stakeCents, c.days))}</b> auf dem Spiel
          </p>
          {cta}
          {s.settings.devMode && best?.verdict === 'review' && (
            <div class="row" style={{ marginTop: '10px' }}>
              <button class="btn" onClick={() => devResolveReview(day, true)}>Prüfung: freigeben</button>
              <button class="btn" onClick={() => devResolveReview(day, false)}>Prüfung: ablehnen</button>
            </div>
          )}
        </div>
      )}
      {openYesterday && <p class="note">Tag {day - 1} ist noch offen: Eine vor Mitternacht begonnene Aufzeichnung kann bis 02:00 Uhr eingereicht werden.</p>}
      <div class="stats">
        <div>
          <small>Gesichert</small>
          <b>{eur(c.stakeCents - lost)}</b>
        </div>
        <div>
          <small>Verfallen</small>
          <b class={lost ? 'neg' : ''} data-testid="lost">{eur(lost)}</b>
        </div>
        <div>
          <small>Joker übrig</small>
          <b data-testid="jokers">{jokersFor(c.days) - jokersUsed(c.results)}</b>
        </div>
        <div>
          <small>Pool bisher{src.kind === 'liga' && comparableDays(c, src) < c.results.length ? ` (bis Tag ${comparableDays(c, src)})` : ''}</small>
          <b>{eur(st.lostCents)}</b>
        </div>
      </div>
      <div class="card">
        <div class="lbl" style={{ marginTop: 0 }}>Dein Verlauf</div>
        <Calendar days={c.days} results={c.results} today={day} todayStatus={todayStatus} />
        <Legend />
        <p class="sub" style={{ margin: '10px 0 0' }}>
          {still} von {people.length} Personen sind noch ohne verpassten Tag.
        </p>
      </div>
    </>
  );
}

function NotStarted() {
  return (
    <>
      <h2>Heute</h2>
      <div class="card">
        <b>Challenge hat noch nicht begonnen</b>
        <p class="sub">Die (simulierte) Uhr steht vor dem Starttag. Stell sie im Entwicklermodus unter „Mehr“ wieder vor.</p>
      </div>
    </>
  );
}

function End() {
  const s = useStore();
  const c = s.challenge!;
  const st = settleChallenge(c, poolSource(s));
  const m = misses(c.results);
  const pay = st.payouts[0];
  return (
    <div data-testid="end">
      <p class="sub" style={{ margin: '4px 0 0' }}>Challenge abgeschlossen · {ACTIVITIES[c.act].name}</p>
      <h2>{m ? 'Nicht ganz durchgezogen' : 'Durchgezogen!'}</h2>
      <div class="card center">
        <div class="sub" style={{ margin: 0 }}>Auszahlung (Spielgeld)</div>
        <div class={`big ${m ? '' : 'pos'}`} data-testid="payout">{eur(pay)}</div>
      </div>
      <div class="card kv">
        <span>Einsatz</span>
        <b>{eur(c.stakeCents)}</b>
        <span>Verfallen ({m} {m === 1 ? 'Tag' : 'Tage'})</span>
        <b class={m ? 'neg' : ''}>−{eur(st.forfeits[0])}</b>
        <span>Bonus aus dem Pool</span>
        <b class="pos">+{eur(m ? 0 : st.shareCents)}</b>
        <span class="sum">
          <b style={{ textAlign: 'left' }}>Auszahlung</b>
        </span>
        <b class="sum">{eur(pay)}</b>
      </div>
      <div class="card">
        <div class="lbl" style={{ marginTop: 0 }}>Dein Verlauf</div>
        <Calendar days={c.days} results={c.results} today={0} todayStatus={null} />
        <Legend />
      </div>
      <p class="sub">
        {st.finishers} von {st.payouts.length} Personen haben durchgezogen und teilen sich {eur(st.lostCents)}.
        {st.charityCents > 0 && ` ${eur(st.charityCents)} ${st.finishers ? 'Rundungsrest gehen' : 'gehen komplett'} an die Spende.`}
        {c.results.includes('review') && ' Tage mit „wird geprüft“ wurden in dieser Testversion als erfüllt gewertet.'}
      </p>
      <p class="sub" data-testid="checksum">
        Kontrollsumme: Einsätze − Auszahlungen − Spende = {eur(st.checksum)}
      </p>
      <button class="btn pri wide" onClick={() => leaveChallenge()}>
        Nächste Challenge
      </button>
    </div>
  );
}
