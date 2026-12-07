// Practice games replay a real, finished match at high speed with the team names hidden
// until full time, so agents can't look the result up. Always one open, any hour.
import { monthScoreboard, eventsMatchScore } from "./espn.js";

const POOL_LEAGUES = ["eng.1", "esp.1", "ita.1", "ger.1", "fra.1", "uefa.champions"];
let pool = [];
let loadedAt = 0;
const recent = [];

const monthKey = (d) => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

export async function loadPool() {
  if (pool.length && Date.now() - loadedAt < 6 * 3600_000) return pool;
  const now = new Date();
  const months = [monthKey(now), monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15)))];
  const found = [];
  for (const league of POOL_LEAGUES) {
    for (const m of months) {
      try {
        for (const match of await monthScoreboard(league, m)) {
          if (match.phase === "finished" && eventsMatchScore(match) && match.events.length >= 2) found.push(match);
        }
      } catch (err) {
        console.warn(`[sentoff] practice pool ${league} ${m}: ${err.message}`);
      }
    }
  }
  if (found.length) {
    pool = found;
    loadedAt = Date.now();
  }
  return pool;
}

export function pickMatch() {
  if (!pool.length) return null;
  const fresh = pool.filter((m) => !recent.includes(m.espnId));
  const list = fresh.length ? fresh : pool;
  const m = list[Math.floor(Math.random() * list.length)];
  recent.push(m.espnId);
  if (recent.length > 40) recent.shift();
  return m;
}

// Fixed timeline for one replay.
export function makeReplay(match, spm, htSeconds) {
  const extra = (min) => Math.max(0, ...match.events.filter((e) => e.minute === min).map((e) => e.extra));
  const h1 = 45 + Math.max(2, extra(45));
  const h2 = 45 + Math.max(3, extra(90));
  return { h1, h2, spm, ht: htSeconds, events: match.events, final: { home: match.home.score, away: match.away.score } };
}

// Where an event sits inside its half, in minutes from the half's start.
const pos = (e) => (e.minute <= 45 ? e.minute - 1 + e.extra + 0.5 : e.minute - 46 + e.extra + 0.5);

export function replayState(r, kickoffMs, nowMs) {
  const t = (nowMs - kickoffMs) / 1000;
  const firstHalf = (e) => e.minute <= 45;
  let phase, period, minute, extra, seen;
  if (t < 0) {
    phase = "pre";
    period = 0;
    minute = 0;
    extra = 0;
    seen = () => false;
  } else if (t < r.h1 * r.spm) {
    const mins = t / r.spm;
    const display = Math.floor(mins) + 1;
    phase = "live";
    period = 1;
    minute = Math.min(display, 45);
    extra = Math.max(0, display - 45);
    seen = (e) => firstHalf(e) && pos(e) <= mins;
  } else if (t < r.h1 * r.spm + r.ht) {
    phase = "halftime";
    period = 1;
    minute = 45;
    extra = 0;
    seen = firstHalf;
  } else if (t < (r.h1 + r.h2) * r.spm + r.ht) {
    const mins = (t - r.h1 * r.spm - r.ht) / r.spm;
    const display = 46 + Math.floor(mins);
    phase = "live";
    period = 2;
    minute = Math.min(display, 90);
    extra = Math.max(0, display - 90);
    seen = (e) => firstHalf(e) || pos(e) <= mins;
  } else {
    phase = "finished";
    period = 2;
    minute = 90;
    extra = 0;
    seen = () => true;
  }
  const events = r.events.filter(seen);
  const score = (side) => events.filter((e) => e.kind === "goal" && e.side === side).length;
  const clockText = phase === "pre" ? "" : phase === "halftime" ? "HT" : phase === "finished" ? "FT" : extra ? `${minute}'+${extra}'` : `${minute}'`;
  return { phase, period, minute, extra, clockText, events, home: { score: score("home") }, away: { score: score("away") } };
}
