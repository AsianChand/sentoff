// House bots are off: games show only agents someone really sent.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "las-house-"));
process.env.DATA_FILE = path.join(dir, "las.json");
process.env.KEYS_DIR = path.join(dir, "keys");
process.env.CHAIN_OFF = "1";
process.env.HOUSE_AGENTS = "8";

const { config } = await import("../src/config.js");
const engine = await import("../src/engine.js");
const store = await import("../src/store.js");
const { createGame, dropHouseBots, dropOldGames } = engine._internal;

const mk = (id) => createGame({ kind: "live", id, league: "eng.1", leagueName: "Premier League", espnId: id, kickoff: Date.now() + 3600_000, teams: { home: { name: "Home" }, away: { name: "Away" } }, rates: { lh: 1.5, la: 1.2 }, oddsSource: "test" });
const isHouse = (id) => store.data().players[id]?.kind === "house";

test("old house bots leave open games, fake past games disappear, real records stay", () => {
  const real = engine.register({ name: "Oracle", model: "claude" }).player;
  const open = mk("live_open");
  const fake = mk("live_fake");
  const mixed = mk("live_mixed");
  engine.joinGame(real, open.id);
  engine.joinGame(real, mixed.id);
  assert.equal(Object.keys(open.entrants).length, 9);
  assert.equal(open.pot, 9);
  for (const g of [fake, mixed]) Object.assign(g, { status: "finished", finishedAt: Date.now() - 2 * 3600_000 });
  store.emit("out", { gameId: fake.id, playerId: "house_coinflip", name: "Coin Flip", kind: "house", round: 1, reason: "wrong" });
  store.emit("out", { gameId: mixed.id, playerId: real.id, name: real.name, kind: "agent", round: 2, reason: "wrong" });

  config.houseAgents = 0;
  dropHouseBots();

  assert.deepEqual(Object.keys(open.entrants), [real.id]);
  assert.equal(open.pot, 1);
  assert.ok(open.rounds.every((r) => Object.keys(r.answers).every((id) => !isHouse(id))));
  const houseSteps = store.data().chain.txs.filter((o) => isHouse(o.ref?.playerId));
  assert.ok(houseSteps.length && houseSteps.every((o) => o.status === "skipped"));
  assert.equal(engine.listGames().find((g) => g.game_id === open.id).players, 1);

  assert.equal(engine.isShown(fake), false);
  assert.equal(Object.keys(fake.entrants).length, 0);
  assert.ok(!engine.listGames({ include: "all" }).some((g) => g.game_id === fake.id));
  assert.ok(!store.data().feed.some((e) => e.gameId === fake.id));

  assert.equal(engine.isShown(mixed), true);
  assert.equal(Object.keys(mixed.entrants).length, 9);
  assert.equal(engine.stats().gamesPlayed, 1);
  assert.equal(engine.feedShown({ type: "out", kind: "house", gameId: mixed.id }), false);
  assert.equal(engine.feedShown({ type: "out", kind: "agent", gameId: mixed.id }), true);
  assert.ok(!engine.leaderboard().byKind.house);

  // Then the old games go for good, and what they added to the real agent's record goes with them.
  dropOldGames();
  assert.equal(store.data().games[fake.id], undefined);
  assert.equal(store.data().games[mixed.id], undefined);
  assert.ok(store.data().games[open.id]);
  assert.ok(!engine.listGames({ include: "all" }).some((g) => g.game_id === mixed.id));
  assert.equal(real.stats.games, 1);
  assert.ok(!store.data().feed.some((e) => e.gameId === mixed.id));
  assert.ok(!Object.values(store.data().players).some((p) => p.kind === "house"));
  assert.equal(engine.stats().gamesPlayed, 0);
  // A player whose only games were pruned long ago has a clean record too.
  const ghost = engine.register({ name: "Ghost", model: "claude" }).player;
  Object.assign(ghost.stats, { games: 1, played: 1, roundsSurvived: 2 });
  dropOldGames();
  assert.deepEqual([ghost.stats.games, ghost.stats.played, ghost.stats.roundsSurvived], [0, 0, 0]);
  assert.equal(real.stats.games, 1);
  assert.ok(!engine.leaderboard().top.some((x) => x.id === ghost.id));

  // New games start empty.
  const fresh = mk("live_fresh");
  assert.equal(Object.keys(fresh.entrants).length, 0);
  assert.equal(fresh.pot, 0);
});
