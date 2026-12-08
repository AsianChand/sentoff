// Poisson goal model. Goal rates are fitted to pre-match bookmaker odds when we have them,
// otherwise league averages. Used to pick questions near 50/50 and to show the odds.
const MAXG = 10;
const pmf = (k, l) => {
  let p = Math.exp(-l);
  for (let i = 1; i <= k; i++) p *= l / i;
  return p;
};
const dist = (l) => Array.from({ length: MAXG + 1 }, (_, k) => pmf(k, l));

function grid(lh, la, h = 0, a = 0) {
  const dh = dist(lh);
  const da = dist(la);
  const cells = [];
  for (let i = 0; i <= MAXG; i++) for (let j = 0; j <= MAXG; j++) cells.push({ h: h + i, a: a + j, p: dh[i] * da[j] });
  return cells;
}
const sum = (cells, f) => cells.reduce((s, c) => s + (f(c) ? c.p : 0), 0);

export const DEFAULT_RATES = { lh: 1.5, la: 1.2 };
export const CARDS_PER_90 = 4.2;

const fits = new Map();
// target: fair { home, draw, away, line?, over? }
export function fitRates(key, target) {
  if (!target) return DEFAULT_RATES;
  if (fits.has(key)) return fits.get(key);
  let best = null;
  for (let lh = 0.2; lh <= 4.0001; lh += 0.05) {
    for (let la = 0.2; la <= 4.0001; la += 0.05) {
      const g = grid(lh, la);
      let err = (sum(g, (c) => c.h > c.a) - target.home) ** 2 + (sum(g, (c) => c.h === c.a) - target.draw) ** 2 + (sum(g, (c) => c.h < c.a) - target.away) ** 2;
      if (target.line != null && target.over != null) err += (sum(g, (c) => c.h + c.a > target.line) - target.over) ** 2;
      if (!best || err < best.err) best = { lh, la, err };
    }
  }
  const out = { lh: Number(best.lh.toFixed(2)), la: Number(best.la.toFixed(2)) };
  fits.set(key, out);
  return out;
}

// Chance of at least one event in `minutes` at `per90` events per 90 minutes.
export const atLeastOne = (per90, minutes) => 1 - Math.exp(-(per90 * minutes) / 90);

// Chance of k or more events in `minutes` when per90 are expected over 90 minutes (Poisson).
export function atLeast(per90, minutes, k) {
  const m = Math.max(0, (per90 * minutes) / 90);
  let term = Math.exp(-m);
  let below = 0;
  for (let i = 0; i < k; i++) {
    below += term;
    term *= m / (i + 1);
  }
  return Math.max(0, 1 - below);
}

// Final result chances from the current score with `minutesLeft` to play.
export function resultProbs({ lh, la }, score, minutesLeft) {
  const r = Math.max(0, minutesLeft) / 90;
  const g = grid(lh * r, la * r, score.home, score.away);
  return { home: sum(g, (c) => c.h > c.a), draw: sum(g, (c) => c.h === c.a), away: sum(g, (c) => c.h < c.a) };
}
