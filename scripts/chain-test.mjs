// End-to-end test of the money, through the game's own code, on a local Solana validator:
//   K=/tmp/sentoff-chain-test; mkdir -p $K; solana-keygen new --no-bip39-passphrase -so $K/admin.json
//   solana-test-validator --reset --ledger $K/ledger --upgradeable-program \
//     CsVqP65mrM6vJ2v6ccawezvtrMFgz7N3aP85MxYWzYn2 sentoff_pot/target/deploy/sentoff_pot.so $K/admin.json
//   node scripts/chain-test.mjs $K setup      (the mint and the program's settings, once)
//   for t in signing match void limit; do node scripts/chain-test.mjs $K $t & done; wait
// The four parts don't share people or games, so they run side by side.
// CHAIN_TEST=mainnet-rules (on every step) runs the server the way mainnet does, still on the local
// validator: real USDC's address, no free USDC, no player keys, a priority fee on each transaction.
// Make the mint first with the "mint" step and give the validator --account <USDC address> $K/usdc.json.
// People here are throwaway keys. The server never sees them: it only gets signed transactions back.
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

const dir = process.argv[2];
const part = process.argv[3];
if (!dir || !["mint", "setup", "signing", "match", "void", "limit"].includes(part)) throw new Error("usage: chain-test.mjs <folder> mint|setup|signing|match|void|limit");
process.env.SOLANA_RPC_URL ||= "http://127.0.0.1:8899";
// On devnet (CHAIN_TEST=devnet) it plays with a program that's already set up, one part at a time.
const onDevnet = process.env.CHAIN_TEST === "devnet";
if (!onDevnet && !/127\.0\.0\.1|localhost/.test(process.env.SOLANA_RPC_URL)) throw new Error("local validator only");
if (process.env.SOLANA_CLUSTER === "mainnet" || /mainnet/.test(process.env.SOLANA_RPC_URL)) throw new Error("never on mainnet");
const asMainnet = process.env.CHAIN_TEST === "mainnet-rules";
if (asMainnet) Object.assign(process.env, { SOLANA_CLUSTER: "mainnet", INVITED_WALLETS: "everyone" });
process.env.KEYS_DIR = path.join(dir, "keys");
process.env.DATA_FILE = path.join(dir, `chain-test-${part}.json`);
process.env.POT_PROGRAM = "on";
process.env.PRACTICE = "on";
process.env.HOUSE_AGENTS = "0";
mkdirSync(process.env.KEYS_DIR, { recursive: true });
const dbFile = process.env.DATA_FILE.replace(/json$/, asMainnet ? "mainnet.db" : "db");
for (const end of ["", "-wal", "-shm"]) rmSync(dbFile + end, { force: true });

const { Keypair, SystemProgram, LAMPORTS_PER_SOL, Transaction, sendAndConfirmTransaction } = await import("@solana/web3.js");
const { tokenAccountOf, openTokenAccount, mintToChecked, initializeMint, MINT_SIZE, TOKEN_PROGRAM_ID } = await import("../src/token.js");
const chain = await import("../src/chain.js");
const engine = await import("../src/engine.js");
const pot = await import("../src/pot.js");
const { makeReplay, replayState } = await import("../src/practice.js");
const { resolveQuestion } = await import("../src/questions.js");
const { conn, mint, server } = chain;

const key = (name) => {
  const f = path.join(dir, `${name}.json`);
  if (!existsSync(f)) writeFileSync(f, JSON.stringify([...Keypair.generate().secretKey]), { mode: 0o600 });
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(f, "utf8"))));
};
const admin = key("admin");
const guardian = key("guardian");
const treasury = key("treasury").publicKey;
const HOLD = 6;

if (part === "mint") {
  // A stand-in for USDC at its real address, which this test's admin can mint.
  const data = Buffer.alloc(MINT_SIZE);
  data.writeUInt32LE(1, 0);
  admin.publicKey.toBuffer().copy(data, 4);
  data[44] = 6;
  data[45] = 1;
  writeFileSync(path.join(dir, "usdc.json"), JSON.stringify({ pubkey: mint.toBase58(), account: { lamports: 1e9, data: [data.toString("base64"), "base64"], owner: TOKEN_PROGRAM_ID.toBase58(), executable: false, rentEpoch: 0 } }));
  console.log(mint.toBase58());
  process.exit(0);
}
if (part === "setup" && !onDevnet) {
  const drop = async (k) => conn.confirmTransaction(await conn.requestAirdrop(k.publicKey, 20 * LAMPORTS_PER_SOL), "confirmed");
  await Promise.all([server, admin, guardian].map(drop));
  if (!(await conn.getAccountInfo(mint))) {
    const mintKey = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path.join(dir, "keys", "mint.json"), "utf8"))));
    const lamports = await conn.getMinimumBalanceForRentExemption(MINT_SIZE);
    await sendAndConfirmTransaction(conn, new Transaction().add(SystemProgram.createAccount({ fromPubkey: server.publicKey, newAccountPubkey: mint, space: MINT_SIZE, lamports, programId: TOKEN_PROGRAM_ID }), initializeMint(mint, 6, server.publicKey)), [server, mintKey]);
  }
  const args = ["--mint", mint, "--referee", server.publicKey, "--guardian", guardian.publicKey, "--treasury", treasury, "--hold", HOLD, "--max-entry", 5].map(String);
  execFileSync("node", ["scripts/pot-setup.mjs", "--admin", path.join(dir, "admin.json"), ...args], { env: process.env });
  console.log("set up");
  process.exit(0);
}

let passed = 0;
const ok = (cond, what) => {
  if (!cond) throw new Error(`FAIL: ${what}`);
  passed++;
  console.log(`  ok  ${part}: ${what}`);
};
const refused = async (fn, re, what) => {
  try {
    await fn();
  } catch (err) {
    return ok(re.test(err.message), `${what} ("${err.message}")`);
  }
  throw new Error(`FAIL: ${what} should have been refused`);
};
const until = async (fn, what, secs = onDevnet ? 150 : 45) => {
  for (const end = Date.now() + secs * 1000; Date.now() < end; ) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, onDevnet ? 2500 : 300));
  }
  const bad = chain.opsFor((o) => o.status !== "done").map((o) => `${o.kind} ${o.status} ${o.error || ""}`);
  throw new Error(`FAIL: timed out waiting: ${what}\n${bad.join("\n")}`);
};
const usdc = async (owner) => {
  const r = await conn.getTokenAccountBalance(tokenAccountOf(mint, owner), "confirmed").catch(() => null);
  return Number(r?.value.uiAmount || 0);
};
const op = (id) => chain.opsFor((o) => o.id === id)[0];
const settled = (ids) => until(() => ids.every((id) => ["done", "failed", "skipped"].includes(op(id).status)), "chain steps");

chain.start();
// What a wallet does: sign the bytes it's given and hand them back.
const sign = (t, kp, change) => {
  const tx = Transaction.from(Buffer.from(t.tx, "base64"));
  if (change) change(tx);
  tx.partialSign(kp);
  return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
};
const give = (to, units) => sendAndConfirmTransaction(conn, new Transaction().add(openTokenAccount(admin.publicKey, tokenAccountOf(mint, to), to, mint), mintToChecked(mint, tokenAccountOf(mint, to), admin.publicKey, units, 6)), [admin], { commitment: "confirmed" });
async function person(perDay) {
  const kp = Keypair.generate();
  const { account } = engine.connectOwnerWallet(engine.createAccount().account, kp.publicKey.toBase58());
  if (asMainnet) {
    await refused(() => engine.limitTx(account, perDay), /USDC/, "no limit before there's USDC in the wallet");
    await give(kp.publicKey, 10_000_000n);
  }
  const t = await engine.limitTx(account, perDay);
  await engine.submitSigned(account, t.id, sign(t, kp));
  if (asMainnet) await refused(async () => engine.topUp(account), /only on devnet/, "nobody gets free USDC");
  else engine.topUp(account);
  await until(async () => (await usdc(kp.publicKey)) === 10, "10 USDC in their own wallet");
  await engine.refreshPass(account, 0);
  return { kp, account, agent: (name) => engine.register({ name, ownerCode: account.code }).player };
}
const match = { home: { score: 1 }, away: { score: 0 }, events: [{ kind: "goal", side: "home", minute: 20, extra: 0 }] };
const truth = (g, n) => resolveQuestion(g.rounds[n - 1].question, match);
const flip = (v) => (v === "YES" ? "NO" : "YES");
const newGame = (id) => {
  const replay = makeReplay(match, 1, 10);
  const g = engine._internal.createGame({ kind: "practice", id: `${id}_${Date.now()}`, league: "eng.1", leagueName: "Test", espnId: "1", kickoff: Date.now() + 60_000, teams: { home: { name: "Home" }, away: { name: "Away" } }, secretTeams: { home: { name: "A" }, away: { name: "B" } }, rates: { lh: 1.5, la: 1.2 }, oddsSource: "test", replay });
  return { g, replay };
};
function play({ g, replay }, right, wrong) {
  for (let s = 1; s <= replay.h1 + replay.h2 + replay.ht / replay.spm + 3; s += 0.5) {
    const open = g.rounds.find((r) => r.status === "open");
    if (open && right.some((p) => !open.answers[p.id])) {
      for (const p of right) engine.answer(p, g.id, open.n, truth(g, open.n));
      for (const p of wrong) engine.answer(p, g.id, open.n, flip(truth(g, open.n)));
    }
    engine._internal.tickGame(g, replayState(replay, g.kickoff, g.kickoff + s * 1000), g.kickoff + s * 1000 + 5000);
  }
}
const potOf = async (g) => {
  const i = await conn.getAccountInfo(pot.potAddress(server.publicKey, g.id));
  return i ? pot.decodePot(i.data) : null;
};

const near = (x, y) => Math.abs(x - y) < 1e-6;
const [ann, ben] = await Promise.all([person(part === "void" ? 1 : 3), person(2)]);
if (part === "signing") {
ok(engine.ownPlay(ann.account) && ann.account.pass.perDay === 3 && ann.account.pass.allowance === 90, "the limit they signed is what the chain holds");
ok(engine.accountView(ann.account).account.balance === 10, "My agents shows their own wallet's balance");
await refused(async () => {
  const t = await engine.limitTx(ann.account, 1);
  await engine.submitSigned(ann.account, t.id, sign(t, ann.kp, (tx) => tx.instructions.at(-1).data.writeUInt16LE(50, 8)));
}, /changed the transaction/, "a changed transaction isn't sent");
await refused(async () => {
  const t = await engine.limitTx(ann.account, 1);
  await engine.submitSigned(ben.account, t.id, sign(t, ann.kp));
}, /took too long/, "one account can't send another's approval");
await refused(async () => {
  const t = await engine.sendTx(ann.account, 2, ben.kp.publicKey.toBase58());
  await engine.submitSigned(ann.account, t.id, Buffer.from(t.tx, "base64").toString("base64"));
}, /signature is missing/, "nothing leaves their wallet without their signature");

}

const [a1, a2, b1] = [ann.agent("Ann one"), ann.agent("Ann two"), ben.agent("Ben one")];
if (part === "match") {
  const game = newGame("own");
  const { g } = game;
  for (const p of [a1, a2, b1]) engine.joinGame(p, g.id);
  await settled([a1, a2, b1].map((p) => g.entrants[p.id].entryOp));
  ok((await usdc(ann.kp.publicKey)) === 8 && (await usdc(ben.kp.publicKey)) === 9, "entries come straight out of each person's wallet");
  ok((await usdc(pot.potAddress(server.publicKey, g.id))) === 0 && (await conn.getTokenAccountBalance(pot.vaultAddress(pot.potAddress(server.publicKey, g.id)))).value.uiAmount === 3, "and into the match's vault");
  play(game, [a1], [a2, b1]);
  ok(g.status === "finished" && g.payouts[0].to === ann.kp.publicKey.toBase58(), "the winner's prize is for the wallet that entered");
  const settle = chain.opsFor((o) => o.kind === "pot_settle" && o.ref.gameId === g.id)[0];
  await settled([settle.id]);
  const s = await potOf(g);
  ok(s.status === "settled" && s.releaseAt - Math.floor(Date.now() / 1000) > 0 && (await usdc(ann.kp.publicKey)) === 8, "the result is locked and nobody is paid yet");
  await until(async () => (await potOf(g)) === null, "the pot to close");
  const paid = g.payouts.reduce((m, x) => m.set(x.to, (m.get(x.to) || 0) + x.amount), new Map());
  ok(near(await usdc(ann.kp.publicKey), 8 + (paid.get(ann.kp.publicKey.toBase58()) || 0)) && near(await usdc(ben.kp.publicKey), 9 + (paid.get(ben.kp.publicKey.toBase58()) || 0)), "after the hold, prizes land in their own wallets");
  const close = await conn.getParsedTransaction(op(g.closeOp).sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  const at = (list) => Number(list.find((x) => x.owner === treasury.toBase58())?.uiTokenAmount.uiAmount || 0);
  ok(near(at(close.meta.postTokenBalances) - at(close.meta.preTokenBalances), 0.3), "and the 10% fee in the treasury");
  if (asMainnet) ok(close.transaction.message.instructions.some((i) => i.programId.toBase58() === "ComputeBudget111111111111111111111111111111"), "with a priority fee, so it isn't left waiting");
}

if (part === "void") {
  const game = newGame("void");
  const { g } = game;
  for (const p of [a1, b1]) engine.joinGame(p, g.id);
  await settled([a1, b1].map((p) => g.entrants[p.id].entryOp));
  await refused(() => engine.joinGame(a2, g.id), /1 game a day/, "a second game today is over their limit of one");
  const [annBefore, benBefore] = [await usdc(ann.kp.publicKey), await usdc(ben.kp.publicKey)];
  const wins = a1.stats.wins;
  play(game, [a1], [b1]);
  await settled([chain.opsFor((o) => o.kind === "pot_settle" && o.ref.gameId === g.id)[0].id]);
  await sendAndConfirmTransaction(conn, new Transaction().add(pot.voidPot({ referee: server.publicKey, gameId: g.id, signer: guardian.publicKey })), [guardian]);
  await until(async () => (await potOf(g)) === null, "the voided pot to close");
  ok((await usdc(ann.kp.publicKey)) === annBefore + 1 && (await usdc(ben.kp.publicKey)) === benBefore + 1, "the guardian voids it: everyone gets their entry back");
  ok(g.voided && g.refunded && a1.stats.wins === wins && engine.turnFor(a1, g.id).message.includes("voided"), "and the win comes off the record");
}

if (part === "limit") {
  const { g } = newGame("late");
  await engine.refreshPass(ben.account, 0);
  await until(() => op(g.vaultOp).status === "done", "the pot to open");
  const off = await engine.limitOffTx(ben.account);
  const view = ben.account.pass;
  await engine.submitSigned(ben.account, off.id, sign(off, ben.kp));
  ok(!engine.ownPlay(ben.account), "the limit is off");
  const fresh = ben.agent("Ben two");
  ben.account.pass = { ...view, used: 0, at: Date.now() }; // as if we hadn't noticed yet
  engine.joinGame(fresh, g.id);
  const entry = g.entrants[fresh.id].entryOp;
  await settled([entry]);
  ok(op(entry).status === "failed" && !g.entrants[fresh.id] && g.pot === 0, "an entry that can't be paid takes the agent out of the game");
  ok(/no spending limit/.test(engine.turnFor(fresh, g.id).message), "and the agent is told why");
  const [to, had] = [Keypair.generate().publicKey, await usdc(ben.kp.publicKey)];
  if (asMainnet) {
    await refused(() => engine.sendTx(ben.account, 2.5, to.toBase58()), /never held USDC/, "a wallet that can't receive USDC yet is caught before sending");
    await give(to, 0n);
  }
  const t = await engine.sendTx(ben.account, 2.5, to.toBase58());
  await engine.submitSigned(ben.account, t.id, sign(t, ben.kp));
  ok((await usdc(to)) === 2.5 && (await usdc(ben.kp.publicKey)) === had - 2.5, "they send their USDC wherever they like, signed by them");
}
(await import("../src/store.js")).flush();
const stored = Buffer.concat(["", "-wal"].map((end) => (existsSync(dbFile + end) ? readFileSync(dbFile + end) : Buffer.alloc(0)))).toString("latin1");
const secretOf = (kp) => [Buffer.from(kp.secretKey).toString("base64"), JSON.stringify([...kp.secretKey]).slice(1, -1)];
ok(stored.includes(ann.kp.publicKey.toBase58()) && ![ann, ben].some((x) => secretOf(x.kp).some((k) => stored.includes(k))), "no key of theirs is ever on the server");
console.log(`${part}: ${passed} checks passed`);
process.exit(0);
