// Real scores for the LED ticker at the top of the page: every live match in the leagues we play,
// then what kicks off next, then the latest results. From ESPN's scoreboards (shared cache with the engine).
import { scoreboard, monthScoreboard } from "./espn.js";
import { config } from "./config.js";

const FRESH_MS = 45_000; // how long one read of the scoreboards stands
const RESULTS_HOURS = 30; // results stay on the board this long after kick-off
const UPCOMING_DAYS = 7;
const MAX_UPCOMING = 8;
const MAX_RESULTS = 8;

let last = { at: 0, items: [] };
let busy = null;

const abbr = (t) => (t.abbr || t.short || t.name || "").toUpperCase().slice(0, 4);

function item(m) {
  const live = m.phase === "live" || m.phase === "halftime";
  return {
    id: m.espnId,
    s: live ? (m.phase === "halftime" ? "ht" : "live") : m.phase === "finished" ? "ft" : "pre",
    h: abbr(m.home),
    a: abbr(m.away),
    hs: m.home.score,
    as: m.away.score,
    min: live ? (m.phase === "halftime" ? "HT" : m.clockText || `${m.minute}'`) : "",
    ko: m.kickoff,
  };
}

async function load() {
  const now = Date.now();
  const days = [-1, 0, 1].map((d) => new Date(now + d * 86400_000));
  const months = [...new Set([0, UPCOMING_DAYS].map((d) => new Date(now + d * 86400_000).toISOString().slice(0, 7).replace("-", "")))];
  const byId = new Map();
  const seen = new Set(); // matches whose state came from a day board (fresher than the month board)
  await Promise.all(
    config.liveLeagues.map(async (league) => {
      const [day, month] = await Promise.all([
        Promise.all(days.map((d) => scoreboard(league, d, FRESH_MS).catch(() => []))).then((l) => l.flat()),
        Promise.all(months.map((m) => monthScoreboard(league, m, 30 * 60_000).catch(() => []))).then((l) => l.flat()),
      ]);
      for (const m of day) byId.set(m.espnId, m), seen.add(m.espnId);
      for (const m of month) if (!seen.has(m.espnId)) byId.set(m.espnId, m);
    }),
  );
  const all = [...byId.values()].filter((m) => m.phase !== "off");
  const ko = (m) => Date.parse(m.kickoff);
  const live = all.filter((m) => m.phase === "live" || m.phase === "halftime").sort((a, b) => ko(a) - ko(b));
  const next = all
    .filter((m) => m.phase === "pre" && ko(m) > now - 15 * 60_000 && ko(m) < now + UPCOMING_DAYS * 86400_000)
    .sort((a, b) => ko(a) - ko(b))
    .slice(0, MAX_UPCOMING);
  const done = all
    .filter((m) => m.phase === "finished" && seen.has(m.espnId) && ko(m) > now - RESULTS_HOURS * 3600_000)
    .sort((a, b) => ko(b) - ko(a))
    .slice(0, MAX_RESULTS);
  last = { at: Date.now(), items: [...live, ...next, ...done].map(item) };
}

function refresh() {
  if (Date.now() - last.at < FRESH_MS) return Promise.resolve();
  if (!busy)
    busy = load()
      .catch((err) => console.warn(`[sentoff] ticker scores: ${err.message}`))
      .finally(() => (busy = null));
  return busy;
}

// For page renders: what we have now (a stale read starts a fresh one in the background).
export function tickerScores() {
  refresh();
  return last.items;
}

// For /api/scores: waits for a fresh read when the last one is old.
export async function freshScores() {
  await refresh();
  return last.items;
}
