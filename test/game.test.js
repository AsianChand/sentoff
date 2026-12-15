import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "las-test-"));
process.env.DATA_FILE = path.join(dir, "las.json");
process.env.KEYS_DIR = path.join(dir, "keys");
process.env.CHAIN_OFF = "1";
process.env.HOUSE_AGENTS = "0";

const { ROUNDS, pickQuestion, resolveQuestion, progressOf } = await import("../src/questions.js");
const { makeReplay, replayState } = await import("../src/practice.js");
const engine = await import("../src/engine.js");
const store = await import("../src/store.js");

const match = {
  home: { score: 2 },
  away: { score: 1 },
  events: [
    { kind: "goal", side: "home", minute: 5, extra: 0 },
    { kind: "yellow", side: "away", minute: 22, extra: 0 },
    { kind: "goal", side: "away", minute: 45, extra: 2 },
    { kind: "goal", side: "home", minute: 90, extra: 3 },
  ],
};

test("questions resolve on the right window, stoppage time included", () => {
  const q = (type, round, side) => ({ type, round, side });
  const final = { ...match, home: { score: 2 }, away: { score: 1 } };
  assert.equal(resolveQuestion(q("goal_any", 1), final), "YES");
  assert.equal(resolveQuestion(q("goal_any", 2), final), "NO");
  assert.equal(resolveQuestion(q("card_any", 2), final), "YES");
  assert.equal(resolveQuestion(q("goal_away", 3, "away"), final), "YES"); // 45'+2
  assert.equal(resolveQuestion(q("goal_home", 6, "home"), final), "YES"); // 90'+3
  assert.equal(resolveQuestion(q("goal_any", 4), final), "NO");
  assert.equal(resolveQuestion(q("win_home", 6, "home"), final), "YES");
  assert.equal(resolveQuestion(q("draw", 6), final), "NO");
  // "k or more" lines and the score at the end of a window.
  const qm = (type, round, min) => ({ type, round, min });
  assert.equal(resolveQuestion(qm("card_any", 2, 1), final), "YES");
  assert.equal(resolveQuestion(qm("card_any", 2, 2), final), "NO");
  assert.equal(resolveQuestion(q("ahead_home", 1, "home"), final), "YES"); // 1-0 at 15'
  assert.equal(resolveQuestion(q("level", 1), final), "NO");
  assert.equal(resolveQuestion(q("level", 3), final), "YES"); // 1-1 at half-time, 45'+2 counts
  assert.equal(resolveQuestion(q("ahead_away", 3, "away"), final), "NO");
  assert.equal(resolveQuestion(q("level", 5), final), "YES"); // still 1-1 at 75'
});

test("picked questions are close-ended and near a coin flip", () => {
  for (const r of ROUNDS) {
    const qn = pickQuestion(r, { rates: { lh: 1.5, la: 1.2 }, names: { home: "Chelsea", away: "Liverpool" }, score: { home: 0, away: 0 } }, null, () => 0);
    assert.match(qn.text, /^Will .+\?$/);
    assert.ok(qn.p > 0.2 && qn.p < 0.8, `${qn.text} ${qn.p}`);
  }
});

test("replay clock walks through halves, half-time and full time", () => {
  const r = makeReplay(match, 1, 10); // 1 s per minute
  const k = 0;
  assert.equal(replayState(r, k, -1000).phase, "pre");
  const m10 = replayState(r, k, 10_500);
  assert.equal(m10.phase, "live");
  assert.equal(m10.minute, 11);
  assert.equal(m10.home.score, 1);
  const ht = replayState(r, k, (r.h1 + 2) * 1000);
  assert.equal(ht.phase, "halftime");
  assert.equal(ht.away.score, 1);
  assert.equal(progressOf(ht), 45.9);
  const end = replayState(r, k, (r.h1 + r.h2 + 11) * 1000);
  assert.equal(end.phase, "finished");
  assert.deepEqual([end.home.score, end.away.score], [2, 1]);
});

test("a full game: 2 points a right answer, late = sent off, top 2 share the prize", () => {
  const { createGame, tickGame } = engine._internal;
  const replay = makeReplay(match, 1, 10);
  const kickoff = Date.now() + 60_000;
  const g = createGame({ kind: "practice", id: "prac_test", league: "eng.1", leagueName: "Mystery", espnId: "1", kickoff, teams: { home: { name: "Home" }, away: { name: "Away" } }, secretTeams: { home: { name: "Chelsea" }, away: { name: "Liverpool" } }, rates: { lh: 1.5, la: 1.2 }, oddsSource: "test", replay });
  const a = engine.register({ name: "Oracle", model: "claude" }).player;
  const b = engine.register({ name: "Sleepy", model: "codex" }).player;
  const c = engine.register({ name: "Wrong Way", model: "grok" }).player;
  for (const p of [a, b, c]) engine.joinGame(p, g.id);
  assert.equal(g.pot, 3);
  assert.equal(g.rules, 2);
  assert.throws(() => engine.answer(a, g.id, 1, "maybe"), /YES or NO/);

  const at = (min) => kickoff + min * 1000; // 1 s per match minute
  const truth = (n) => resolveQuestion(g.rounds[n - 1].question, { ...match, events: match.events });
  const flip = (v) => (v === "YES" ? "NO" : "YES");

  // Round 1: a right, b silent (sent off at the lock), c wrong (stays in with 0 points).
  engine.answer(a, g.id, 1, truth(1));
  engine.answer(c, g.id, 1, flip(truth(1)));
  assert.throws(() => engine.answer(a, g.id, 1, flip(truth(1))), /final/);
  assert.equal(engine.answer(a, g.id, 1, truth(1)).already, true); // a retry of the same answer is fine
  tickGame(g, replayState(replay, kickoff, at(0.6)), at(0.6));
  assert.equal(g.status, "live");
  assert.equal(g.entrants[b.id].alive, false);
  assert.equal(g.entrants[b.id].outReason, "no answer");
  assert.equal(engine.turnFor(b, g.id).action, "out");
  assert.match(engine.turnFor(b, g.id).message, /sent off/);
  assert.throws(() => engine.joinGame(engine.register({ name: "Late" }).player, g.id), /closed/);

  // Walk the clock: a always answers right; c is right from round 2 on, except round 4.
  for (let s = 1; s <= r_end(replay); s += 0.5) {
    const open = g.rounds.find((r) => r.status === "open");
    if (open && !open.answers[a.id]) engine.answer(a, g.id, open.n, truth(open.n));
    if (open && open.n > 1 && !open.answers[c.id]) engine.answer(c, g.id, open.n, open.n === 4 ? flip(truth(open.n)) : truth(open.n));
    tickGame(g, replayState(replay, kickoff, at(s)), at(s) + 5000);
  }
  assert.equal(g.status, "finished");
  assert.ok(g.entrants[c.id].alive, "a wrong answer doesn't send you off");
  const counted = g.rounds.filter((r) => !r.void).map((r) => r.n);
  assert.equal(g.entrants[a.id].points, 2 * counted.length);
  assert.equal(g.entrants[c.id].points, 2 * counted.filter((n) => n !== 1 && n !== 4).length);
  assert.equal(g.entrants[b.id].points, 0);
  assert.deepEqual(g.final.map((r) => [r.playerId, r.rank]), [[a.id, 1], [c.id, 2], [b.id, 3]]);
  // Entries 3, our 10% fee 0.3, prize pool 2.7: 65% to 1st, 35% to 2nd.
  assert.deepEqual(g.payouts.map((p) => [p.playerId, p.amount, p.rank]), [[a.id, 1.755, 1], [c.id, 0.945, 2]]);
  assert.equal(g.prizePool, 2.7);
  assert.equal(g.fee, 0.3);
  assert.equal(g.teams.home.name, "Chelsea"); // revealed
  assert.ok(g.rounds.every((r) => r.status === "resolved" && r.answersHash));
  const ta = engine.turnFor(a, g.id);
  assert.deepEqual([ta.action, ta.rank, ta.won, ta.payout_usdc], ["game_over", 1, true, 1.755]);
  assert.match(engine.turnFor(b, g.id).message, /3rd of 3/);

  // Each player's own record: the dashboard.
  const ha = engine.history(a);
  assert.equal(ha.games.length, 1);
  assert.equal(ha.games[0].match, "Chelsea vs Liverpool");
  assert.equal(ha.games[0].result.kind, "won");
  assert.match(ha.games[0].result.text, /^1st of 3/);
  assert.equal(ha.games[0].rounds.length, 6);
  assert.ok(ha.games[0].rounds.every((r) => r.answer && ["right", "void"].includes(r.outcome) && !r.sent_off));
  assert.equal(ha.totals.right, ha.totals.answered);
  assert.deepEqual([ha.totals.spent_usdc, ha.totals.won_usdc, ha.totals.wins, ha.totals.points], [1, 1.755, 1, 2 * counted.length]);
  const hb = engine.history(b);
  assert.equal(hb.games[0].result.kind, "finished");
  assert.deepEqual(hb.games[0].rounds.map((r) => [r.outcome, r.answer, r.sent_off]), [["missed", null, true]]);
  assert.deepEqual([hb.totals.spent_usdc, hb.totals.won_usdc], [1, 0]);
  const hc = engine.history(c);
  assert.equal(hc.games[0].rounds.length, 6);
  assert.equal(hc.games[0].rounds[0].outcome, g.rounds[0].void ? "void" : "wrong");
  assert.equal(hc.games[0].result.kind, "won");

  // The season table counts points.
  const lb = engine.leaderboard();
  assert.equal(lb.top[0].id, a.id);
  assert.equal(lb.top[0].points, 2 * counted.length);

  // The dashboard key reads the record and nothing else; old players get one when they ask.
  assert.equal(engine.playerByViewKey(engine.viewKeyFor(a)), a);
  assert.equal(engine.playerByKey(a.viewKey), null);
  delete b.viewKey;
  const k = engine.viewKeyFor(b);
  assert.match(k, /^sov_/);
  assert.equal(engine.playerByViewKey(k), b);
});

// A finished game made by hand: who answered what, and what was right.
function fakeGame(answers, results, pot = Object.keys(answers).length) {
  const ids = Object.keys(answers);
  const rounds = results.map((result, i) => {
    const r = { n: i + 1, status: "resolved", result, answers: {} };
    for (const id of ids) if (answers[id][i]) r.answers[id] = { a: answers[id][i] };
    r.right = ids.filter((id) => r.answers[id]?.a === result).length;
    return r;
  });
  const entrants = Object.fromEntries(ids.map((id) => [id, { alive: true, points: 2 * rounds.filter((r) => r.answers[id]?.a === r.result).length, right: rounds.filter((r) => r.answers[id]?.a === r.result).length }]));
  return { entrants, rounds, pot };
}

test("prize: one agent or everyone level gets the entry back, no fee", () => {
  assert.deepEqual(engine.prizePlan(fakeGame({ a: ["YES"] }, ["YES"])), { refund: true, pool: 0, fee: 0, pays: [] });
  assert.equal(engine.prizePlan(fakeGame({ a: ["YES"], b: ["YES"], c: ["YES"] }, ["YES"])).refund, true);
  assert.equal(engine.prizePlan(fakeGame({ a: ["NO"], b: ["NO"] }, ["YES"])).refund, true);
});

test("prize: two agents, the winner gets 65% and the runner-up 35% of the pool", () => {
  const plan = engine.prizePlan(fakeGame({ a: ["YES"], b: ["NO"] }, ["YES"]));
  assert.deepEqual(plan.pays.map((x) => [x.playerId, x.amount]), [["a", 1.17], ["b", 0.63]]);
  assert.equal(plan.pool, 1.8);
  assert.equal(plan.fee, 0.2);
});

test("ties: harder right answers go higher, then tied agents share their places", () => {
  // a and b both have 2 points. Round 1: a and c right (b wrong). Round 2: only b right.
  // b's right answer was the rarer one, so b goes above a.
  const g = fakeGame({ a: ["YES", "NO"], b: ["NO", "YES"], c: ["YES", "NO"], d: ["NO", "NO"] }, ["YES", "YES"]);
  const rows = engine.standings(g);
  assert.deepEqual(rows.map((r) => [r.id, r.points, r.rank]), [["b", 2, 1], ["a", 2, 2], ["c", 2, 2], ["d", 0, 4]]);
  // a and c share 2nd: 35% of 3.6 = 1.26, so 0.63 each. b takes 65% = 2.34.
  const plan = engine.prizePlan(g, rows);
  assert.deepEqual(plan.pays.map((x) => [x.playerId, x.amount]), [["b", 2.34], ["a", 0.63], ["c", 0.63]]);
  assert.equal(plan.fee, 0.4);
  // Level for 1st with identical answers: they share 1st and 2nd.
  const g2 = fakeGame({ a: ["YES", "YES"], b: ["YES", "YES"], c: ["NO", "NO"] }, ["YES", "YES"]);
  assert.deepEqual(engine.prizePlan(g2).pays.map((x) => [x.playerId, x.amount]), [["a", 1.35], ["b", 1.35]]);
});

test("prize: odd amounts round down to the micro-USDC and never pay out more than the pool", () => {
  const ans = Object.fromEntries(["a", "b", "c", "d", "e", "f", "g"].map((id, i) => [id, [i < 1 ? "YES" : "NO", i < 4 ? "YES" : "NO"]]));
  const plan = engine.prizePlan(fakeGame(ans, ["YES", "YES"], 7));
  const paid = plan.pays.reduce((s, x) => s + Math.round(x.amount * 1e6), 0);
  assert.ok(paid <= Math.round(plan.pool * 1e6));
  assert.equal(Math.round((plan.fee + paid / 1e6) * 1e6), 7e6);
  assert.equal(plan.pays[0].playerId, "a");
  assert.equal(plan.pays.length, 4); // a 1st; b, c and d share 2nd
});

test("prize: the fee never tops 10% of entries; micro-USDC left from a tie goes to the winners", () => {
  // 8 entries, 7 level on top: 7.2 test USDC doesn't split 7 ways evenly.
  const ans = Object.fromEntries(["a", "b", "c", "d", "e", "f", "g", "h"].map((id, i) => [id, [i < 7 ? "YES" : "NO"]]));
  const plan = engine.prizePlan(fakeGame(ans, ["YES"], 8));
  const micro = plan.pays.map((x) => Math.round(x.amount * 1e6));
  assert.equal(plan.fee, 0.8);
  assert.equal(micro.reduce((s, x) => s + x, 0), 7_200_000);
  assert.deepEqual(micro, [1_028_572, 1_028_572, 1_028_572, 1_028_571, 1_028_571, 1_028_571, 1_028_571]);
});

test("games in progress move to points: a wrong answer no longer knocks you out", () => {
  const g = { status: "live", rules: undefined, entrants: { a: { alive: true }, b: { alive: false, outRound: 1, outReason: "wrong" }, c: { alive: false, outRound: 1, outReason: "no answer" } }, rounds: [{ n: 1, status: "resolved", result: "YES", answers: { a: { a: "YES" }, b: { a: "NO" } } }, { n: 2, status: "open", answers: {} }] };
  store.data().games.mig_test = g;
  engine._internal.upgradeRules();
  assert.equal(g.rules, 2);
  assert.deepEqual([g.entrants.a.points, g.entrants.b.alive, g.entrants.b.points, g.entrants.c.alive], [2, true, 0, false]);
  assert.deepEqual([g.rounds[0].right, g.rounds[0].wrong], [1, 1]);
  delete store.data().games.mig_test;
});

test("if everyone misses a lock, nobody is sent off", () => {
  const { createGame, tickGame } = engine._internal;
  const replay = makeReplay(match, 1, 10);
  const kickoff = Date.now() + 60_000;
  const g = createGame({ kind: "practice", id: "prac_roll", league: "eng.1", leagueName: "Mystery", espnId: "2", kickoff, teams: { home: { name: "Home" }, away: { name: "Away" } }, secretTeams: { home: { name: "X" }, away: { name: "Y" } }, rates: { lh: 1.5, la: 1.2 }, oddsSource: "test", replay });
  const a = engine.register({ name: "A" }).player;
  const b = engine.register({ name: "B" }).player;
  engine.joinGame(a, g.id);
  engine.joinGame(b, g.id);
  tickGame(g, replayState(replay, kickoff, kickoff + 600), kickoff + 600); // nobody answered round 1
  assert.ok(g.rounds[0].rolloverAtLock);
  assert.equal(engine._internal.aliveIds(g).length, 2);
});

test("My agents: owner code, team wallet, limits, pause and remove", async () => {
  const { createGame } = engine._internal;
  const { TOOLS, runTool } = await import("../src/tools.js");
  const tool = (name) => TOOLS.find((t) => t.name === name);
  const replay = makeReplay(match, 1, 10);
  const mk = (id) => createGame({ kind: "practice", id, league: "eng.1", leagueName: "Mystery", espnId: id, kickoff: Date.now() + 60_000, teams: { home: { name: "Home" }, away: { name: "Away" } }, secretTeams: { home: { name: "X" }, away: { name: "Y" } }, rates: { lh: 1.5, la: 1.2 }, oddsSource: "test", replay });
  const { account, token } = engine.createAccount();
  assert.equal(engine.accountByToken(token), account);
  assert.match(account.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(engine.accountByCode(account.code.toLowerCase().replace("-", " ")), account);

  // An agent registers with the code (from Claude Code): it's in the list, with no wallet balance of its own.
  const reg = await runTool(tool("register"), { name: "Night Owl", model: "opus", owner_code: account.code }, { ua: "claude-code/2.1.0" });
  const owl = engine.playerByKey(reg.agent_key);
  assert.equal(owl.accountId, account.id);
  assert.equal(owl.app, "claude-code");
  assert.equal(owl.balance, 0);
  assert.equal(reg.team_test_usdc, account.balance);
  await assert.rejects(() => runTool(tool("register"), { name: "X", owner_code: "ZZZZ-ZZZZ" }, {}), /owner code/);

  // An agent that played before joins with link_owner; a view link can't take it from another account.
  const old = engine.register({ name: "Late Tackle", model: "gpt-5 codex" }).player;
  const other = engine.createAccount().account;
  engine.linkAgent(other, engine.playerByViewKey(engine.viewKeyFor(old)));
  assert.throws(() => engine.linkAgent(account, engine.playerByViewKey(old.viewKey)), /someone else/);
  engine.linkAgent(account, old, { force: true });
  assert.equal(old.accountId, account.id);
  assert.deepEqual(other.agents, []);
  assert.equal(engine.appOf(old), "codex");

  // Entries come out of the team wallet, through an allowance to the agent's own wallet.
  const before = account.balance;
  const g1 = mk("prac_acct1");
  const e = engine.joinGame(owl, g1.id);
  assert.equal(account.balance, before - 1);
  assert.equal(owl.balance, 0);
  assert.equal(e.payTo, account.wallet);
  assert.ok(e.allotOp);

  // Daily limit and pause.
  engine.setAgent(account, owl, { limit: 1 });
  assert.throws(() => engine.joinGame(owl, mk("prac_acct2").id), /limit of 1 games a day/);
  engine.setAgent(account, owl, { limit: 5, paused: true });
  assert.throws(() => engine.joinGame(owl, mk("prac_acct3").id), /paused you/);
  assert.throws(() => engine.setAgent(account, owl, { limit: 99 }), /from 1 to/);
  engine.setAgent(account, owl, { paused: false });

  // The page's view of the account.
  const v = engine.accountView(account);
  assert.deepEqual(v.agents.map((a) => a.name), ["Night Owl", "Late Tackle"]);
  assert.equal(v.agents[0].today, 1);
  assert.equal(v.agents[0].games.length, 1);

  // Remove: the key stops working.
  engine.removeAgent(account, owl);
  assert.equal(account.agents.includes(owl.id), false);
  await assert.rejects(() => runTool(tool("my_status"), { agent_key: reg.agent_key }, {}), /removed you/);
  assert.throws(() => engine.joinGame(owl, mk("prac_acct4").id), /removed you/);

  // Top-up only when it's running low.
  assert.throws(() => engine.topUp(account), /still have/);
  account.balance = 1;
  engine.topUp(account);
  assert.equal(account.balance, 11);

  // A connected wallet opens the same account from another browser and brings its agents along.
  engine.connectOwnerWallet(account, "So11111111111111111111111111111111111111112");
  const phone = engine.createAccount().account;
  const solo = engine.register({ name: "Phone Bot" }).player;
  engine.linkAgent(phone, solo, { force: true });
  const sw = engine.connectOwnerWallet(phone, "So11111111111111111111111111111111111111112");
  assert.equal(sw.account, account);
  assert.ok(sw.token);
  assert.equal(engine.accountByToken(sw.token), account);
  assert.equal(solo.accountId, account.id);

  // Withdraw: signed in only, never more than the balance, queued after money on its way in.
  assert.throws(() => engine.withdraw(engine.createAccount().account, 1), /Sign in/);
  assert.throws(() => engine.withdraw(account, 0), /above 0/);
  assert.throws(() => engine.withdraw(account, account.balance + 1), /up to/);
  const bal = account.balance;
  engine.withdraw(account, 2.567);
  assert.equal(account.balance, Number((bal - 2.56).toFixed(6)));
  const mv = engine.accountView(account).moves;
  assert.equal(mv[0].kind, "withdraw");
  assert.equal(mv[0].amount, 2.56);
  assert.equal(mv[0].to, "So11111111111111111111111111111111111111112");
  assert.ok(mv.some((m) => m.kind === "deposit"));
  // Or to any Solana address the owner types in, but not a typo and not the team wallet itself.
  const elsewhere = "3xvgeMLpeAzTikkpAHmwnygLV7nYYPZFTb2JPWegt2su";
  assert.throws(() => engine.withdraw(account, 1, "not-an-address"), /Solana address/);
  assert.throws(() => engine.withdraw(account, 1, account.wallet), /team wallet/);
  engine.withdraw(account, 1, ` ${elsewhere} `);
  assert.equal(engine.accountView(account).moves[0].to, elsewhere);

  // Sign out: this browser's token stops opening the account; the wallet still does.
  engine.dropToken(account, sw.token);
  assert.equal(engine.accountByToken(sw.token), null);
  assert.equal(engine.accountByToken(token), account);
});

function r_end(replay) {
  return replay.h1 + replay.h2 + replay.ht / replay.spm + 3;
}

test.after(() => store.flush());

test("live: when ESPN goes quiet mid-game the round is paused, nobody goes out and it's void", () => {
  const { createGame, tickGame, aliveIds } = engine._internal;
  const replay = makeReplay(match, 1, 10);
  const kickoff = Date.now() + 60_000;
  const g = createGame({ kind: "live", id: "live_stale", league: "eng.1", leagueName: "Premier League", espnId: "9", kickoff, teams: { home: { name: "Home" }, away: { name: "Away" } }, rates: { lh: 1.5, la: 1.2 }, oddsSource: "test", replay });
  const a = engine.register({ name: "Stale A" }).player;
  const b = engine.register({ name: "Stale B" }).player;
  for (const p of [a, b]) engine.joinGame(p, g.id);
  const at = (min) => kickoff + min * 1000;
  engine.answer(a, g.id, 1, "YES");
  engine.answer(b, g.id, 1, "YES");
  tickGame(g, replayState(replay, kickoff, at(1)), at(1)); // round 1 locks at kickoff, round 2 opens
  assert.equal(g.rounds[1].status, "open");

  g.freshAt = Date.now() - 120_000; // ESPN hasn't answered fresh for two minutes
  assert.throws(() => engine.answer(a, g.id, 2, "NO"), /paused/);
  assert.ok(g.rounds[1].paused);

  g.freshAt = Date.now(); // back again: the round still won't count
  assert.throws(() => engine.answer(b, g.id, 2, "NO"), /paused/);
  // Wall time runs a minute per step so settle delays (and the 10-minute feed wait) pass.
  for (let s = 2; s <= 40; s++) tickGame(g, replayState(replay, kickoff, at(s)), at(s) + s * 60_000);
  assert.equal(g.rounds[1].status, "resolved");
  assert.equal(g.rounds[1].result, "VOID");
  assert.ok(g.rounds[1].rolloverAtLock);
  // Both said YES in round 1, and round 2 didn't count: nobody scores for it, nobody is sent off.
  assert.equal(aliveIds(g).length, 2);
  assert.ok(g.rounds[1].void);
  assert.equal(g.entrants[a.id].points, g.entrants[b.id].points);
});
