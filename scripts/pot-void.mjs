// The guardian stops a wrong result while its prizes are still held: every entry goes back.
//   node scripts/pot-void.mjs --guardian key.json --game <game id>          (shows the pot)
//   node scripts/pot-void.mjs --guardian key.json --game <game id> --yes    (voids it)
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { Connection, Keypair, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { config } from "../src/config.js";
import * as pot from "../src/pot.js";

const { values: a } = parseArgs({ options: { guardian: { type: "string" }, game: { type: "string" }, yes: { type: "boolean" } } });
if (!a.guardian || !a.game) throw new Error("usage: pot-void.mjs --guardian key.json --game <game id> [--yes]");
const conn = new Connection(config.rpcUrl, "confirmed");
const { referee } = pot.decodeConfig((await conn.getAccountInfo(pot.configAddress)).data);
const info = await conn.getAccountInfo(pot.potAddress(referee, a.game));
if (!info) throw new Error("No prize pool onchain for that game.");
const p = pot.decodePot(info.data);
console.log({ game: p.gameId, status: p.status, entrants: p.entrants, prizes: `${Number(p.awarded) / 1e6} USDC`, released: p.releaseAt ? new Date(p.releaseAt * 1000).toISOString() : null });
if (!a.yes) process.exit(0);
const guardian = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(a.guardian, "utf8"))));
console.log("Voided:", await sendAndConfirmTransaction(conn, new Transaction().add(pot.voidPot({ referee, gameId: a.game, signer: guardian.publicKey })), [guardian]));
