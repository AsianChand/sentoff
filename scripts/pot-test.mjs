// End-to-end test of the pot program against a local validator:
//   solana-test-validator --reset --bpf-program <POT_PROGRAM_ID> sentoff_pot/target/deploy/sentoff_pot.so
//   node scripts/pot-test.mjs
import { Connection, Keypair, LAMPORTS_PER_SOL, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo, getAccount } from "@solana/spl-token";
import * as pot from "../src/pot.js";

const conn = new Connection(process.env.RPC || "http://127.0.0.1:8899", "confirmed");
const ENTRY = 1_000_000n; // 1 test USDC
let passed = 0;
const ok = (cond, what) => {
  if (!cond) throw new Error(`FAIL: ${what}`);
  passed++;
  console.log(`  ok  ${what}`);
};
const send = (ixs, signers) => sendAndConfirmTransaction(conn, new Transaction().add(...ixs), signers, { commitment: "confirmed" });
async function fails(promise, errName, what) {
  try {
    await promise;
  } catch (err) {
    const logs = (err.logs || err.transactionLogs || []).join("\n") + String(err.message);
    if (!logs.includes(errName)) console.log(logs.slice(-600));
    ok(logs.includes(errName), `${what} (${errName})`);
    return;
  }
  throw new Error(`FAIL: ${what} should have failed`);
}
const fund = async (k, sol = 2) => conn.confirmTransaction(await conn.requestAirdrop(k.publicKey, sol * LAMPORTS_PER_SOL), "confirmed");
const readPot = async (referee, gameId) => {
  const info = await conn.getAccountInfo(pot.potAddress(referee, gameId));
  return info ? pot.decodePot(info.data) : null;
};
const bal = async (addr) => (await getAccount(conn, addr)).amount;

const referee = Keypair.generate();
const stranger = Keypair.generate();
await fund(referee, 10);
await fund(stranger, 2);
const mint = await createMint(conn, referee, referee.publicKey, null, 6);
const refereeToken = (await getOrCreateAssociatedTokenAccount(conn, referee, mint, referee.publicKey)).address;

async function newPlayer() {
  const k = Keypair.generate();
  const token = (await getOrCreateAssociatedTokenAccount(conn, referee, mint, k.publicKey)).address;
  await mintTo(conn, referee, mint, token, referee, 5n * ENTRY);
  return { k, token };
}
const R = referee.publicKey;
const enterIx = (gameId, p, payout = p.k.publicKey) => pot.enter({ referee: R, mint, gameId, player: p.k.publicKey, playerToken: p.token, payout });

console.log("Game 1: three enter, 1st and 2nd win, 3rd loses");
{
  const g = "live_test_1";
  await send([pot.openPot({ referee: R, mint, gameId: g, entry: ENTRY, kickoff: Math.floor(Date.now() / 1000) })], [referee]);
  let s = await readPot(R, g);
  ok(s.status === "open" && s.gameId === g && s.entry === ENTRY, "pot opens with the game id and entry");

  const [a, b, c] = [await newPlayer(), await newPlayer(), await newPlayer()];
  const cPayout = Keypair.generate();
  const cPayoutToken = (await getOrCreateAssociatedTokenAccount(conn, referee, mint, cPayout.publicKey)).address;
  await send([enterIx(g, a)], [referee, a.k]);
  await send([enterIx(g, b)], [referee, b.k]);
  await send([enterIx(g, c, cPayout.publicKey)], [referee, c.k]);
  ok((await bal(pot.vaultAddress(pot.potAddress(R, g)))) === 3n * ENTRY, "three entries land in the vault");
  await fails(send([enterIx(g, a)], [referee, a.k]), `${pot.POT_PROGRAM_ID.toBase58()} failed`, "the same player can't enter twice");

  const d = await newPlayer();
  const fake = pot.enter({ referee: stranger.publicKey, mint, gameId: g, player: d.k.publicKey, playerToken: d.token, payout: d.k.publicKey });
  fake.keys[0].pubkey = pot.potAddress(R, g); // aim at the real pot with the wrong referee
  fake.keys[1].pubkey = pot.vaultAddress(pot.potAddress(R, g));
  fake.keys[2].pubkey = pot.ticketAddress(pot.potAddress(R, g), d.k.publicKey);
  await fails(send([fake], [stranger, d.k]), "NotReferee", "an entry without the referee is refused");

  const strangerMark = pot.markWinner({ referee: stranger.publicKey, gameId: g, player: a.k.publicKey, prize: 1n });
  strangerMark.keys[0].pubkey = pot.potAddress(R, g);
  strangerMark.keys[1].pubkey = pot.ticketAddress(pot.potAddress(R, g), a.k.publicKey);
  await fails(send([strangerMark], [stranger]), "NotReferee", "only the referee marks winners");
  await fails(send([pot.claim({ referee: R, mint, gameId: g, player: a.k.publicKey, payoutToken: a.token })], [stranger]), "NotSettled", "nobody is paid before the result");

  // Entries 3, fee 10% = 0.3, pool 2.7: 1st 1.755, 2nd 0.945.
  const [first, second, fee] = [1_755_000n, 945_000n, 300_000n];
  const settleIx = (f) => pot.settle({ referee: R, mint, gameId: g, fee: f, feeToken: refereeToken });
  await send([pot.markWinner({ referee: R, gameId: g, player: a.k.publicKey, prize: first + 1n }), pot.markWinner({ referee: R, gameId: g, player: c.k.publicKey, prize: second }), pot.markWinner({ referee: R, gameId: g, player: c.k.publicKey, prize: second })], [referee]);
  await fails(send([settleIx(fee)], [referee]), "AmountsDontAddUp", "prizes plus fee must equal the vault");
  await send([pot.markWinner({ referee: R, gameId: g, player: a.k.publicKey, prize: first - 1n })], [referee]);
  await fails(send([settleIx(fee + 1n)], [referee]), "FeeTooHigh", "the fee can't top 10% of entries");
  await send([pot.markWinner({ referee: R, gameId: g, player: a.k.publicKey, prize: first })], [referee]);
  const feeBefore = await bal(refereeToken);
  await send([settleIx(fee)], [referee]);
  s = await readPot(R, g);
  ok(s.status === "settled" && s.winners === 2 && s.awarded === first + second && s.fee === fee, "settle locks 65/35 after the fee (marking again replaces, twice counts once)");
  ok((await bal(refereeToken)) - feeBefore === fee, "the fee goes to the fee account at settle");
  // The server finds a pot's tickets by size and pot address, and reads each prize (src/chain.js).
  const found = await conn.getProgramAccounts(pot.POT_PROGRAM_ID, { filters: [{ dataSize: pot.TICKET_SIZE }, { memcmp: { offset: 8, bytes: pot.potAddress(R, g).toBase58() } }] });
  const prizes = Object.fromEntries(found.map((x) => pot.decodeTicket(x.account.data)).map((t) => [t.player.toBase58(), t.prize]));
  ok(found.length === 3 && prizes[a.k.publicKey.toBase58()] === first && prizes[c.k.publicKey.toBase58()] === second && prizes[b.k.publicKey.toBase58()] === 0n, "the server reads each ticket's prize");

  await fails(send([pot.claim({ referee: R, mint, gameId: g, player: b.k.publicKey, payoutToken: b.token })], [stranger]), "NotWinner", "a loser can't claim");
  await fails(send([pot.claim({ referee: R, mint, gameId: g, player: c.k.publicKey, payoutToken: c.token })], [stranger]), "WrongPayout", "winnings only go to the payout address fixed at entry");

  const aBefore = await bal(a.token);
  await send([pot.claim({ referee: R, mint, gameId: g, player: a.k.publicKey, payoutToken: a.token })], [stranger]);
  ok((await bal(a.token)) - aBefore === first, "anyone can send a winner their prize");
  await send([pot.claim({ referee: R, mint, gameId: g, player: c.k.publicKey, payoutToken: cPayoutToken })], [stranger]);
  ok((await bal(cPayoutToken)) === second, "the runner-up is paid at their payout wallet");
  await fails(send([pot.claim({ referee: R, mint, gameId: g, player: a.k.publicKey, payoutToken: a.token })], [stranger]), "AccountNotInitialized", "a winner can't be paid twice");

  await fails(send([pot.closePot({ referee: R, mint, gameId: g, refereeToken })], [referee]), "TicketsOpen", "the pot can't close with a ticket still open");
  await send([pot.closeTicket({ referee: R, gameId: g, player: b.k.publicKey })], [referee]);
  await send([pot.closePot({ referee: R, mint, gameId: g, refereeToken })], [referee]);
  ok((await readPot(R, g)) === null && (await conn.getAccountInfo(pot.vaultAddress(pot.potAddress(R, g)))) === null, "pot and vault close, rent comes back");
}

console.log("Game 2: called off, everyone refunded");
{
  const g = "live_test_2";
  await send([pot.openPot({ referee: R, mint, gameId: g, entry: ENTRY, kickoff: Math.floor(Date.now() / 1000) })], [referee]);
  const [a, b] = [await newPlayer(), await newPlayer()];
  await send([enterIx(g, a)], [referee, a.k]);
  await send([enterIx(g, b)], [referee, b.k]);
  await send([pot.cancel({ referee: R, gameId: g })], [referee]);
  const before = await bal(a.token);
  await send([pot.claim({ referee: R, mint, gameId: g, player: a.k.publicKey, payoutToken: a.token }), pot.claim({ referee: R, mint, gameId: g, player: b.k.publicKey, payoutToken: b.token })], [stranger]);
  ok((await bal(a.token)) - before === ENTRY, "each entrant gets their entry back");
  await send([pot.closePot({ referee: R, mint, gameId: g, refereeToken })], [referee]);
  ok((await readPot(R, g)) === null, "the refunded pot closes");
}

console.log("Game 3: the referee disappears");
{
  const g = "live_test_3";
  await send([pot.openPot({ referee: R, mint, gameId: g, entry: ENTRY, kickoff: Math.floor(Date.now() / 1000) })], [referee]);
  await fails(send([pot.expire({ referee: R, gameId: g })], [stranger]), "TooEarly", "refunds can't be forced before 24 hours");
  const g2 = "live_test_4";
  await send([pot.openPot({ referee: R, mint, gameId: g2, entry: ENTRY, kickoff: Math.floor(Date.now() / 1000) - 25 * 3600 })], [referee]);
  const a = await newPlayer();
  await send([enterIx(g2, a)], [referee, a.k]);
  await send([pot.expire({ referee: R, gameId: g2 })], [stranger]);
  const before = await bal(a.token);
  await send([pot.claim({ referee: R, mint, gameId: g2, player: a.k.publicKey, payoutToken: a.token })], [stranger]);
  ok((await readPot(R, g2)).status === "refunding" && (await bal(a.token)) - before === ENTRY, "24 hours after kickoff anyone can open refunds and pay them");
}

console.log(`\n${passed} checks passed`);
