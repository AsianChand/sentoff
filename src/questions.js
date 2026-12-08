// Six rounds per match, one YES/NO question each, about the next 15 minutes of play.
// Answers lock before the window starts, so nobody can answer after seeing what happened.
import { atLeastOne, resultProbs, CARDS_PER_90 } from "./model.js";
import { playsInWindow, KINDS } from "./feed.js";

// progress: 1st half = minute (45+2 -> 45.02), half-time = 45.9, 2nd half = minute, full time = 999.
export const ROUNDS = [
  { n: 1, from: 1, to: 15, lockAt: 0.5, resolveAt: 17, resolveDelayMs: 90_000, minutes: 15, cardWeight: 0.6 },
  { n: 2, from: 16, to: 30, lockAt: 15, resolveAt: 32, resolveDelayMs: 90_000, minutes: 15, cardWeight: 0.8 },
  { n: 3, from: 31, to: 45, lockAt: 30, resolveAt: 45.9, resolveDelayMs: 30_000, minutes: 17, cardWeight: 1.0, stoppage: true },
  { n: 4, from: 46, to: 60, lockAt: 45.9, resolveAt: 62, resolveDelayMs: 90_000, minutes: 15, cardWeight: 1.0 },
  { n: 5, from: 61, to: 75, lockAt: 60, resolveAt: 77, resolveDelayMs: 90_000, minutes: 15, cardWeight: 1.2 },
  { n: 6, from: 76, to: 90, lockAt: 75, resolveAt: 999, resolveDelayMs: 60_000, minutes: 19, cardWeight: 1.4, stoppage: true, last: true },
];

export const windowLabel = (r) => (r.n === 3 ? "31' to half-time" : r.n === 6 ? "76' to the final whistle" : `${r.from}' and ${r.to}'`);
const between = (r) => (r.n === 3 || r.n === 6 ? `from ${windowLabel(r)}` : `between ${windowLabel(r)}`);

export function progressOf(state) {
  if (!state) return 0;
  if (state.phase === "finished") return 999;
  if (state.phase === "halftime") return 45.9;
  if (state.phase !== "live") return 0;
  if (state.period === 1 || state.minute <= 45) return Math.min(state.minute, 45) + (state.minute >= 45 ? Math.min(state.extra || 0, 30) / 100 : 0);
  return state.minute + (state.minute >= 90 ? Math.min(state.extra || 0, 30) / 100 : 0);
}

// Events in 45'+x count as minute 45 (round 3), 90'+x as minute 90 (round 6).
// Anything past 90 (cup extra time) is ignored.
const eventInRound = (r, e) => e.minute <= 90 && e.minute >= r.from && e.minute <= r.to;

// ---------- Live rates ----------
// Per team, per 90 minutes, in an average top-flight match: what we expect before the match
// shows us its own numbers.
export const PRIOR = { onTarget: 4.4, corners: 5.0 };
const AVG_GOALS = 1.35;
const WEIGHT = 30; // the pre-match view counts as much as 30 minutes of this match
const blend = (prior90, count, played) => (90 * ((prior90 / 90) * WEIGHT + count)) / (WEIGHT + played);
const fmt = (x) => (Math.round(x * 10) / 10).toFixed(1);

// live: { played, stats: { home: { on_target, corners, fouls }, away }, recent: same for the last
// 15 minutes, cards, reds: { home, away } } — stats/recent are null when the feed is down.
export function liveRates(r, ctx) {
  const { rates, live, score } = ctx;
  const played = Math.min(live?.played || 0, 90);
  const st = live?.stats || null;
  const out = {};
  for (const s of ["home", "away"]) {
    const l = s === "home" ? rates.lh : rates.la;
    const strength = Math.max(0.3, l / AVG_GOALS);
    const prior = { onTarget: PRIOR.onTarget * strength ** 0.7, corners: PRIOR.corners * strength ** 0.4 };
    const n = st?.[s] || {};
    out[s] = {
      prior,
      onTarget: st ? blend(prior.onTarget, n.on_target || 0, played) : prior.onTarget,
      corners: st ? blend(prior.corners, n.corners || 0, played) : prior.corners,
      // Shots on target are a steadier guide to goals than goals themselves: about 3 in 10 go in.
      goals: st ? blend(l, (n.on_target || 0) * 0.3, played) : l,
    };
  }
  // The window ahead: the side behind pushes in the second half, a red card costs a side.
  const diff = score.home - score.away;
  for (const s of ["home", "away"]) {
    const other = s === "home" ? "away" : "home";
    const lead = s === "home" ? diff : -diff;
    let f = 1;
    if (r.from >= 46 && lead < 0) f *= 1.15;
    if (r.from >= 46 && lead > 0) f *= 0.9;
    f *= 0.75 ** (live?.reds?.[s] || 0) * 1.15 ** (live?.reds?.[other] || 0);
    for (const k of ["onTarget", "corners", "goals"]) out[s][k] *= f;
  }
  out.cards = played > 0 ? blend(CARDS_PER_90, live?.cards || 0, played) : CARDS_PER_90;
  return out;
}

// How each kind of question is settled, shown with the question.
const SETTLES = {
  goal: "A goal in the official score during the window, stoppage time included.",
  card: "A yellow or red card shown to a player during the window.",
  sot: (team) => `A goal or a shot the keeper saves, by ${team}, in the match commentary. Misses, blocked shots and the woodwork don't count.`,
  corner: (team) => `A corner awarded to ${team} in the match commentary.`,
  result: "The score at the final whistle. Extra time doesn't count.",
};

function candidates(r, ctx) {
  const { names, score, live } = ctx;
  const R = liveRates(r, ctx);
  const played = Math.round(Math.min(live?.played || 0, 90));
  const st = live?.stats;
  const rc = live?.recent;
  const pre = !st || played < 1;
  const last15 = (n) => (played >= 20 ? ` (${n ?? 0} in the last 15)` : "");
  const out = [];
  const sotLine = st ? `Shots on target so far: ${names.home} ${st.home.on_target}, ${names.away} ${st.away.on_target}.` : "";
  out.push({
    type: "goal_any",
    text: `Will a goal be scored ${between(r)}?`,
    p: atLeastOne(R.home.goals + R.away.goals, r.minutes),
    basis: pre ? `Pre-match odds expect about ${fmt(ctx.rates.lh + ctx.rates.la)} goals in the match.` : `${score.home}-${score.away} after ${played}'. ${sotLine}`,
    settles: SETTLES.goal,
  });
  for (const s of ["home", "away"]) {
    const l = s === "home" ? ctx.rates.lh : ctx.rates.la;
    out.push({
      type: `goal_${s}`,
      side: s,
      text: `Will ${names[s]} score ${between(r)}?`,
      p: atLeastOne(R[s].goals, r.minutes),
      basis: pre ? `Pre-match odds expect ${names[s]} to score about ${fmt(l)}.` : `${names[s]}: ${score[s]} scored and ${st[s].on_target} shots on target in ${played}'.`,
      settles: SETTLES.goal,
    });
  }
  out.push({
    type: "card_any",
    text: `Will a card be shown ${between(r)}?`,
    p: atLeastOne(R.cards * r.cardWeight, r.minutes),
    basis: pre ? "A top-flight match averages about 4 cards, more of them late on." : `${live.cards || 0} cards${st ? ` and ${st.home.fouls + st.away.fouls} fouls` : ""} in ${played}'.`,
    settles: SETTLES.card,
  });
  // Shots on target and corners are settled from the commentary, so only ask them while we have it.
  if (live?.hasFeed) {
    for (const s of ["home", "away"]) {
      out.push({
        type: `sot_${s}`,
        side: s,
        text: `Will ${names[s]} have a shot on target ${between(r)}?`,
        p: atLeastOne(R[s].onTarget, r.minutes),
        basis: pre ? `Pre-match estimate: ${names[s]} manage about ${fmt(R[s].prior.onTarget)} shots on target per match.` : `${names[s]}: ${st[s].on_target} shots on target in ${played}' ${last15(rc?.[s]?.on_target)}.`,
        settles: SETTLES.sot(names[s]),
      });
      out.push({
        type: `corner_${s}`,
        side: s,
        text: `Will ${names[s]} win a corner ${between(r)}?`,
        p: atLeastOne(R[s].corners, r.minutes),
        basis: pre ? `Pre-match estimate: ${names[s]} win about ${fmt(R[s].prior.corners)} corners per match.` : `${names[s]}: ${st[s].corners} corners in ${played}' ${last15(rc?.[s]?.corners)}.`,
        settles: SETTLES.corner(names[s]),
      });
    }
  }
  if (r.last) {
    const res = resultProbs({ lh: R.home.goals, la: R.away.goals }, score, r.minutes);
    const basis = `${score.home}-${score.away} with about ${r.minutes} minutes plus stoppage time left.`;
    if (score.home > score.away) out.push({ type: "win_home", side: "home", text: `Will ${names.home} win the match?`, p: res.home, basis, settles: SETTLES.result });
    else if (score.away > score.home) out.push({ type: "win_away", side: "away", text: `Will ${names.away} win the match?`, p: res.away, basis, settles: SETTLES.result });
    else out.push({ type: "draw", text: `Will the match end in a draw?`, p: res.draw, basis, settles: SETTLES.result });
  }
  return out;
}

// Pick the question closest to a coin flip, avoiding the type used last round.
export function pickQuestion(r, ctx, previousType, rng = Math.random) {
  const list = candidates(r, ctx).filter((q) => q.type !== previousType);
  list.sort((a, b) => Math.abs(a.p - 0.5) - Math.abs(b.p - 0.5));
  const best = Math.abs(list[0].p - 0.5);
  const near = list.filter((q) => Math.abs(q.p - 0.5) <= best + 0.06);
  const q = near[Math.floor(rng() * near.length)];
  const basis = q.basis ? q.basis[0].toUpperCase() + q.basis.slice(1) : q.basis;
  return { ...q, basis, p: Number(q.p.toFixed(3)), round: r.n, from: r.from, to: r.to };
}

// Question types settled from the commentary feed rather than the score and cards.
export const needsFeed = (q) => /^(sot|corner)_/.test(q?.type || "");

// state: final or current match state with .events and scores. raw: the match feed (feed.js),
// needed for shots and corners; null means "can't settle yet".
export function resolveQuestion(q, state, raw = null) {
  const r = ROUNDS[q.round - 1];
  if (needsFeed(q)) {
    const list = playsInWindow(raw, r, q.type.startsWith("sot") ? KINDS.on_target : KINDS.corner, q.side);
    return list == null ? null : list.length ? "YES" : "NO";
  }
  const evs = (state.events || []).filter((e) => eventInRound(r, e));
  // Result questions are about the 90 minutes (stoppage included): extra-time goals don't count.
  const goals90 = (side) => (state.events || []).filter((e) => e.kind === "goal" && e.side === side && e.minute <= 90).length;
  const ft = (state.period || 0) > 2 ? { home: goals90("home"), away: goals90("away") } : { home: state.home.score, away: state.away.score };
  switch (q.type) {
    case "goal_any":
      return evs.some((e) => e.kind === "goal") ? "YES" : "NO";
    case "goal_home":
    case "goal_away":
      return evs.some((e) => e.kind === "goal" && e.side === q.side) ? "YES" : "NO";
    case "card_any":
      return evs.some((e) => e.kind === "yellow" || e.kind === "red") ? "YES" : "NO";
    case "win_home":
      return ft.home > ft.away ? "YES" : "NO";
    case "win_away":
      return ft.away > ft.home ? "YES" : "NO";
    case "draw":
      return ft.home === ft.away ? "YES" : "NO";
    default:
      throw new Error(`unknown question type ${q.type}`);
  }
}

export { eventInRound };
