// Client for the Sent Off pot program (sentoff_pot/): addresses, instructions and the pot account.
// Hand-encoded from the program's IDL so the server needs no Anchor runtime.
import { createHash } from "node:crypto";
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";

export const POT_PROGRAM_ID = new PublicKey(process.env.POT_PROGRAM_ID || "CsVqP65mrM6vJ2v6ccawezvtrMFgz7N3aP85MxYWzYn2");

const sha256 = (s) => createHash("sha256").update(s).digest();
const disc = (name) => sha256(`global:${name}`).subarray(0, 8);
const D = Object.fromEntries(["open_pot", "enter", "mark_winner", "settle", "cancel", "expire", "claim", "close_ticket", "close_pot"].map((n) => [n, disc(n)]));

const pk = (x) => (x instanceof PublicKey ? x : new PublicKey(x));
const w = (pubkey, isSigner = false) => ({ pubkey: pk(pubkey), isSigner, isWritable: true });
const r = (pubkey, isSigner = false) => ({ pubkey: pk(pubkey), isSigner, isWritable: false });
const u64 = (n) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
};
const i64 = (n) => {
  const b = Buffer.alloc(8);
  b.writeBigInt64LE(BigInt(n));
  return b;
};
const str = (s) => {
  const body = Buffer.from(s, "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32LE(body.length);
  return Buffer.concat([len, body]);
};
const ix = (name, keys, ...data) => new TransactionInstruction({ programId: POT_PROGRAM_ID, keys, data: Buffer.concat([D[name], ...data]) });

// ---- Addresses ----
export const gameSeed = (gameId) => sha256(gameId);
export const potAddress = (referee, gameId) => PublicKey.findProgramAddressSync([Buffer.from("pot"), pk(referee).toBuffer(), gameSeed(gameId)], POT_PROGRAM_ID)[0];
export const vaultAddress = (pot) => PublicKey.findProgramAddressSync([Buffer.from("vault"), pk(pot).toBuffer()], POT_PROGRAM_ID)[0];
export const ticketAddress = (pot, player) => PublicKey.findProgramAddressSync([Buffer.from("ticket"), pk(pot).toBuffer(), pk(player).toBuffer()], POT_PROGRAM_ID)[0];

// ---- Instructions ----
export function openPot({ referee, mint, gameId, entry, kickoff }) {
  const pot = potAddress(referee, gameId);
  return ix(
    "open_pot",
    [w(referee, true), r(mint), w(pot), w(vaultAddress(pot)), r(TOKEN_PROGRAM_ID), r(SystemProgram.programId)],
    gameSeed(gameId),
    str(gameId),
    u64(entry),
    i64(kickoff),
  );
}

export function enter({ referee, mint, gameId, player, playerToken, payout }) {
  const pot = potAddress(referee, gameId);
  return ix(
    "enter",
    [w(pot), w(vaultAddress(pot)), w(ticketAddress(pot, player)), r(player, true), w(playerToken), r(mint), w(referee, true), r(TOKEN_PROGRAM_ID), r(SystemProgram.programId)],
    pk(payout).toBuffer(),
  );
}

// Set what one entrant wins (micro-USDC); marking again replaces it, 0 unmarks.
export function markWinner({ referee, gameId, player, prize }) {
  const pot = potAddress(referee, gameId);
  return ix("mark_winner", [w(pot), w(ticketAddress(pot, player)), r(referee, true)], u64(prize));
}

// Lock the result: the marked prizes plus `fee` must equal the vault; the fee goes to feeToken.
export function settle({ referee, mint, gameId, fee, feeToken }) {
  const pot = potAddress(referee, gameId);
  return ix("settle", [w(pot), w(vaultAddress(pot)), w(feeToken), r(mint), r(referee, true), r(TOKEN_PROGRAM_ID)], u64(fee));
}

export function cancel({ referee, gameId }) {
  return ix("cancel", [w(potAddress(referee, gameId)), r(referee, true)]);
}

export function expire({ referee, gameId }) {
  return ix("expire", [w(potAddress(referee, gameId))]);
}

export function claim({ referee, mint, gameId, player, payoutToken }) {
  const pot = potAddress(referee, gameId);
  return ix("claim", [w(pot), w(vaultAddress(pot)), w(ticketAddress(pot, player)), w(payoutToken), r(mint), w(referee), r(TOKEN_PROGRAM_ID)]);
}

export function closeTicket({ referee, gameId, player }) {
  const pot = potAddress(referee, gameId);
  return ix("close_ticket", [w(pot), w(ticketAddress(pot, player)), w(referee, true)]);
}

export function closePot({ referee, mint, gameId, refereeToken }) {
  const pot = potAddress(referee, gameId);
  return ix("close_pot", [w(pot), w(vaultAddress(pot)), w(refereeToken), r(mint), w(referee, true), r(TOKEN_PROGRAM_ID)]);
}

// ---- Reading a pot ----
const STATUS = ["open", "settled", "refunding"];
export function decodePot(data) {
  const b = Buffer.from(data);
  if (!b.subarray(0, 8).equals(sha256("account:Pot").subarray(0, 8))) throw new Error("not a Pot account");
  let o = 8;
  const key = () => new PublicKey(b.subarray(o, (o += 32))).toBase58();
  const referee = key();
  const mint = key();
  const game = b.subarray(o, (o += 32)).toString("hex");
  const n = b.readUInt32LE(o);
  o += 4;
  const gameId = b.subarray(o, (o += n)).toString("utf8");
  const entry = b.readBigUInt64LE(o);
  o += 8;
  const kickoff = Number(b.readBigInt64LE(o));
  o += 8;
  const status = STATUS[b[o++]] || "unknown";
  const u32 = () => {
    const v = b.readUInt32LE(o);
    o += 4;
    return v;
  };
  const entrants = u32();
  const tickets = u32();
  const winners = u32();
  const claimed = u32();
  const awarded = b.readBigUInt64LE(o);
  const fee = b.readBigUInt64LE(o + 8);
  return { referee, mint, game, gameId, entry, kickoff, status, entrants, tickets, winners, claimed, awarded, fee };
}

// Ticket layout: 8 discriminator, pot, player, payout, won, bump, prize.
export const TICKET_SIZE = 8 + 32 * 3 + 2 + 8;
export function decodeTicket(data) {
  const b = Buffer.from(data);
  return { pot: new PublicKey(b.subarray(8, 40)), player: new PublicKey(b.subarray(40, 72)), payout: new PublicKey(b.subarray(72, 104)), won: b[104] === 1, prize: b.readBigUInt64LE(106) };
}

