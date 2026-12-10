// Test USDC sent to a team wallet from a wallet app is found on chain and added to the balance.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "las-dep-"));
process.env.DATA_FILE = path.join(dir, "las.json");
process.env.KEYS_DIR = path.join(dir, "keys");
process.env.CHAIN_OFF = "1";
process.env.HOUSE_AGENTS = "0";

const chain = await import("../src/chain.js");
const engine = await import("../src/engine.js");

const mint = chain.mint.toBase58();
const server = chain.server.publicKey.toBase58();
const sender = chain.newWallet().wallet;
const bal = (owner, amount, m = mint) => ({ accountIndex: 0, mint: m, owner, uiTokenAmount: { amount: String(amount), decimals: 6 } });
const tx = (signer, pre, post) => ({ meta: { preTokenBalances: pre, postTokenBalances: post }, transaction: { message: { accountKeys: [{ pubkey: new chain.PublicKey(signer), signer: true }] } } });

test("only outside transfers of our test USDC count, once each", async () => {
  const { account } = engine.createAccount();
  engine.connectOwnerWallet(account, sender);
  const owner = account.wallet;
  const txs = {
    a: tx(sender, [bal(sender, 5_000_000), bal(owner, 0)], [bal(sender, 3_000_000), bal(owner, 2_000_000)]), // 2 in from a wallet app
    b: tx(server, [bal(owner, 2_000_000)], [bal(owner, 12_000_000)]), // our own top-up: not a deposit
    c: tx(sender, [bal(owner, 0, "OtherMint111111111111111111111111111111111")], [bal(owner, 9, "OtherMint111111111111111111111111111111111")]), // another token
    d: tx(sender, [bal(owner, 12_000_000)], [bal(owner, 11_000_000)]), // money going out
  };
  const calls = [];
  chain.conn.getSignaturesForAddress = async (_, opts) => (calls.push(opts.until || null), opts.until ? [] : [{ signature: "d" }, { signature: "c" }, { signature: "b" }, { signature: "a" }]);
  chain.conn.getParsedTransaction = async (sig) => txs[sig];

  const r = await chain.incomingDeposits(owner);
  assert.deepEqual(r.deposits, [{ sig: "a", amount: 2, from: sender }]);
  assert.equal(r.cursor, "d");

  delete process.env.CHAIN_OFF;
  try {
    const before = account.balance;
    assert.equal(await engine.checkDeposits(account), 1);
    assert.equal(account.balance, before + 2);
    // Checked again right away: skipped. Later: starts after the newest signature, adds nothing twice.
    assert.equal(await engine.checkDeposits(account), 0);
    account.depCheckedAt = 0;
    assert.equal(await engine.checkDeposits(account), 0);
    assert.equal(account.balance, before + 2);
    assert.deepEqual(calls, [null, null, "d"]);
    const mv = engine.accountView(account).moves.find((m) => m.from);
    assert.equal(mv.kind, "deposit");
    assert.equal(mv.amount, 2);
    assert.equal(mv.from, sender);
    assert.equal(mv.status, "confirmed");
  } finally {
    process.env.CHAIN_OFF = "1";
  }
});
