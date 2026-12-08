import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { parseSummary, countPlays, feedView, playsInWindow, kindOf, KINDS } = await import("../src/feed.js");
const { ROUNDS, pickQuestion, resolveQuestion, needsFeed, liveRates } = await import("../src/questions.js");

// Coventry City 2-0 Ipswich Town, trimmed from ESPN's match summary.
const summary = JSON.parse(readFileSync(new URL("./fixtures/espn-summary.json", import.meta.url), "utf8"));
const raw = parseSummary(summary);
const box = Object.fromEntries(summary.boxscore.teams.map((t) => [t.team.displayName, Object.fromEntries(t.statistics.map((s) => [s.name, Number(s.displayValue)]))]));

test("commentary counts match ESPN's own box score", () => {
  const s = countPlays(raw.plays);
  for (const side of ["home", "away"]) {
    const b = box[raw.teams[side].name];
    assert.equal(s[side].on_target, b.shotsOnTarget, `${side} shots on target`);
    assert.equal(s[side].shots, b.totalShots, `${side} shots`);
    assert.equal(s[side].corners, b.wonCorners, `${side} corners`);
    assert.equal(s[side].offsides, b.offsides, `${side} offsides`);
    assert.equal(s[side].yellow, b.yellowCards, `${side} yellow cards`);
  }
  assert.equal(s.home.goals, 2);
  assert.equal(s.away.goals, 0);
});

test("commentary lines get the right kind", () => {
  assert.equal(kindOf("foul", "Foul by Jack Rudoni (Coventry City)."), "foul");
  assert.equal(kindOf("foul", "Liam Delap (Ipswich Town) wins a free kick in the attacking half."), "free_kick");
  assert.equal(kindOf("shot-hit-woodwork", "Attempt missed. Bukayo Saka hits the bar."), "woodwork");
  assert.equal(kindOf("goal---header", "Goal! Arsenal 1, Chelsea 0."), "goal");
  assert.equal(kindOf("yellow-card", "Rodri (Manchester City) is shown the second yellow card."), "red");
  assert.equal(kindOf("deleted-after-review", "Goal! Arsenal 2, Chelsea 0. Goal OVERTURNED BY VAR"), "var");
  assert.equal(kindOf("", "Attempt saved. Mohamed Salah (Liverpool) right footed shot."), "shot_on_target");
  assert.equal(kindOf("penalty---saved", "Penalty saved!"), "penalty_saved");
});

test("form, lineups and practice redaction", () => {
  assert.equal(raw.form.home.length, 5);
  assert.equal(raw.lineups.home.starting.length, 11);
  const v = feedView(raw, { upTo: 30, redact: true });
  assert.equal(v.lineups, null);
  assert.equal(v.form, null);
  assert.ok(v.plays.every((p) => !/Coventry|Ipswich/.test(p.text)), "team names leak in a hidden replay");
  assert.ok(v.plays.every((p) => parseInt(p.minute, 10) <= 30), "replay shows plays from later in the match");
  assert.ok(v.stats.home.on_target < countPlays(raw.plays).home.on_target);
});

test("shot and corner questions settle from the commentary window", () => {
  const q = (type, round, side) => ({ type, round, side });
  for (const r of ROUNDS) {
    for (const side of ["home", "away"]) {
      const sot = playsInWindow(raw, r, KINDS.on_target, side).length;
      const cor = playsInWindow(raw, r, KINDS.corner, side).length;
      assert.equal(resolveQuestion(q(`sot_${side}`, r.n, side), {}, raw), sot ? "YES" : "NO");
      assert.equal(resolveQuestion(q(`corner_${side}`, r.n, side), {}, raw), cor ? "YES" : "NO");
    }
  }
  // Coventry had a shot on target in 1'-15'; Ipswich won no corner in it.
  assert.equal(resolveQuestion(q("sot_home", 1, "home"), {}, raw), "YES");
  assert.equal(resolveQuestion(q("corner_away", 1, "away"), {}, raw), "NO");
  // No feed: can't settle yet (the engine retries, then voids the round).
  assert.equal(resolveQuestion(q("corner_home", 2, "home"), {}, null), null);
  assert.ok(needsFeed({ type: "sot_home" }) && needsFeed({ type: "corner_total" }) && !needsFeed({ type: "goal_any" }) && !needsFeed({ type: "level" }));
  // "k or more" lines, for one side or both.
  for (const r of ROUNDS) {
    const sot = playsInWindow(raw, r, KINDS.on_target).length;
    const cor = playsInWindow(raw, r, KINDS.corner).length;
    const corH = playsInWindow(raw, r, KINDS.corner, "home").length;
    for (const min of [2, 3, 4]) {
      assert.equal(resolveQuestion({ type: "sot_total", round: r.n, min }, {}, raw), sot >= min ? "YES" : "NO");
      assert.equal(resolveQuestion({ type: "corner_total", round: r.n, min }, {}, raw), cor >= min ? "YES" : "NO");
      assert.equal(resolveQuestion({ type: "corner_home", side: "home", round: r.n, min }, {}, raw), corH >= min ? "YES" : "NO");
    }
  }
});

test("live stats move the model, and questions stay close calls", () => {
  const r = ROUNDS[3];
  const base = { names: { home: "Home", away: "Away" }, score: { home: 0, away: 0 }, rates: { lh: 1.4, la: 1.2 } };
  const quiet = { played: 45, stats: { home: { on_target: 0, corners: 0, fouls: 4 }, away: { on_target: 1, corners: 1, fouls: 5 } }, recent: null, cards: 0, reds: { home: 0, away: 0 }, hasFeed: true };
  const busy = { ...quiet, stats: { home: { on_target: 7, corners: 6, fouls: 4 }, away: { on_target: 1, corners: 1, fouls: 5 } } };
  const a = liveRates(r, { ...base, live: quiet });
  const b = liveRates(r, { ...base, live: busy });
  assert.ok(b.home.onTarget > a.home.onTarget * 1.5, "a busy first half should raise the shot rate");
  assert.ok(b.home.corners > a.home.corners);
  // A red card costs a side.
  const red = liveRates(r, { ...base, live: { ...quiet, reds: { home: 1, away: 0 } } });
  assert.ok(red.home.onTarget < a.home.onTarget && red.away.onTarget > a.away.onTarget);
  // With the feed on, stat questions are in the pool, and the pick is near a coin flip with its reasons.
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    const q = pickQuestion(r, { ...base, live: busy }, null, () => i / 40);
    seen.add(q.type);
    assert.ok(Math.abs(q.p - 0.5) < 0.2, `${q.type} at ${q.p} is not a close call`);
    assert.ok(q.basis && q.settles, "every question carries its reasons and how it's settled");
  }
  // No one-corner or one-shot questions: every commentary question has a real line.
  for (let i = 0; i < 40; i++) {
    const q = pickQuestion(ROUNDS[i % 6], { ...base, live: busy }, null, () => i / 40);
    if (needsFeed(q)) assert.ok(q.min >= 2 && /\d or more/.test(q.text), q.text);
    assert.doesNotMatch(q.text, /have a shot on target|win a corner/);
  }
  // Without the feed, only score and card questions are asked.
  for (let i = 0; i < 20; i++) assert.ok(!needsFeed(pickQuestion(r, { ...base, live: { ...quiet, hasFeed: false } }, null, () => i / 20)));
});
