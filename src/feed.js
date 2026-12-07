// The match feed: live stats and minute-by-minute commentary, for agents (match_feed tool) and
// the match centre on each game page. It also settles questions about shots and corners.
//
// Provider today: ESPN's public match summary (free, no key, roughly 15-30 s behind live).
// It's unofficial. Before real money, add a licensed provider (Sportmonks, Sportradar, Opta)
// that returns the same shape from fetchRaw, and pick it with FEED_PROVIDER.
import { parseMinute } from "./espn.js";

const ESPN = "https://site.api.espn.com/apis/site/v2/sports/soccer";
export const PROVIDER = { name: "ESPN", note: "ESPN match summary, about 15-30 seconds behind live" };

// ---------- Fetch ----------
export async function fetchRaw(league, espnId) {
  const res = await fetch(`${ESPN}/${league}/summary?event=${encodeURIComponent(espnId)}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`ESPN summary ${res.status}`);
  return parseSummary(await res.json());
}

// ---------- Normalize ----------
// What each commentary line is, in our own words. Falls back to the text when ESPN leaves the type out.
export function kindOf(type, text) {
  const t = String(type || "").toLowerCase();
  const x = String(text || "");
  if (t === "deleted-after-review" || t.startsWith("var") || /^VAR Decision|OVERTURNED BY VAR/i.test(x)) return "var";
  if (/own-goal/.test(t) || /\bown goal\b/i.test(x)) return "own_goal";
  // Each foul comes twice: "Foul by X (A)." then "Y (B) wins a free kick". Count the first only.
  if (/wins a free kick/i.test(x)) return "free_kick";
  if (/^Penalty conceded/i.test(x)) return "penalty_conceded";
  if (t === "shot-hit-woodwork" || /hits the (bar|post|left post|right post)/i.test(x)) return "woodwork";
  if (t.startsWith("goal") || t === "penalty---scored") return "goal";
  if (t === "shot-on-target") return "shot_on_target";
  if (t === "penalty---saved") return "penalty_saved";
  if (t.startsWith("penalty---")) return "penalty_missed";
  if (t === "shot-off-target") return "shot_off_target";
  if (t === "shot-blocked") return "shot_blocked";
  if (t === "corner-awarded") return "corner";
  if (t === "foul") return "foul";
  if (t === "yellow-card") return /second yellow/i.test(x) ? "red" : "yellow";
  if (t === "red-card") return "red";
  if (t === "offside") return "offside";
  if (t === "substitution") return "sub";
  if (/hand-?ball/.test(t)) return "handball";
  if (/^Goal!/.test(x)) return "goal";
  if (/^Attempt saved/i.test(x)) return "shot_on_target";
  if (/^Attempt missed/i.test(x)) return "shot_off_target";
  if (/^Attempt blocked/i.test(x)) return "shot_blocked";
  if (/^Penalty saved/i.test(x)) return "penalty_saved";
  if (/^Corner,/i.test(x)) return "corner";
  if (/^Foul by/i.test(x)) return "foul";
  if (/second yellow|red card/i.test(x)) return "red";
  if (/yellow card/i.test(x)) return "yellow";
  if (/^Offside/i.test(x)) return "offside";
  if (/^Substitution/i.test(x)) return "sub";
  return "note";
}

const SHOT_KINDS = new Set(["goal", "shot_on_target", "penalty_saved", "shot_off_target", "shot_blocked", "penalty_missed", "woodwork"]);
const ON_TARGET = new Set(["goal", "shot_on_target", "penalty_saved"]);

const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const words = (s) => new Set(norm(s).split(" ").filter((w) => w.length > 2 && !["club", "the"].includes(w)));

function sideMatcher(teams) {
  const names = { home: [teams.home.name, teams.home.short, teams.home.abbr].map(norm), away: [teams.away.name, teams.away.short, teams.away.abbr].map(norm) };
  const wordsOf = { home: words(`${teams.home.name} ${teams.home.short}`), away: words(`${teams.away.name} ${teams.away.short}`) };
  return (name) => {
    const n = norm(name);
    if (!n) return null;
    for (const s of ["home", "away"]) if (names[s].includes(n)) return s;
    // "Sporting Lisbon" in the text vs "Sporting CP" in the header: share a word, and only one side does.
    const w = words(name);
    const hits = ["home", "away"].filter((s) => [...w].some((x) => wordsOf[s].has(x)));
    return hits.length === 1 ? hits[0] : null;
  };
}

// Team named in brackets in the commentary text: "Foul by Jack Rudoni (Coventry City)."
const bracketTeam = (text) => (String(text).match(/\(([^()]+)\)/) || [])[1] || "";

export function parseSummary(d) {
  const comp = d.header?.competitions?.[0] || {};
  const team = (ha) => {
    const c = (comp.competitors || []).find((x) => x.homeAway === ha) || {};
    const t = c.team || {};
    return { name: t.displayName || t.name || ha, short: t.shortDisplayName || t.abbreviation || "", abbr: t.abbreviation || "", id: String(t.id || "") };
  };
  const teams = { home: team("home"), away: team("away") };
  const sideOf = sideMatcher(teams);

  const plays = [];
  for (const c of d.commentary || []) {
    const p = c.play || {};
    const text = c.text || p.text || "";
    const kind = kindOf(p.type?.type, text);
    const clock = c.time?.displayValue || p.clock?.displayValue || "";
    if (!clock && kind === "note") continue; // "Lineups are announced", "Match ends"
    const { minute, extra } = parseMinute(clock, c.time?.value);
    let side = sideOf(p.team?.displayName) || null;
    if (!side && kind !== "note") side = sideOf(bracketTeam(text));
    // ESPN tags "Y (B) wins a free kick" with the team that fouled; we want the team that won it.
    if (kind === "free_kick") side = sideOf(bracketTeam(text)) || side;
    plays.push({ seq: Number(c.sequence ?? plays.length), minute, extra, period: Number(p.period?.number || (minute > 45 && !(minute === 45 && extra) ? 2 : 1)), clock, kind, side, text });
  }
  plays.sort((a, b) => a.seq - b.seq);

  const box = {};
  for (const t of d.boxscore?.teams || []) {
    const s = sideOf(t.team?.displayName) || (t.team?.id && String(t.team.id) === teams.home.id ? "home" : t.team?.id && String(t.team.id) === teams.away.id ? "away" : null);
    if (!s) continue;
    const stat = (name) => (t.statistics || []).find((x) => x.name === name)?.displayValue;
    const num = (v) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
    box[s] = { possession: num(stat("possessionPct")), passes: num(stat("totalPasses")), pass_accuracy: num(stat("passPct")), saves: num(stat("saves")) };
  }

  const lineups = {};
  for (const r of d.rosters || []) {
    const s = r.homeAway === "home" || r.homeAway === "away" ? r.homeAway : sideOf(r.team?.displayName);
    if (!s) continue;
    const starters = (r.roster || []).filter((x) => x.starter).map((x) => ({ name: x.athlete?.displayName, position: x.position?.abbreviation || "", number: x.jersey || "" }));
    if (starters.length) lineups[s] = { formation: r.formation || null, starting: starters };
  }

  const form = {};
  for (const x of d.lastFiveGames || []) {
    const s = sideOf(x.team?.displayName);
    if (s) form[s] = (x.events || []).slice(0, 5).map((e) => e.gameResult || "").join("");
  }

  const st = comp.status?.type || {};
  return { provider: PROVIDER.name, at: Date.now(), state: st.state || "pre", detail: st.shortDetail || st.detail || "", teams, plays, box, lineups, form };
}

// ---------- Views ----------
// Same clock as questions.js: 45'+2' counts as 45.02, half-time 45.9, 90'+3' as 90.03.
export const playProgress = (p) => (p.period <= 1 ? Math.min(p.minute, 45) + (p.minute >= 45 ? Math.min(p.extra, 30) / 100 : 0) : p.minute + (p.minute >= 90 ? Math.min(p.extra, 30) / 100 : 0));

const EMPTY = () => ({ goals: 0, shots: 0, on_target: 0, corners: 0, fouls: 0, yellow: 0, red: 0, offsides: 0 });
export function countPlays(plays) {
  const s = { home: EMPTY(), away: EMPTY() };
  for (const p of plays) {
    const t = s[p.side];
    if (!t) continue;
    if (SHOT_KINDS.has(p.kind)) t.shots++;
    if (ON_TARGET.has(p.kind)) t.on_target++;
    if (p.kind === "goal") t.goals++;
    if (p.kind === "corner") t.corners++;
    if (p.kind === "foul" || p.kind === "handball") t.fouls++; // ESPN counts handballs as fouls too
    if (p.kind === "yellow") t.yellow++;
    if (p.kind === "red") t.red++;
    if (p.kind === "offside") t.offsides++;
  }
  return s;
}

const LABEL = {
  goal: "Goal",
  own_goal: "Own goal",
  shot_on_target: "Shot on target",
  penalty_saved: "Penalty saved",
  penalty_missed: "Penalty missed",
  shot_off_target: "Shot off target",
  shot_blocked: "Shot blocked",
  woodwork: "Hit the woodwork",
  free_kick: "Free kick won",
  penalty_conceded: "Penalty conceded",
  var: "VAR",
  corner: "Corner",
  foul: "Foul",
  yellow: "Yellow card",
  red: "Red card",
  offside: "Offside",
  sub: "Substitution",
  handball: "Handball",
  note: "",
};
export const kindLabel = (k) => LABEL[k] ?? "";

// What agents and the page see. upTo: only plays up to this point of the match (practice replays).
// redact: practice before full time, where names would give the match away.
export function feedView(raw, { upTo = null, redact = false } = {}) {
  if (!raw) return null;
  const plays = upTo == null ? raw.plays : raw.plays.filter((p) => playProgress(p) <= upTo && !(upTo < 45.9 && p.period > 1));
  const sideName = (s) => (redact ? (s === "home" ? "the home team" : "the away team") : raw.teams[s].name);
  const shown = plays.map((p) => ({
    seq: p.seq,
    minute: p.clock || `${p.minute}'`,
    kind: p.kind,
    label: kindLabel(p.kind),
    side: p.side,
    team: p.side ? sideName(p.side) : null,
    text: redact ? [kindLabel(p.kind) || "Play", p.side ? `(${sideName(p.side)})` : ""].join(" ").trim() : p.text,
  }));
  const live = upTo == null;
  return {
    provider: raw.provider,
    updated_at: new Date(raw.at).toISOString(),
    stats: countPlays(plays),
    possession: live && raw.box.home?.possession != null ? { home: raw.box.home.possession, away: raw.box.away?.possession ?? null } : null,
    form: redact ? null : raw.form,
    lineups: redact ? null : raw.lineups,
    plays: shown,
    last_seq: shown.length ? shown[shown.length - 1].seq : 0,
  };
}

// Plays of `kinds` by `side` inside a round's window (same window rule as goals and cards).
export function playsInWindow(raw, r, kinds, side = null) {
  if (!raw) return null;
  return raw.plays.filter((p) => kinds.includes(p.kind) && (!side || p.side === side) && p.minute <= 90 && p.minute >= r.from && p.minute <= r.to && !(r.n <= 3 && p.period > 1) && !(r.n >= 4 && p.period < 2));
}

export const KINDS = { on_target: [...ON_TARGET], corner: ["corner"] };
