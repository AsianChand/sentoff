// The few SPL Token instructions Sent Off uses, written out here so the server doesn't need the
// spl-token package (its bigint-buffer dependency has an unfixed security warning).
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";

export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ATA_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const MINT_SIZE = 82;
export const ACCOUNT_SIZE = 165;

const u64 = (n) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
};
const w = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: true });
const r = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: false });
const ix = (keys, ...data) => new TransactionInstruction({ programId: TOKEN_PROGRAM_ID, keys, data: Buffer.concat(data.map((d) => (typeof d === "number" ? Buffer.from([d]) : d))) });

// An owner's usual token account for a mint.
export const tokenAccountOf = (mint, owner) => PublicKey.findProgramAddressSync([owner.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), mint.toBuffer()], ATA_PROGRAM_ID)[0];
// Open that account if it isn't there yet.
export const openTokenAccount = (payer, account, owner, mint) =>
  new TransactionInstruction({ programId: ATA_PROGRAM_ID, keys: [w(payer, true), w(account), r(owner), r(mint), r(SystemProgram.programId), r(TOKEN_PROGRAM_ID)], data: Buffer.from([1]) });
export const transferChecked = (from, mint, to, owner, amount, decimals) => ix([w(from), r(mint), w(to), r(owner, true)], 12, u64(amount), decimals);
export const mintToChecked = (mint, to, authority, amount, decimals) => ix([w(mint), w(to), r(authority, true)], 14, u64(amount), decimals);
export const closeAccount = (account, to, owner) => ix([w(account), w(to), r(owner, true)], 9);
export const initializeMint = (mint, decimals, authority) => ix([w(mint)], 20, decimals, authority.toBuffer(), 0);

// A token account's data: whose it is, what it holds, and who else may spend from it.
export function decodeTokenAccount(data) {
  const b = Buffer.from(data);
  if (b.length < ACCOUNT_SIZE) throw new Error("not a token account");
  const delegated = b.readUInt32LE(72) === 1;
  return { mint: new PublicKey(b.subarray(0, 32)), owner: new PublicKey(b.subarray(32, 64)), amount: b.readBigUInt64LE(64), delegate: delegated ? new PublicKey(b.subarray(76, 108)) : null, delegatedAmount: delegated ? b.readBigUInt64LE(121) : 0n };
}
