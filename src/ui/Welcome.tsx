export function Welcome({ onStart, onInfo }: { onStart: () => void; onInfo: () => void }) {
  return (
    <>
      <h2>Zieh es durch. Mit Einsatz.</h2>
      <p class="sub">So funktioniert ein Pool</p>
      <div class="card">
        <b>1 · Ziel und Einsatz wählen</b>
        <p class="sub" style={{ margin: '4px 0 0' }}>Zum Beispiel 30 Minuten Spaziergang am Tag, 7 Tage lang, 25 € Einsatz.</p>
      </div>
      <div class="card">
        <b>2 · Jeden Tag nachweisen</b>
        <p class="sub" style={{ margin: '4px 0 0' }}>Die App prüft GPS, Bewegungssensor und Kamera deines Handys. Joker decken Krankheit oder Reisen ab.</p>
      </div>
      <div class="card">
        <b>3 · Einsatz zurück plus Bonus</b>
        <p class="sub" style={{ margin: '4px 0 0' }}>Ein verpasster Tag kostet den Tagessatz. Der landet im Pool und wird am Ende an alle verteilt, die durchgezogen haben.</p>
      </div>
      <button class="btn pri wide" onClick={onStart}>
        Challenge wählen
      </button>
      <button class="btn link wide" onClick={onInfo}>
        Was diese Testversion kann – und was nicht
      </button>
      <p class="demo">Testversion · nur Spielgeld, es wird kein echtes Geld bewegt</p>
    </>
  );
}
