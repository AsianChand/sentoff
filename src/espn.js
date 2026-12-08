// Match data from ESPN's public soccer scoreboard (no key, ~15-30 s behind live).
// Unofficial: swap for API-Football or Sportmonks before real money.
const BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer";

export const LEAGUE_NAMES = {
  "eng.1": "Premier League",
  "uefa.champions": "Champions League",
  "esp.1": "La Liga",
  "ita.1": "Serie A",
  "ger.1": "Bundesliga",
  "fra.1": "Ligue 1",
  "usa.1": "MLS",
};

const cache = new Map();
async function cachedJson(url, ttlMs) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  let lastErr;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`ESPN ${res.status}`);
      const value = await res.json();
      cache.set(url, { at: Date.now(), value });
      return value;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    }
  }
  if (hit) return hit.value; // stale beats nothing
  throw lastErr;
}

const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, "");
// When a league's scoreboard for that day last came back fresh from ESPN (0 if never).
export const scoreboardFreshAt = (league, date) => cache.get(`${BASE}/${league}/scoreboard?dates=${ymd(date)}`)?.at || 0;

export async function scoreboard(league, date, ttlMs = 12_000) {
  const d = await cachedJson(`${BASE}/${league}/scoreboard?dates=${ymd(date)}`, ttlMs);
  return (d.events || []).map((e) => normalize(e, league));
}

export async function monthScoreboard(league, yyyymm, ttlMs = 6 * 3600_000) {
  const d = await cachedJson(`${BASE}/${league}/scoreboard?dates=${yyyymm}&limit=500`, ttlMs);
  return (d.events || []).map((e) => normalize(e, league));
}

// "45'+2'" -> { minute: 45, extra: 2 }
export function parseMinute(text, seconds) {
  const m = String(text || "").match(/(\d+)'?\s*(?:\+\s*(\d+))?/);
  if (m) return { minute: Number(m[1]), extra: Number(m[2] || 0) };
  if (seconds != null) return { minute: Math.floor(Number(seconds) / 60) + 1, extra: 0 };
  return { minute: 0, extra: 0 };
}

export function normalize(e, league) {
  const c = e.competitions?.[0] || {};
  const comp = (ha) => (c.competitors || []).find((t) => t.homeAway === ha) || {};
  const team = (ha) => {
    const x = comp(ha);
    const t = x.team || {};
    return {
      id: String(t.id || ""),
      name: t.displayName || t.name || (ha === "home" ? "Home" : "Away"),
      short: t.shortDisplayName || t.abbreviation || t.name || "",
      abbr: t.abbreviation || "",
      color: t.color ? `#${t.color}` : null,
      alt: t.alternateColor ? `#${t.alternateColor}` : null,
      logo: t.logo || null,
      score: Number(x.score ?? 0),
    };
  };
  const home = team("home");
  const away = team("away");
  const sideOf = (teamId) => (String(teamId) === home.id ? "home" : String(teamId) === away.id ? "away" : null);

  const events = [];
  for (const d of c.details || []) {
    const { minute, extra } = parseMinute(d.clock?.displayValue, d.clock?.value);
    const side = sideOf(d.team?.id);
    const text = d.type?.text || "";
    let kind = null;
    if (d.scoringPlay) kind = "goal";
    else if (d.redCard || /red card/i.test(text)) kind = "red";
    else if (d.yellowCard || /yellow card/i.test(text)) kind = "yellow";
    if (!kind || !side) continue;
    events.push({ kind, side, minute, extra, display: d.clock?.displayValue || `${minute}'`, text, ownGoal: Boolean(d.ownGoal), penalty: Boolean(d.penaltyKick) });
  }
  events.sort((a, b) => a.minute - b.minute || a.extra - b.extra);

  const st = c.status || e.status || {};
  const type = st.type || {};
  const name = type.name || "";
  let phase = "pre";
  if (type.state === "in") phase = /HALFTIME/.test(name) ? "halftime" : "live";
  if (type.state === "post") phase = /POSTPONED|CANCELED|CANCELLED|ABANDONED|SUSPENDED/.test(name) ? "off" : "finished";
  if (type.state === "pre" && /POSTPONED|CANCELED|CANCELLED/.test(name)) phase = "off";
  const clock = parseMinute(st.displayClock, st.clock);
  const period = Number(st.period || 0);

  const odds = (c.odds || [])[0];
  const ml = (v) => (v == null || v === "" || Number.isNaN(Number(String(v).replace("+", ""))) ? null : Number(String(v).replace("+", "")));
  const pick = (x) => (x?.close || x?.open)?.odds;
  return {
    espnId: String(e.id),
    league,
    leagueName: LEAGUE_NAMES[league] || league,
    kickoff: e.date,
    venue: c.venue?.fullName || null,
    phase,
    period,
    minute: phase === "pre" ? 0 : phase === "halftime" ? 45 : clock.minute,
    extra: phase === "live" ? clock.extra : 0,
    clockText: phase === "halftime" ? "HT" : phase === "finished" ? "FT" : phase === "pre" ? "" : st.displayClock || "",
    home,
    away,
    events,
    odds: odds
      ? {
          provider: odds.provider?.displayName || odds.provider?.name || "bookmaker",
          home: odds.homeTeamOdds?.moneyLine ?? ml(pick(odds.moneyline?.home)),
          away: odds.awayTeamOdds?.moneyLine ?? ml(pick(odds.moneyline?.away)),
          draw: odds.drawOdds?.moneyLine ?? ml(pick(odds.moneyline?.draw)),
          line: odds.overUnder ?? null,
          over: ml(pick(odds.total?.over)),
          under: ml(pick(odds.total?.under)),
        }
      : null,
  };
}

// American moneyline -> implied probability; then remove the bookmaker margin.
const implied = (ml) => (ml == null ? null : ml > 0 ? 100 / (ml + 100) : -ml / (-ml + 100));
export function fairOdds(odds) {
  if (!odds) return null;
  const p = { home: implied(odds.home), draw: implied(odds.draw), away: implied(odds.away) };
  if (Object.values(p).some((v) => v == null)) return null;
  const s = p.home + p.draw + p.away;
  const out = { home: p.home / s, draw: p.draw / s, away: p.away / s };
  const o = implied(odds.over);
  const u = implied(odds.under);
  if (odds.line != null && o != null && u != null) Object.assign(out, { line: Number(odds.line), over: o / (o + u) });
  return out;
}

// Goals in the event list must add up to the final score, or we don't trust it for replays.
export function eventsMatchScore(m) {
  const h = m.events.filter((e) => e.kind === "goal" && e.side === "home").length;
  const a = m.events.filter((e) => e.kind === "goal" && e.side === "away").length;
  return h === m.home.score && a === m.away.score;
}
