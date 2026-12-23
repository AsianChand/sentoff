// Client for the Sent Off pot program (sentoff_pot/): addresses, instructions and its accounts.
// Hand-encoded from the program's IDL so the server needs no Anchor runtime.
import { createHash } from "node:crypto";
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";

export const POT_PROGRAM_ID = new PublicKey(process.env.POT_PROGRAM_ID || "CsVqP65mrM6vJ2v6ccawezvtrMFgz7N3aP85MxYWzYn2");

const sha256 = (s) => createHash("sha256").update(s).digest();
const disc = (name) => sha256(`global:${name}`).subarray(0, 8);
const NAMES = ["init_config", "set_config", "propose_admin", "accept_admin", "set_pass", "close_pass", "open_pot", "enter_with_pass", "enter", "mark_winner", "settle", "void_pot", "take_fee", "cancel", "expire", "claim", "close_ticket", "close_pot"];
const D = Object.fromEntries(NAMES.map((n) => [n, disc(n)]));

const pk = (x) => (x instanceof PublicKey ? x : new PublicKey(x));
const w = (pubkey, isSigner = false) => ({ pubkey: pk(pubkey), isSigner, isWritable: true });
const r = (pubkey, isSigner = false) => ({ pubkey: pk(pubkey), isSigner, isWritable: false });
const u64 = (n) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
};
const u16 = (n) => {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(Number(n));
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

const pda = (...seeds) => PublicKey.findProgramAddressSync(seeds, POT_PROGRAM_ID)[0];
// One for the whole game: who runs it, where the fee goes, the limits.
export const configAddress = pda(Buffer.from("config"));
// What a player lets their agents spend from the player's own wallet.
export const passAddress = (owner) => pda(Buffer.from("pass"), pk(owner).toBuffer());
const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const programDataAddress = PublicKey.findProgramAddressSync([POT_PROGRAM_ID.toBuffer()], LOADER)[0];

// ---- Set up (the admin) ----
const settingsData = (s) => Buffer.concat([pk(s.referee).toBuffer(), pk(s.guardian).toBuffer(), pk(s.treasury).toBuffer(), u64(s.maxEntry), i64(s.holdSecs), Buffer.from([s.paused ? 1 : 0])]);
export const initConfig = ({ authority, mint, settings }) =>
  ix("init_config", [w(authority, true), w(configAddress), r(mint), r(POT_PROGRAM_ID), r(programDataAddress), r(SystemProgram.programId)], settingsData(settings));
export const setConfig = ({ admin, settings }) => ix("set_config", [w(configAddress), r(admin, true)], settingsData(settings));
export const proposeAdmin = ({ admin, newAdmin }) => ix("propose_admin", [w(configAddress), r(admin, true)], pk(newAdmin).toBuffer());
export const acceptAdmin = ({ newAdmin }) => ix("accept_admin", [w(configAddress), r(newAdmin, true)]);

// ---- A player's pass (the player signs these in their own wallet) ----
export const setPass = ({ owner, ownerToken, mint, payer, perDay, maxEntry, allowance, expiresAt }) =>
  ix(
    "set_pass",
    [r(configAddress), w(passAddress(owner)), r(owner, true), w(ownerToken), r(mint), w(payer, true), r(TOKEN_PROGRAM_ID), r(SystemProgram.programId)],
    u16(perDay),
    u64(maxEntry),
    u64(allowance),
    i64(expiresAt),
  );
export const closePass = ({ owner, ownerToken, payer }) => ix("close_pass", [w(passAddress(owner)), r(owner, true), w(ownerToken), w(payer), r(TOKEN_PROGRAM_ID)]);

// ---- Instructions ----
export function openPot({ referee, mint, gameId, entry, kickoff }) {
  const pot = potAddress(referee, gameId);
  return ix(
    "open_pot",
    [r(configAddress), w(referee, true), r(mint), w(pot), w(vaultAddress(pot)), r(TOKEN_PROGRAM_ID), r(SystemProgram.programId)],
    gameSeed(gameId),
    str(gameId),
    u64(entry),
    i64(kickoff),
  );
}

// An agent enters from its human's own wallet, inside their pass. Only the referee signs. `agent`
// names the ticket: the agent's own address.
export function enterWithPass({ referee, mint, gameId, agent, owner, ownerToken }) {
  const pot = potAddress(referee, gameId);
  return ix(
    "enter_with_pass",
    [r(configAddress), w(pot), w(vaultAddress(pot)), w(ticketAddress(pot, agent)), w(passAddress(owner)), w(ownerToken), r(mint), w(referee, true), r(TOKEN_PROGRAM_ID), r(SystemProgram.programId)],
    pk(agent).toBuffer(),
  );
}

export function enter({ referee, mint, gameId, player, playerToken, payout }) {
  const pot = potAddress(referee, gameId);
  return ix(
    "enter",
    [r(configAddress), w(pot), w(vaultAddress(pot)), w(ticketAddress(pot, player)), r(player, true), w(playerToken), r(mint), w(referee, true), r(TOKEN_PROGRAM_ID), r(SystemProgram.programId)],
    pk(payout).toBuffer(),
  );
}

// Set what one entrant wins (micro-USDC); marking again replaces it, 0 unmarks.
export function markWinner({ referee, gameId, player, prize }) {
  const pot = potAddress(referee, gameId);
  return ix("mark_winner", [w(pot), w(ticketAddress(pot, player)), r(referee, true)], u64(prize));
}

// Lock the result: the marked prizes plus `fee` must equal the entries. Nothing moves until the
// pot's release time.
export function settle({ referee, gameId, fee }) {
  const pot = potAddress(referee, gameId);
  return ix("settle", [w(pot), r(vaultAddress(pot)), r(referee, true)], u64(fee));
}

// The guardian (or admin) turns a held result, or an open pot, into refunds for everyone.
export const voidPot = ({ referee, gameId, signer }) => ix("void_pot", [r(configAddress), w(potAddress(referee, gameId)), r(signer, true)]);

// Send the fee to the treasury once the prizes are released.
export function takeFee({ referee, mint, gameId, treasuryToken }) {
  const pot = potAddress(referee, gameId);
  return ix("take_fee", [r(configAddress), w(pot), w(vaultAddress(pot)), w(treasuryToken), r(mint), r(TOKEN_PROGRAM_ID)]);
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

export function closePot({ referee, mint, gameId, treasuryToken }) {
  const pot = potAddress(referee, gameId);
  return ix("close_pot", [r(configAddress), w(pot), w(vaultAddress(pot)), w(treasuryToken), r(mint), w(referee, true), r(TOKEN_PROGRAM_ID)]);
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
  const holdSecs = Number(b.readBigInt64LE(o + 16));
  const releaseAt = Number(b.readBigInt64LE(o + 24));
  return { referee, mint, game, gameId, entry, kickoff, status, entrants, tickets, winners, claimed, awarded, fee, holdSecs, releaseAt };
}

// Ticket layout: 8 discriminator, pot, player, payout, won, bump, prize.
export const TICKET_SIZE = 8 + 32 * 3 + 2 + 8;
export function decodeTicket(data) {
  const b = Buffer.from(data);
  return { pot: new PublicKey(b.subarray(8, 40)), player: new PublicKey(b.subarray(40, 72)), payout: new PublicKey(b.subarray(72, 104)), won: b[104] === 1, prize: b.readBigUInt64LE(106) };
}

const isAccount = (b, name) => b.subarray(0, 8).equals(sha256(`account:${name}`).subarray(0, 8));
export function decodeConfig(data) {
  const b = Buffer.from(data);
  if (!isAccount(b, "Config")) throw new Error("not a Config account");
  const key = (i) => new PublicKey(b.subarray(8 + i * 32, 40 + i * 32)).toBase58();
  return { admin: key(0), pendingAdmin: key(1), referee: key(2), guardian: key(3), treasury: key(4), mint: key(5), maxEntry: b.readBigUInt64LE(200), holdSecs: Number(b.readBigInt64LE(208)), paused: b[216] === 1 };
}
export function decodePass(data) {
  const b = Buffer.from(data);
  if (!isAccount(b, "Pass")) throw new Error("not a Pass account");
  return {
    owner: new PublicKey(b.subarray(8, 40)).toBase58(),
    payer: new PublicKey(b.subarray(40, 72)).toBase58(),
    maxEntry: b.readBigUInt64LE(72),
    expiresAt: Number(b.readBigInt64LE(80)),
    day: Number(b.readBigInt64LE(88)),
    used: b.readUInt16LE(96),
    perDay: b.readUInt16LE(98),
  };
}
