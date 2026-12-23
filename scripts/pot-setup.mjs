// Set up the prize program, or change its settings. Run it with the admin key: the program's
// upgrade authority the first time, then whoever the admin is.
//   node scripts/pot-setup.mjs --show
//   node scripts/pot-setup.mjs --admin key.json --mint <address> --referee <address> \
//     --guardian <address> --treasury <address> --hold 1800 --max-entry 5 [--pause] [--resume]
// Settings you leave out keep what's onchain. Uses SOLANA_RPC_URL (devnet unless set).
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { Connection, Keypair, PublicKey, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { config } from "../src/config.js";
import * as pot from "../src/pot.js";

const str = { type: "string" };
const { values: a } = parseArgs({ options: { show: { type: "boolean" }, admin: str, mint: str, referee: str, guardian: str, treasury: str, hold: str, "max-entry": str, pause: { type: "boolean" }, resume: { type: "boolean" } } });
const conn = new Connection(config.rpcUrl, "confirmed");
const read = async () => {
  const info = await conn.getAccountInfo(pot.configAddress);
  return info ? pot.decodeConfig(info.data) : null;
};
const show = (c) => console.log(c ? { ...c, maxEntry: `${Number(c.maxEntry) / 1e6} USDC`, holdSecs: c.holdSecs } : "Not set up yet.");

const old = await read();
if (a.show || !a.admin) {
  console.log(`Program ${pot.POT_PROGRAM_ID.toBase58()} on ${config.rpcUrl.split("?")[0]}`);
  show(old);
  process.exit(0);
}
const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(a.admin, "utf8"))));
const pick = (name, was) => {
  if (a[name]) return new PublicKey(a[name]);
  if (was) return new PublicKey(was);
  throw new Error(`--${name} is needed the first time`);
};
const settings = {
  referee: pick("referee", old?.referee),
  guardian: pick("guardian", old?.guardian),
  treasury: pick("treasury", old?.treasury),
  maxEntry: a["max-entry"] ? BigInt(Math.round(Number(a["max-entry"]) * 1e6)) : (old?.maxEntry ?? 5_000_000n),
  holdSecs: a.hold !== undefined ? Number(a.hold) : (old?.holdSecs ?? 1800),
  paused: a.pause ? true : a.resume ? false : (old?.paused ?? false),
};
const ix = old ? pot.setConfig({ admin: admin.publicKey, settings }) : pot.initConfig({ authority: admin.publicKey, mint: pick("mint"), settings });
const sig = await sendAndConfirmTransaction(conn, new Transaction().add(ix), [admin]);
console.log(`${old ? "Changed" : "Set up"}: ${sig}`);
show(await read());
