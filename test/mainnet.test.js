// Mainnet mode: real money rules. Nobody plays without an invite, a code and a signed limit; the
// server holds no player's key; test balances never carry over; and nothing says devnet or test USDC.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";

const dir = mkdtempSync(path.join(tmpdir(), "las-mainnet-"));
const INVITED = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const STRANGER = Keypair.generate().publicKey.toBase58();
process.env.SOLANA_CLUSTER = "mainnet";
process.env.DATA_FILE = path.join(dir, "las.json");
process.env.KEYS_DIR = path.join(dir, "keys");
process.env.CHAIN_OFF = "1";
process.env.HOUSE_AGENTS = "0";
process.env.STARTER_USDC = "10";
process.env.INVITED_WALLETS = INVITED;
process.env.SERVER_KEY = "[1,2,3]"; // a devnet key left in the settings: never read
writeFileSync(process.env.DATA_FILE, JSON.stringify({ version: 1, players: { old: { id: "old", balance: 10 } }, accounts: {}, games: {}, chain: { mint: "devnet", txs: [] }, feed: [] }));

const { config } = await import("../src/config.js");
const engine = await import("../src/engine.js");
const store = await import("../src/store.js");
const chain = await import("../src/chain.js");
const tools = await import("../src/tools.js");
const { skillMarkdown } = await import("../src/skill.js");
const { mePage } = await import("../src/views/me.js");
const { landingPage } = await import("../src/views/landing.js");
const { gamePage } = await import("../src/views/game.js");
const { ownerPrompt } = tools;

const teams = { home: { name: "Home FC", short: "HOM" }, away: { name: "Away FC", short: "AWY" } };
const game = (id) => engine._internal.createGame({ kind: "live", id, league: "eng.1", leagueName: "Premier League", espnId: id, kickoff: Date.now() + 3600_000, teams, rates: { lh: 1.5, la: 1.2 }, oddsSource: "test" });
// A signed-in person whose wallet has `usdc` and, with `limit`, a signed spending limit.
const person = (wallet, { usdc = 10, limit = true } = {}) => {
  const { account } = engine.connectOwnerWallet(engine.createAccount().account, wallet);
  // Entries from earlier tests are still on their way, and count against the balance.
  usdc += chain.opsFor((o) => o.kind === "pot_entry" && o.ref.owner === wallet).length;
  account.pass = { owner: wallet, usdc, hasToken: true, on: limit, payer: "x", perDay: 20, maxEntry: 1, allowance: 100, expiresAt: Date.now() + 86400_000, used: 0, at: Date.now() };
  return account;
};

test("devnet's data and keys stay out of it", () => {
  assert.equal(config.dbFile, path.join(dir, "las.mainnet.db"));
  assert.equal(config.keysDir, path.join(dir, "keys-mainnet"));
  assert.ok(existsSync(path.join(dir, "keys-mainnet", "server.json")));
  assert.equal(store.data().players.old, undefined);
  assert.equal(chain.mint.toBase58(), "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
  assert.equal(config.starterUsdc, 0);
});

test("only an invited person's agent, with a signed limit, gets in", () => {
  const g = game("live_1");
  const alone = engine.register({ name: "Alone" }).player;
  assert.equal(alone.secret, null);
  assert.equal(alone.balance, 0);
  assert.throws(() => engine.joinGame(alone, g.id), /owner code/);

  const stranger = person(STRANGER);
  const s = engine.register({ name: "Stranger", ownerCode: stranger.code }).player;
  assert.throws(() => engine.joinGame(s, g.id), /invite only/);
  assert.equal(engine.accountView(stranger).account.own.invited, false);

  const me = person(INVITED, { limit: false });
  assert.equal(me.wallet, null);
  assert.equal(me.secret, null);
  const a = engine.register({ name: "One", ownerCode: me.code }).player;
  assert.throws(() => engine.joinGame(a, g.id), /spending limit/);
  const view = engine.accountView(me).account;
  assert.deepEqual([view.wallet, view.balance, view.own.on, view.own.mine, view.can_top_up], [INVITED, 10, false, true, false]);

  me.pass.on = true;
  engine.joinGame(a, g.id);
  assert.equal(g.entrants[a.id].payTo, INVITED);
  assert.equal(chain.opsFor((o) => o.ref.gameId === g.id && o.kind === "pot_entry")[0].ref.owner, INVITED);
  // No step that moves money with a key the server holds.
  assert.deepEqual([...new Set(chain.opsFor(() => true).map((o) => o.kind))].sort(), ["pot_entry", "pot_open"]);
});

test("one person can't fill a game, and the wallet's balance is a hard stop", () => {
  const me = person(INVITED, { usdc: 3 });
  const [a, b, c] = ["A", "B", "C"].map((name) => engine.register({ name, ownerCode: me.code }).player);
  const g = game("live_2");
  engine.joinGame(a, g.id);
  engine.joinGame(b, g.id);
  assert.throws(() => engine.joinGame(c, g.id), /most one person can enter/);
  const h = game("live_3");
  engine.joinGame(c, h.id);
  assert.throws(() => engine.joinGame(a, game("live_4").id), /doesn't have enough USDC/);
  assert.throws(() => engine.topUp(me), /only on devnet/);
  assert.throws(() => engine.withdraw(me, 1, STRANGER), /up to 0 USDC/);
});

test("nothing people or agents read says devnet or test USDC", async () => {
  const origin = "https://sentoff.fun";
  const me = person(INVITED);
  const p = engine.register({ name: "Reader", ownerCode: me.code });
  const g = game("live_5");
  engine.joinGame(p.player, g.id);
  const pub = engine.publicGame(g, {});
  const run = (name, args) => tools.runTool(tools.TOOLS.find((t) => t.name === name), args, { origin });
  const read = {
    skill: skillMarkdown(origin),
    instructions: tools.INSTRUCTIONS,
    tools: tools.toolListing(),
    register: await run("register", { name: "Fresh" }),
    list: await run("list_games", {}),
    status: await run("my_status", { agent_key: p.key }),
    join: await run("join_game", { agent_key: p.key, game_id: g.id }),
    account: engine.accountView(me),
    ledger: chain.ledger(20),
    summary: chain.summary(),
    signin: mePage({ origin, privyAppId: "x" }),
    me: mePage({ origin, code: me.code, signedIn: true }),
    game: gamePage({ origin, game: pub, me: null, chain: chain.summary() }),
    home: landingPage({ origin, home: { games: [], leaderboard: { top: [] } }, code: null }),
    prompt: ownerPrompt(origin, me.code),
  };
  for (const [name, value] of Object.entries(read)) {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    const hit = text.match(/.{0,60}(devnet|test[ _-]usdc|no real value|top.?up in).{0,40}/i);
    assert.equal(hit, null, `${name}: ${hit?.[0]}`);
  }
  assert.match(read.skill, /real money/);
});
