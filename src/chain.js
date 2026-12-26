// Solana side. Each game's entries sit in escrow in the sentoff_pot program (POT_PROGRAM=on; older
// games use a pot wallet instead). Signed-in people's agents enter straight from their own wallet,
// inside the spending limit (pass) they signed; the server never holds that wallet's key. On devnet,
// players without a pass still get a wallet of test USDC. Entries, answer locks, results and payouts
// are real transactions.
// Work goes through a persistent queue so the game never waits on the chain.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, LAMPORTS_PER_SOL, SystemProgram, ComputeBudgetProgram, sendAndConfirmTransaction, sendAndConfirmRawTransaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, MINT_SIZE, tokenAccountOf, openTokenAccount, transferChecked, mintToChecked, closeAccount, initializeMint, decodeTokenAccount } from "./token.js";
import { config } from "./config.js";
import * as store from "./store.js";
import * as pot from "./pot.js";
import { splitPrize } from "./prize.js";

const MEMO = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const DECIMALS = 6;
const units = (usdc) => BigInt(Math.round(usdc * 10 ** DECIMALS));

export { PublicKey };
export const escrowOn = config.potProgram;
export const POT_PROGRAM_ID = pot.POT_PROGRAM_ID;
export const conn = new Connection(config.rpcUrl, "confirmed");
const NET = config.mainnet ? "" : "?cluster=devnet";
export const explorerTx = (sig) => `https://solscan.io/tx/${sig}${NET}`;
export const explorerAccount = (addr) => `https://solscan.io/account/${addr}${NET}`;

function loadKey(file) {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(file, "utf8"))));
}
// Keys come from SERVER_KEY / MINT_KEY (a JSON byte array) when set, else from files in KEYS_DIR.
// On mainnet only the file counts: the server makes its own key the first time it starts there and
// the key never leaves it, so a devnet key left in the settings can't end up running real games.
function keyFile(name) {
  const fromEnv = config.mainnet ? null : process.env[`${name.toUpperCase()}_KEY`];
  if (fromEnv) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fromEnv)));
  mkdirSync(config.keysDir, { recursive: true });
  const file = path.join(config.keysDir, `${name}.json`);
  if (!existsSync(file)) writeFileSync(file, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 });
  return loadKey(file);
}

export const server = keyFile("server");
// Real USDC on mainnet; on devnet, a test token only this server can mint.
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const mintKey = config.mainnet ? null : keyFile("mint");
export const mint = config.mainnet ? new PublicKey(USDC) : mintKey.publicKey;

export const newWallet = () => {
  const k = Keypair.generate();
  return { wallet: k.publicKey.toBase58(), secret: Buffer.from(k.secretKey).toString("base64") };
};
const fromSecret = (b64) => Keypair.fromSecretKey(Buffer.from(b64, "base64"));
const ata = (owner) => tokenAccountOf(mint, new PublicKey(owner));
const memoIx = (text) => new TransactionInstruction({ keys: [{ pubkey: server.publicKey, isSigner: true, isWritable: false }], programId: MEMO, data: Buffer.from(text, "utf8") });

// On mainnet every transaction carries a small priority fee.
const tip = config.priorityFee ? [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: config.priorityFee })] : [];
const sendNow = (tx, signers) => {
  tx.instructions.unshift(...tip);
  return sendAndConfirmTransaction(conn, tx, signers);
};

// ---- Status shown on the pages ----
export const status = { sol: null, ready: false, lastError: null, checkedAt: 0, airdropAt: 0, faucetClosed: false };
const MIN_SOL = 0.002; // below this, ops wait instead of spamming the RPC

async function refreshBalance() {
  try {
    status.sol = (await conn.getBalance(server.publicKey)) / LAMPORTS_PER_SOL;
    status.checkedAt = Date.now();
  } catch (err) {
    status.lastError = `RPC: ${err.message}`;
  }
  // Public airdrops are rate-limited; try now and then, never in a loop.
  if (!config.mainnet && !status.faucetClosed && status.sol !== null && status.sol < 0.3 && Date.now() - status.airdropAt > 15 * 60_000) {
    status.airdropAt = Date.now();
    try {
      const sig = await conn.requestAirdrop(server.publicKey, LAMPORTS_PER_SOL);
      await conn.confirmTransaction(sig, "confirmed");
      status.sol = (await conn.getBalance(server.publicKey)) / LAMPORTS_PER_SOL;
      console.log("[sentoff] devnet airdrop ok");
    } catch (err) {
      // The public faucet said no: ask again in about an hour instead of giving up until a restart.
      if (/410|faucet|429/i.test(err.message)) status.airdropAt = Date.now() + 45 * 60_000;
      console.error(`[sentoff] devnet SOL is low (${status.sol}); onchain steps wait until ${server.publicKey.toBase58()} is funded`);
      console.warn(`[sentoff] devnet airdrop refused (${err.message.slice(0, 80)}). Fund ${server.publicKey.toBase58()} at faucet.solana.com`);
    }
  }
}

async function ensureMint() {
  const db = store.data();
  if (db.chain.mint === mint.toBase58() && status.ready) return true;
  const info = await conn.getAccountInfo(mint);
  if (!info) {
    if (config.mainnet) throw new Error("the RPC doesn't have the USDC mint: check SOLANA_RPC_URL");
    const lamports = await conn.getMinimumBalanceForRentExemption(MINT_SIZE);
    const tx = new Transaction().add(
      SystemProgram.createAccount({ fromPubkey: server.publicKey, newAccountPubkey: mint, space: MINT_SIZE, lamports, programId: TOKEN_PROGRAM_ID }),
      initializeMint(mint, DECIMALS, server.publicKey),
      memoIx("Sent Off test USDC (devnet only, no value)"),
    );
    const sig = await sendNow(tx, [server, mintKey]);
    console.log(`[sentoff] created test USDC mint ${mint.toBase58()} ${sig}`);
  }
  db.chain.mint = mint.toBase58();
  status.ready = true;
  store.save();
  return true;
}

// ---- Queue ----
// Each op: { id, kind, ref:{...}, status: pending|done|failed|skipped, sig, error, attempts, after? }
// after: an op id or a list of them; the op waits until none of them is pending.
export function enqueue(kind, ref, after = null) {
  const deps = [].concat(after || []).filter(Boolean);
  const op = { id: store.newId("tx", 6), kind, ref, status: "pending", attempts: 0, createdAt: Date.now(), after: deps.length > 1 ? deps : deps[0] || null };
  store.data().chain.txs.push(op);
  store.save();
  kick();
  return op.id;
}

const opById = (id) => store.data().chain.txs.find((o) => o.id === id);
// A dependency that failed or was skipped no longer blocks: escrow steps check the chain themselves.
const depsReady = (o) => [].concat(o.after || []).every((id) => {
  const dep = opById(id);
  return !dep || dep.status !== "pending";
});
export const opsFor = (pred) => store.data().chain.txs.filter(pred);

// ---- Escrow (sentoff_pot program) ----
const REF = () => server.publicKey;
const lastSig = async (addr) => (await conn.getSignaturesForAddress(addr, { limit: 1 }).catch(() => []))[0]?.signature || null;
async function potState(gameId) {
  const info = await conn.getAccountInfo(pot.potAddress(REF(), gameId));
  return info ? pot.decodePot(info.data) : null;
}
async function openTickets(gameId) {
  const potAddr = pot.potAddress(REF(), gameId);
  const list = await conn.getProgramAccounts(pot.POT_PROGRAM_ID, { filters: [{ dataSize: pot.TICKET_SIZE }, { memcmp: { offset: 8, bytes: potAddr.toBase58() } }] });
  return list.map((a) => pot.decodeTicket(a.account.data));
}


// The program's settings, read from the chain (kept a minute): the treasury the fee goes to.
let potConfigSeen = null;
export async function potConfig() {
  if (potConfigSeen && Date.now() - potConfigSeen.at < 60_000) return potConfigSeen;
  const info = await conn.getAccountInfo(pot.configAddress);
  if (!info) throw new Error("the prize program isn't set up yet (scripts/pot-setup.mjs)");
  return (potConfigSeen = { ...pot.decodeConfig(info.data), at: Date.now() });
}

// What someone's own wallet lets their agents spend, straight from the chain: the pass they signed,
// and their USDC. `allowance` is what's left of the total they approved, `used` today's games.
export async function readPass(owner) {
  const [passInfo, tokenInfo] = await conn.getMultipleAccountsInfo([pot.passAddress(owner), ata(owner)]);
  const t = tokenInfo?.owner.equals(TOKEN_PROGRAM_ID) ? decodeTokenAccount(tokenInfo.data) : null;
  const usdc = t ? Number(t.amount) / 10 ** DECIMALS : 0;
  if (!passInfo) return { owner, usdc, hasToken: !!t, on: false, at: Date.now() };
  const p = pot.decodePass(passInfo.data);
  const approved = t?.delegate?.equals(pot.passAddress(owner)) ? Number(t.delegatedAmount) / 10 ** DECIMALS : 0;
  const today = Math.floor(Date.now() / 86400_000);
  return { owner, usdc, hasToken: !!t, on: true, payer: p.payer, perDay: p.perDay, maxEntry: Number(p.maxEntry) / 10 ** DECIMALS, allowance: approved, expiresAt: p.expiresAt * 1000, used: p.day === today ? p.used : 0, at: Date.now() };
}

// A transaction for someone to sign in their own wallet. The server pays the network fee and signs
// its part first, so what comes back must be byte for byte what we made (sendSigned checks).
async function forOwner(owner, ixs) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: server.publicKey, blockhash, lastValidBlockHeight }).add(...tip, ...ixs);
  tx.partialSign(server);
  return { owner, message: tx.serializeMessage(), blockhash, lastValidBlockHeight, tx: tx.serialize({ requireAllSignatures: false }).toString("base64") };
}
const ataIx = (owner) => openTokenAccount(server.publicKey, ata(owner), new PublicKey(owner), mint);
// On mainnet we don't pay to open people's token accounts: the wallet needs USDC first.
export const passTx = (owner, { perDay, maxEntry, allowance, expiresAt }) =>
  forOwner(owner, [
    ...(config.mainnet ? [] : [ataIx(owner)]),
    pot.setPass({ owner, ownerToken: ata(owner), mint, payer: server.publicKey, perDay, maxEntry: units(maxEntry), allowance: units(allowance), expiresAt: Math.floor(expiresAt / 1000) }),
  ]);
export const closePassTx = (owner, payer) => forOwner(owner, [pot.closePass({ owner, ownerToken: ata(owner), payer })]);
export const sendTx = (owner, to, amount) =>
  forOwner(owner, [...(config.mainnet ? [] : [ataIx(to)]), transferChecked(ata(owner), mint, ata(to), new PublicKey(owner), units(amount), DECIMALS)]);
export const hasUsdcAccount = async (owner) => !!(await conn.getAccountInfo(ata(owner)));

export async function sendSigned(issued, signedB64) {
  let tx;
  try {
    tx = Transaction.from(Buffer.from(String(signedB64), "base64"));
  } catch {
    throw new Error("That isn't a signed transaction.");
  }
  if (!Buffer.from(tx.serializeMessage()).equals(Buffer.from(issued.message))) throw new Error("Your wallet changed the transaction, so it wasn't sent.");
  if (!tx.verifySignatures(true)) throw new Error("The signature is missing. Approve it in your wallet.");
  const { blockhash, lastValidBlockHeight } = issued;
  return sendAndConfirmRawTransaction(conn, tx.serialize(), { signature: b58(tx.signature), blockhash, lastValidBlockHeight }, { commitment: "confirmed" });
}

// What the engine does when the chain disagrees with it: an entry that can't go through, a result
// the guardian voided. Set by engine.js.
export const hooks = { entryFailed() {}, voided() {} };
// The entry can never land as it is (the pass ran out, the wallet is empty): no point in retrying.
class Refused extends Error {}
// Prizes are held until the pot's release time.
class NotYet extends Error {
  constructor(message, at) {
    super(message);
    this.at = at;
  }
}
const heldUntil = (state) => {
  if (state.status === "settled" && Date.now() < state.releaseAt * 1000 + 5000) throw new NotYet("prizes are held until the release time", state.releaseAt * 1000 + 6000);
};
// Why someone's own wallet can't cover an entry, or null.
export function passBlock(p, entry) {
  if (!p?.on) return "there's no spending limit set";
  if (p.expiresAt <= Date.now()) return "the spending limit has ended";
  if (entry > p.maxEntry) return `the limit is ${p.maxEntry} USDC a game`;
  if (p.used >= p.perDay) return p.perDay === 1 ? "the limit is 1 game a day, and today's is used" : `the limit is ${p.perDay} games a day, and today's are used`;
  if (p.allowance < entry) return "the total the limit allows is used up";
  if (p.usdc < entry) return "the wallet doesn't have enough USDC";
  return null;
}

// What the escrow pays at settle, in micro-USDC: the game's prize plan (ref.awards and ref.fee),
// checked against the chain. If an entry never landed onchain, the plan is worked out again with
// the same split (prize.js) on the entrants that did land and the entries the program holds.
// The prizes plus the fee add up to exactly the entries (the program checks it); tokens someone
// sent straight to the vault stay there and close_pot sweeps them.
// null: no prize to pay, so every entry is refunded instead.
function escrowPlan(ref, game, tickets, state, vault) {
  const wallet = (id) => store.data().players[id]?.wallet;
  const ticketOf = new Map(tickets.map((t) => [t.player.toBase58(), t]));
  const entries = state.entry * BigInt(state.entrants);
  if (vault < entries) throw new Error(`the vault holds ${vault} but the entries are ${entries}`);
  // A short ticket list (an RPC that cut it off) would leave a winner out of the split: try again.
  if (tickets.length !== Number(state.entrants)) throw new Error(`read ${tickets.length} tickets but the pot has ${state.entrants} entrants`);
  let fee = BigInt(ref.fee ?? 0);
  let awards = (ref.awards || []).map((a) => ({ ticket: ticketOf.get(wallet(a.playerId)), micro: BigInt(a.micro) }));
  const matches = ref.awards && awards.every((a) => a.ticket) && awards.reduce((sum, a) => sum + a.micro, fee) === entries;
  if (!matches) {
    const rows = (game.final || []).filter((r) => ticketOf.has(wallet(r.playerId))).map((r) => ({ id: r.playerId, rank: r.rank }));
    const plan = splitPrize(Number(entries), rows, config);
    fee = BigInt(plan.fee);
    awards = plan.pays.map((x) => ({ ticket: ticketOf.get(wallet(x.playerId)), micro: BigInt(x.micro) }));
  }
  if (!awards.length) return null;
  return { fee, awards };
}
export const _internal = { escrowPlan };
const claimIxs = (gameId, t) => [
  openTokenAccount(REF(), tokenAccountOf(mint, t.payout), t.payout, mint),
  pot.claim({ referee: REF(), mint, gameId, player: t.player, payoutToken: tokenAccountOf(mint, t.payout) }),
];
const sendAll = async (txs) => {
  let sig = null;
  for (const tx of txs) sig = await sendNow(tx, [server]);
  return sig;
};
const chunk = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

async function executeEscrow(op, game, player) {
  const gameId = game.id;
  const potAddr = pot.potAddress(REF(), gameId);
  switch (op.kind) {
    case "pot_open": {
      if (await conn.getAccountInfo(potAddr)) return lastSig(potAddr);
      const tx = new Transaction().add(pot.openPot({ referee: REF(), mint, gameId, entry: units(op.ref.entry), kickoff: Math.floor(game.kickoff / 1000) }));
      return sendNow(tx, [server]);
    }
    case "pot_entry": {
      if (op.ref.owner) {
        // From the human's own wallet: only the server signs, and the program checks their pass.
        const ticket = pot.ticketAddress(potAddr, player.wallet);
        if (await conn.getAccountInfo(ticket)) return lastSig(ticket);
        if (op.finalCheck) throw new Refused("the entry didn't go through");
        const why = passBlock(await readPass(op.ref.owner), op.ref.amount);
        if (why) throw new Refused(why);
        return sendNow(new Transaction().add(pot.enterWithPass({ referee: REF(), mint, gameId, agent: player.wallet, owner: op.ref.owner, ownerToken: ata(op.ref.owner) })), [server]);
      }
      const owner = fromSecret(player.secret);
      const ticket = pot.ticketAddress(potAddr, owner.publicKey);
      if (await conn.getAccountInfo(ticket)) return lastSig(ticket);
      const tx = new Transaction().add(pot.enter({ referee: REF(), mint, gameId, player: owner.publicKey, playerToken: ata(player.wallet), payout: new PublicKey(op.ref.payout) }));
      tx.feePayer = REF();
      return sendNow(tx, [server, owner]);
    }
    case "pot_settle": {
      const state = await potState(gameId);
      if (!state) throw new Error("pot not open onchain yet");
      if (state.status !== "open") return lastSig(potAddr);
      // Only entrants whose entry landed have a ticket to mark.
      const tickets = await openTickets(gameId);
      const vault = BigInt((await conn.getTokenAccountBalance(pot.vaultAddress(potAddr))).value.amount);
      const plan = escrowPlan(op.ref, game, tickets, state, vault);
      if (!plan) return sendNow(new Transaction().add(pot.cancel({ referee: REF(), gameId })), [server]);
      // Set each prize (and clear any left from an earlier try), then lock the result. The program
      // checks the prizes plus the fee add up to the entries and the fee is at most 10% of entries.
      const prizeOf = new Map(plan.awards.map((a) => [a.ticket.player.toBase58(), a.micro]));
      const due = (t) => prizeOf.get(t.player.toBase58()) ?? 0n;
      const marks = tickets.filter((t) => due(t) !== t.prize).map((t) => pot.markWinner({ referee: REF(), gameId, player: t.player, prize: due(t) }));
      const txs = chunk(marks, 8).map((part) => new Transaction().add(...part));
      txs.push(new Transaction().add(pot.settle({ referee: REF(), gameId, fee: plan.fee })));
      return sendAll(txs);
    }
    case "pot_cancel": {
      const state = await potState(gameId);
      if (!state) throw new Error("pot not open onchain yet");
      if (state.status !== "open") return lastSig(potAddr);
      return sendNow(new Transaction().add(pot.cancel({ referee: REF(), gameId })), [server]);
    }
    case "pot_claim": {
      const state = await potState(gameId);
      if (!state) return lastSig(potAddr); // already closed
      if (state.status === "open") throw new Error("pot has no result yet");
      heldUntil(state);
      // The guardian voided the result while the prizes were held: everyone gets their entry back.
      if (state.status === "refunding" && op.ref.payouts.some((x) => !x.refund)) {
        hooks.voided(game);
        op.ref.payouts = game.payouts;
      }
      const wallets = new Set(op.ref.payouts.map((x) => store.data().players[x.playerId]?.wallet).filter(Boolean));
      const due = (await openTickets(gameId)).filter((t) => wallets.has(t.player.toBase58()) && (state.status === "refunding" || t.won));
      if (!due.length) return lastSig(potAddr);
      return sendAll(chunk(due, 4).map((part) => new Transaction().add(...part.flatMap((t) => claimIxs(gameId, t)))));
    }
    case "pot_close": {
      const state = await potState(gameId);
      if (!state) return lastSig(potAddr);
      if (state.status === "open") throw new Error("pot has no result yet");
      heldUntil(state);
      // Pay anyone still owed, close losing tickets, send the fee to the treasury, then close the pot.
      const left = await openTickets(gameId);
      const owed = left.filter((t) => state.status === "refunding" || t.won);
      const losers = state.status === "settled" ? left.filter((t) => !t.won) : [];
      const txs = [
        ...chunk(owed, 4).map((part) => new Transaction().add(...part.flatMap((t) => claimIxs(gameId, t)))),
        ...chunk(losers, 10).map((part) => new Transaction().add(...part.map((t) => pot.closeTicket({ referee: REF(), gameId, player: t.player })))),
      ];
      const { treasury } = await potConfig();
      const treasuryToken = ata(treasury);
      const last = new Transaction().add(ataIx(treasury));
      if (state.fee > 0n) last.add(pot.takeFee({ referee: REF(), mint, gameId, treasuryToken }));
      txs.push(last.add(pot.closePot({ referee: REF(), mint, gameId, treasuryToken })));
      return sendAll(txs);
    }
    default:
      throw new Error(`unknown op ${op.kind}`);
  }
}

// Money that must move once (top-ups, allotments, withdrawals, the older pot-wallet entries and
// payouts). The signed transaction's signature is saved to disk before it goes out, so after a
// restart or a lost confirmation the next try checks that signature instead of paying again. It
// only builds a new transaction once the old one can no longer land (its blockhash expired).
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58(bytes) {
  let n = BigInt(`0x${Buffer.from(bytes).toString("hex")}`);
  let s = "";
  while (n > 0n) (s = B58[Number(n % 58n)] + s), (n /= 58n);
  for (const b of bytes) if (b === 0) s = `1${s}`; else break;
  return s;
}
class StillPending extends Error {}
async function sendOnce(op, tx, signers) {
  if (op.sent) {
    const [st] = (await conn.getSignatureStatuses([op.sent.sig], { searchTransactionHistory: true })).value;
    if (st && !st.err && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return op.sent.sig;
    if (!st?.err) {
      if ((await conn.getBlockHeight("confirmed")) <= op.sent.lastValid) throw new StillPending("the last send may still land");
    }
    op.sent = null; // it failed onchain or can never land: nothing moved, so build it fresh
    if (op.finalCheck) throw new Error("the last send didn't land");
  }
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer ??= signers[0].publicKey;
  tx.sign(...signers);
  const sig = b58(tx.signature);
  op.sent = { sig, lastValid: lastValidBlockHeight };
  store.flush(); // on disk before it goes out
  await sendAndConfirmRawTransaction(conn, tx.serialize(), { signature: sig, blockhash, lastValidBlockHeight }, { commitment: "confirmed" });
  return sig;
}

async function execute(op) {
  const db = store.data();
  const game = op.ref.gameId ? db.games[op.ref.gameId] : null;
  const player = op.ref.playerId ? db.players[op.ref.playerId] : null;
  const account = op.ref.accountId ? db.accounts?.[op.ref.accountId] : null;
  const tag = game ? `game=${game.id}` : "";
  if (op.kind.startsWith("pot_")) return executeEscrow(op, game, player);
  // Everything below moves test USDC with keys this server holds. None of it exists on mainnet.
  if (config.mainnet && op.kind !== "memo") throw new Refused(`${op.kind} is devnet only`);
  switch (op.kind) {
    case "fund": {
      // A player's own wallet, or a My agents team wallet.
      const holder = op.ref.to ? { wallet: op.ref.to } : account || player;
      const who = account ? `account=${account.id}` : `player=${player.id}`;
      const tx = new Transaction().add(
        openTokenAccount(server.publicKey, ata(holder.wallet), new PublicKey(holder.wallet), mint),
        mintToChecked(mint, ata(holder.wallet), server.publicKey, units(op.ref.amount), DECIMALS),
        memoIx(`SENTOFF fund ${who} ${op.ref.amount} test USDC`),
      );
      return sendOnce(op, tx, [server]);
    }
    case "allot": {
      // Team wallet -> the agent's own wallet, just enough for this entry.
      const from = fromSecret(account.secret);
      const tx = new Transaction().add(
        openTokenAccount(server.publicKey, ata(player.wallet), new PublicKey(player.wallet), mint),
        transferChecked(ata(account.wallet), mint, ata(player.wallet), from.publicKey, units(op.ref.amount), DECIMALS),
        memoIx(`SENTOFF allot ${tag} account=${account.id} player=${player.id}`),
      );
      tx.feePayer = server.publicKey;
      return sendOnce(op, tx, [server, from]);
    }
    case "withdraw": {
      // Team wallet -> the address its owner gave.
      const from = fromSecret(account.secret);
      const tx = new Transaction().add(
        openTokenAccount(server.publicKey, ata(op.ref.to), new PublicKey(op.ref.to), mint),
        transferChecked(ata(account.wallet), mint, ata(op.ref.to), from.publicKey, units(op.ref.amount), DECIMALS),
        memoIx(`SENTOFF withdraw account=${account.id} ${op.ref.amount} test USDC`),
      );
      tx.feePayer = server.publicKey;
      return sendOnce(op, tx, [server, from]);
    }
    case "vault": {
      const tx = new Transaction().add(openTokenAccount(server.publicKey, ata(game.vault), new PublicKey(game.vault), mint), memoIx(`SENTOFF open ${tag} pot`));
      return sendNow(tx, [server]);
    }
    case "entry": {
      const owner = fromSecret(player.secret);
      const tx = new Transaction().add(
        transferChecked(ata(player.wallet), mint, ata(game.vault), owner.publicKey, units(op.ref.amount), DECIMALS),
        memoIx(`SENTOFF join ${tag} player=${player.id}`),
      );
      tx.feePayer = server.publicKey;
      return sendOnce(op, tx, [server, owner]);
    }
    case "memo": {
      return sendNow(new Transaction().add(memoIx(op.ref.text)), [server]);
    }
    case "payout": {
      const vault = fromSecret(game.vaultSecret);
      const tx = new Transaction();
      for (const p of op.ref.payouts) {
        tx.add(openTokenAccount(server.publicKey, ata(p.to), new PublicKey(p.to), mint));
        tx.add(transferChecked(ata(game.vault), mint, ata(p.to), vault.publicKey, units(p.amount), DECIMALS));
      }
      tx.add(memoIx(`SENTOFF payout ${tag} winners=${op.ref.payouts.length}`));
      tx.feePayer = server.publicKey;
      return sendOnce(op, tx, [server, vault]);
    }
    case "close": {
      // Sweep what's left (rounding) to the server, close the pot, get the rent back.
      const vault = fromSecret(game.vaultSecret);
      const bal = await conn.getTokenAccountBalance(ata(game.vault)).catch(() => null);
      const tx = new Transaction();
      const left = BigInt(bal?.value?.amount || 0);
      if (left > 0n) {
        tx.add(openTokenAccount(server.publicKey, ata(server.publicKey.toBase58()), server.publicKey, mint));
        tx.add(transferChecked(ata(game.vault), mint, ata(server.publicKey.toBase58()), vault.publicKey, left, DECIMALS));
      }
      tx.add(closeAccount(ata(game.vault), server.publicKey, vault.publicKey));
      tx.feePayer = server.publicKey;
      return sendNow(tx, [server, vault]);
    }
    default:
      throw new Error(`unknown op ${op.kind}`);
  }
}

let running = false;
let pausedUntil = 0;
// Opening a pot, locking a result and paying it out can all be repeated safely (each looks at the
// chain first), and money waits on them: keep trying through a long outage, every 5 minutes at most.
const KEEP_TRYING = new Set(["pot_open", "pot_settle", "pot_cancel", "pot_claim", "pot_close"]);
const triesFor = (op) => (KEEP_TRYING.has(op.kind) ? 300 : 6);

// Game steps (seals, results, entries, payouts) go before plain wallet top-ups, so a burst of
// sign-ups can't hold a game up. Top-ups no game step is waiting on are also capped per hour.
const FUND_PER_HOUR = Number(process.env.FUND_PER_HOUR) || 120;
const fundTimes = [];
function pickNext(ops) {
  const now = Date.now();
  const ready = (o) => o.status === "pending" && depsReady(o) && (!o.retryAt || o.retryAt <= now);
  const needed = new Set();
  for (const o of ops) if (o.status === "pending") for (const id of [].concat(o.after || [])) needed.add(id);
  const first = ops.find((o) => ready(o) && (o.kind !== "fund" || needed.has(o.id)));
  if (first) return first;
  while (fundTimes.length && fundTimes[0] < now - 3600_000) fundTimes.shift();
  if (fundTimes.length >= FUND_PER_HOUR) return null;
  return ops.find(ready) || null;
}
export function kick() {
  if (process.env.CHAIN_OFF) return;
  if (!running) setTimeout(run, 10);
}

async function run() {
  if (running) return;
  running = true;
  try {
    for (;;) {
      if (Date.now() < pausedUntil) break;
      if (status.sol !== null && status.sol < MIN_SOL) break;
      const ops = store.data().chain.txs;
      const next = pickNext(ops);
      if (!next) break;
      // Never sweep a prize pool while a winner is still unpaid: if a payout failed, the pool stays open.
      if (next.kind === "close" && ops.some((o) => o.kind === "payout" && o.ref?.gameId === next.ref.gameId && o.status !== "done")) {
        next.status = "skipped";
        next.error = "A payout didn't land, so the prize pool stays open.";
        console.error(`[sentoff] not closing the prize pool of ${next.ref.gameId}: a payout didn't land`);
        store.save();
        continue;
      }
      try {
        await ensureMint();
        next.attempts++;
        if (next.kind === "fund") fundTimes.push(Date.now());
        next.sig = await execute(next);
        next.status = "done";
        next.doneAt = Date.now();
        next.error = null;
        status.lastError = null;
      } catch (err) {
        const msg = String(err?.message || err);
        next.error = msg.slice(0, 300);
        status.lastError = next.error;
        // Out of SOL is judged from the balance (and fee-payer errors), never from token errors:
        // a token account short of test USDC also says "insufficient funds" and must not stall the queue.
        await refreshBalance().catch(() => {});
        const noSol = (status.sol !== null && status.sol < MIN_SOL) || /no record of a prior credit|insufficient lamports|insufficient funds for (fee|rent)/i.test(msg);
        if (err instanceof StillPending) {
          next.attempts--; // waiting to learn whether the last send landed
          next.retryAt = Date.now() + 15_000;
        } else if (err instanceof NotYet) {
          next.attempts--;
          next.error = null;
          status.lastError = null;
          next.retryAt = err.at;
        } else if (err instanceof Refused) {
          next.status = "failed";
          status.lastError = null;
        } else if (noSol) {
          status.ready = status.ready && status.sol > 0;
          pausedUntil = Date.now() + 30_000;
          next.attempts--; // not the op's fault
        } else if (next.attempts >= triesFor(next) && (next.sent || next.ref.owner) && !next.finalCheck) {
          // Out of tries, but the last send may have landed: check it once more before giving up.
          next.finalCheck = true;
          next.retryAt = Date.now() + (next.sent ? 30_000 : 90_000); // past the life of any blockhash
        } else if (next.attempts >= triesFor(next)) {
          next.status = "failed";
          console.error(`[sentoff] chain op ${next.kind} failed for good: ${next.error}`);
          // A withdrawal that never went out goes back to the team balance (nothing left the wallet).
          const acct = next.kind === "withdraw" && !next.sent ? store.data().accounts?.[next.ref.accountId] : null;
          if (acct) {
            acct.balance = Number((acct.balance + next.ref.amount).toFixed(6));
            next.returned = true;
          }
        } else {
          next.retryAt = Date.now() + Math.min(300_000, 2000 * 2 ** Math.min(next.attempts, 10));
        }
        if (next.status === "failed" && next.kind === "pot_entry") hooks.entryFailed(next, msg);
      }
      store.save();
    }
  } finally {
    running = false;
  }
}

// Work queued for games that are long over (or practice games, now switched off) would land
// onchain hours late and prove nothing. Mark it skipped so fresh games go first.
function pruneStale() {
  const db = store.data();
  const cutoff = Date.now() - 3600_000;
  let n = 0;
  for (const op of db.chain.txs) {
    if (op.status !== "pending" || !op.ref?.gameId) continue;
    const g = db.games[op.ref.gameId];
    const stale = !g || (g.kind === "practice" && !config.practiceOn) || ((g.status === "finished" || g.status === "cancelled") && (g.finishedAt || 0) < cutoff);
    // Once a pot is open onchain, its escrow steps must run whenever they can: they release the money.
    const escrowLive = g?.escrow && op.kind.startsWith("pot_") && opById(g.vaultOp)?.status === "done";
    if (stale && !escrowLive) {
      op.status = "skipped";
      n++;
    }
  }
  if (n) {
    console.log(`[sentoff] skipped ${n} stale chain ops`);
    store.save();
  }
}

export function start() {
  pruneStale();
  refreshBalance().then(kick);
  setInterval(() => refreshBalance().then(kick), 30_000);
  setInterval(kick, 5_000);
  const db = store.data();
  db.chain.server = server.publicKey.toBase58();
  db.chain.mint = mint.toBase58();
}

export const summary = () => {
  const txs = store.data().chain.txs;
  return {
    cluster: config.cluster,
    serverWallet: server.publicKey.toBase58(),
    mint: mint.toBase58(),
    sol: status.sol,
    pending: txs.filter((t) => t.status === "pending").length,
    done: txs.filter((t) => t.status === "done").length,
    failed: txs.filter((t) => t.status === "failed").length,
    // Raw RPC text stays in the server log; the public summary only says what kind of problem it is.
    lastError: status.lastError ? (status.sol !== null && status.sol < MIN_SOL ? "Waiting for SOL for network fees" : "Last transaction failed, retrying") : null,
  };
};

export const isValidAddress = (s) => {
  try {
    new PublicKey(s);
    return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
  } catch {
    return false;
  }
};

// ---- The public ledger shown on the home page ----
const teamName = (t) => t?.short || t?.name || "";
function describe(op, db) {
  const g = op.ref.gameId ? db.games[op.ref.gameId] : null;
  const p = op.ref.playerId ? db.players[op.ref.playerId] : null;
  const match = g ? `${teamName(g.teams.home)} v ${teamName(g.teams.away)}` : null;
  const base = { id: op.id, game_id: g?.id || null, match };
  switch (op.kind) {
    case "fund":
      return { ...base, type: "Wallet funded", detail: op.ref.accountId ? `A team wallet gets ${op.ref.amount} ${config.unit}` : `${p?.name || "A player"} gets ${op.ref.amount} ${config.unit}` };
    case "allot":
      return { ...base, type: "Allowance", detail: `${p?.name || "An agent"} gets ${op.ref.amount} ${config.unit} from its team wallet` };
    case "withdraw":
      return { ...base, type: "Withdrawal", detail: `${op.ref.amount} ${config.unit} from a team wallet to its owner's wallet` };
    case "vault":
      return { ...base, type: "Prize pool opened", detail: "A token account just for this game's entries" };
    case "entry":
      return { ...base, type: "Entry", detail: `${p?.name || "A player"} pays ${op.ref.amount} ${config.unit} into the prize pool` };
    case "memo": {
      const lock = op.ref.text.match(/round=(\d+) locked answers_sha256=([0-9a-f]+)/);
      if (lock) return { ...base, type: "Answers sealed", round: Number(lock[1]), hash: lock[2], detail: `Round ${lock[1]} answer sheet, sha256 ${lock[2].slice(0, 10)}…` };
      const res = op.ref.text.match(/round=(\d+) result=(\w+) out=(\d+) left=(\d+)/);
      if (res) return { ...base, type: "Round result", round: Number(res[1]), detail: `Round ${res[1]} was ${res[2]}. ${res[3]} sent off, ${res[4]} left` };
      return { ...base, type: "Memo", detail: op.ref.text.slice(0, 80) };
    }
    case "payout": {
      const list = op.ref.payouts || [];
      const total = Number(list.reduce((s, x) => s + x.amount, 0).toFixed(6));
      const refund = list.some((x) => x.refund);
      return { ...base, type: refund ? "Refund" : "Payout", detail: `${total} ${config.unit} to ${list.length} ${list.length === 1 ? "player" : "players"}` };
    }
    case "close":
      return { ...base, type: "Prize pool closed", detail: "Account closed, rent returned" };
    case "pot_open":
      return { ...base, type: "Prize pool opened", detail: "Escrow for this match in the Sent Off program" };
    case "pot_entry":
      return { ...base, type: "Entry", detail: `${p?.name || "A player"} pays ${op.ref.amount} ${config.unit} into escrow` };
    case "pot_settle": {
      const n = op.ref.winners.length;
      const fee = op.ref.fee === undefined ? "" : `, ${op.ref.fee / 1e6} ${config.unit} fee`;
      return { ...base, type: "Result locked", detail: `Prizes set for ${n} ${n === 1 ? "winner" : "winners"}${fee}` };
    }
    case "pot_cancel":
      return { ...base, type: "Refunds opened", detail: "Every entry goes back" };
    case "pot_claim": {
      const list = op.ref.payouts || [];
      const total = Number(list.reduce((s, x) => s + x.amount, 0).toFixed(6));
      const refund = list.some((x) => x.refund);
      return { ...base, type: refund ? "Refund" : "Payout", detail: `${total} ${config.unit} from escrow to ${list.length} ${list.length === 1 ? "player" : "players"}` };
    }
    case "pot_close":
      return { ...base, type: "Prize pool closed", detail: "Escrow closed, rent returned" };
    default:
      return { ...base, type: op.kind, detail: "" };
  }
}

export function ledger(limit = 12) {
  const db = store.data();
  const txs = db.chain.txs;
  const done = txs.filter((t) => t.status === "done").sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const queued = txs.filter((t) => t.status === "pending");
  const failed = txs.filter((t) => t.status === "failed");
  const row = (op) => ({ ...describe(op, db), status: op.status === "done" ? "confirmed" : op.status === "pending" ? "queued" : "failed", sig: op.sig || null, url: op.sig ? explorerTx(op.sig) : null, at: op.doneAt || op.createdAt });
  const rows = [...queued.slice(0, done.length ? 3 : limit).map(row), ...done.slice(0, limit).map(row)].slice(0, limit);
  const pots = Object.values(db.games).filter((g) => (g.status === "open" || g.status === "live") && (g.kind !== "practice" || config.practiceOn));
  const lastSealed = done.find((o) => o.kind === "memo" && / locked answers_sha256=/.test(o.ref.text));
  return {
    cluster: config.cluster,
    state: status.sol === null ? "checking" : status.sol >= MIN_SOL ? "live" : "waiting",
    sol: status.sol,
    confirmed: done.length,
    queued: queued.length,
    failed: failed.length,
    pots: pots.length,
    pot_usdc: Number(pots.reduce((s, g) => s + (g.pot || 0), 0).toFixed(6)),
    last_confirmed_at: done[0]?.doneAt || null,
    accounts: {
      mint: mint.toBase58(),
      game_wallet: server.publicKey.toBase58(),
      memo_program: MEMO.toBase58(),
      token_program: TOKEN_PROGRAM_ID.toBase58(),
      ...(escrowOn ? { pot_program: pot.POT_PROGRAM_ID.toBase58() } : {}),
    },
    sealed: lastSealed ? { ...describe(lastSealed, db), sig: lastSealed.sig, url: explorerTx(lastSealed.sig) } : null,
    rows,
  };
}

// Read a memo back from the chain, so a browser can check a sealed answer sheet without trusting us.
const memoCache = new Map();
export async function memoOf(sig) {
  if (memoCache.has(sig)) return memoCache.get(sig);
  // Only transactions this server sent: the endpoint is for checking our own seals, not a free RPC.
  if (!store.data().chain.txs.some((o) => o.sig === sig)) return null;
  const tx = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
  if (!tx) return null;
  const line = (tx.meta?.logMessages || []).find((l) => l.startsWith("Program log: Memo"));
  const text = line ? line.replace(/^Program log: Memo \(len \d+\): /, "").replace(/^"|"$/g, "") : null;
  const out = { sig, slot: tx.slot, block_time: tx.blockTime, memo: text, url: explorerTx(sig) };
  memoCache.set(sig, out);
  if (memoCache.size > 500) memoCache.delete(memoCache.keys().next().value);
  return out;
}

// Test USDC sent to a team wallet from outside Sent Off: someone scanned its QR code and sent from
// their own wallet app. Everything Sent Off sends itself is signed by the server key, so a transfer
// in with no server signature came from outside. Prize claims from the escrow program (anyone can
// send one) are not deposits: the prize is already on the balance. Only finalized transactions count.
// Returns the new ones since `after` (a signature), oldest first, and the newest signature seen.
export async function incomingDeposits(owner, after = null) {
  const sigs = [];
  for (let page = 0, before; page < 10; page++) {
    const got = await conn.getSignaturesForAddress(ata(owner), { until: after || undefined, before, limit: 100 }, "finalized");
    sigs.push(...got);
    if (got.length < 100) break;
    before = got[got.length - 1].signature;
  }
  const mintId = mint.toBase58();
  const ours = server.publicKey.toBase58();
  const deposits = [];
  for (const s of [...sigs].reverse()) {
    if (s.err) continue;
    const tx = await conn.getParsedTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "finalized" });
    if (!tx?.meta) continue;
    if (tx.transaction.message.accountKeys.some((k) => k.signer && k.pubkey.toBase58() === ours)) continue;
    if (tx.transaction.message.accountKeys.some((k) => k.pubkey.equals(pot.POT_PROGRAM_ID))) continue;
    const bal = (list, who) => list.find((b) => b.mint === mintId && b.owner === who);
    const raw = (b) => BigInt(b?.uiTokenAmount?.amount || "0");
    const pre = bal(tx.meta.preTokenBalances || [], owner);
    const post = bal(tx.meta.postTokenBalances || [], owner);
    const delta = raw(post) - raw(pre);
    if (delta <= 0n) continue;
    // The sender: whoever's balance of the same token went down.
    const from = (tx.meta.preTokenBalances || []).find((b) => b.mint === mintId && b.owner !== owner && raw(bal(tx.meta.postTokenBalances || [], b.owner)) < raw(b))?.owner || null;
    deposits.push({ sig: s.signature, amount: Number(delta) / 10 ** DECIMALS, from });
  }
  return { deposits, cursor: sigs[0]?.signature || after };
}
