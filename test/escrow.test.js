// Escrow games (POT_PROGRAM=on): the result the program is asked to lock adds up to the entries,
// and the settle step re-plans from what actually landed onchain.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "las-escrow-"));
process.env.DATA_FILE = path.join(dir, "las.json");
process.env.KEYS_DIR = path.join(dir, "keys");
process.env.CHAIN_OFF = "1";
process.env.HOUSE_AGENTS = "0";
process.env.POT_PROGRAM = "on";

const { resolveQuestion } = await import("../src/questions.js");
const { makeReplay, replayState } = await import("../src/practice.js");
const engine = await import("../src/engine.js");
const chain = await import("../src/chain.js");

const match = { home: { score: 1 }, away: { score: 0 }, events: [{ kind: "goal", side: "home", minute: 20, extra: 0 }] };

test("a finished escrow game asks the program for 65/35 after a 10% fee", () => {
  const { createGame, tickGame } = engine._internal;
  const replay = makeReplay(match, 1, 10);
  const kickoff = Date.now() + 60_000;
  const g = createGame({ kind: "practice", id: "esc_test", league: "eng.1", leagueName: "Mystery", espnId: "1", kickoff, teams: { home: { name: "Home" }, away: { name: "Away" } }, secretTeams: { home: { name: "A" }, away: { name: "B" } }, rates: { lh: 1.5, la: 1.2 }, oddsSource: "test", replay });
  assert.equal(g.escrow, true);
  assert.equal(chain.opsFor((o) => o.id === g.vaultOp)[0].kind, "pot_open");
  const [a, b, c] = ["Right", "Wrong", "Half"].map((name) => engine.register({ name }).player);
  for (const p of [a, b, c]) engine.joinGame(p, g.id);
  assert.ok([a, b, c].every((p) => chain.opsFor((o) => o.id === g.entrants[p.id].entryOp)[0].kind === "pot_entry"));

  // a always right, b always wrong, c right in round 1 only.
  const truth = (n) => resolveQuestion(g.rounds[n - 1].question, match);
  const flip = (v) => (v === "YES" ? "NO" : "YES");
  const end = replay.h1 + replay.h2 + replay.ht / replay.spm + 3;
  for (let s = 1; s <= end; s += 0.5) {
    const open = g.rounds.find((r) => r.status === "open");
    if (open && !open.answers[a.id]) {
      engine.answer(a, g.id, open.n, truth(open.n));
      engine.answer(b, g.id, open.n, flip(truth(open.n)));
      engine.answer(c, g.id, open.n, open.n === 1 ? truth(1) : flip(truth(open.n)));
    }
    tickGame(g, replayState(replay, kickoff, kickoff + s * 1000), kickoff + s * 1000 + 5000);
  }
  assert.equal(g.status, "finished");
  const settle = chain.opsFor((o) => o.kind === "pot_settle" && o.ref.gameId === g.id)[0];
  assert.deepEqual(settle.ref.awards, [{ playerId: a.id, micro: 1_755_000 }, { playerId: c.id, micro: 945_000 }]);
  assert.equal(settle.ref.fee, 300_000);
  assert.ok(chain.opsFor((o) => o.kind === "pot_claim" && o.ref.gameId === g.id).length);
  assert.ok(chain.opsFor((o) => o.kind === "pot_close" && o.ref.gameId === g.id).length);
});

test("settle re-plans from the entries that landed onchain", () => {
  const { escrowPlan } = chain._internal;
  const [a, b, c] = ["One", "Two", "Three"].map((name) => engine.register({ name }).player);
  const ticket = (p) => ({ player: new chain.PublicKey(p.wallet), prize: 0n });
  const game = { final: [{ playerId: a.id, rank: 1 }, { playerId: b.id, rank: 2 }, { playerId: c.id, rank: 3 }] };
  const ref = { awards: [{ playerId: a.id, micro: 1_755_000 }, { playerId: b.id, micro: 945_000 }], fee: 300_000 };
  const state = (n) => ({ entry: 1_000_000n, entrants: n });
  const show = (plan) => plan && [plan.awards.map((x) => [x.ticket.player.toBase58(), Number(x.micro)]), Number(plan.fee)];

  // Everything landed: the game's own plan.
  const all = [ticket(a), ticket(b), ticket(c)];
  assert.deepEqual(show(escrowPlan(ref, game, all, state(3), 3_000_000n)), [[[a.wallet, 1_755_000], [b.wallet, 945_000]], 300_000]);
  // Tokens sent straight to the vault change nothing: the split is the entries (close_pot sweeps the rest).
  assert.deepEqual(show(escrowPlan(ref, game, all, state(3), 3_000_007n)), [[[a.wallet, 1_755_000], [b.wallet, 945_000]], 300_000]);
  // A ticket list cut short by the RPC would drop a winner: refuse and try again.
  assert.throws(() => escrowPlan(ref, game, [ticket(a), ticket(b)], state(3), 3_000_000n), /read 2 tickets but the pot has 3 entrants/);
  // b's entry never landed: c moves up to 2nd of the two entries the program holds.
  assert.deepEqual(show(escrowPlan(ref, game, [ticket(a), ticket(c)], state(2), 2_000_000n)), [[[a.wallet, 1_170_000], [c.wallet, 630_000]], 200_000]);
  // Only one entry landed: nobody to play against, refund it.
  assert.equal(escrowPlan(ref, game, [ticket(c)], state(1), 1_000_000n), null);
});
