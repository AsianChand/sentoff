// Puts the prize program on Solana mainnet and sets the game up. Run it yourself, on your own Mac:
//   node scripts/launch.mjs
// It says what each step costs and waits for you to type a word before anything is spent. Run it
// again any time: it looks at what's already done and carries on from there.
//   1. Makes your two keys in ~/sentoff-mainnet: deploy.json (owns the program) and guardian.json
//      (stops a wrong result). They never leave this Mac.
//   2. Tells you how much SOL to send, and waits for it.
//   3. Uploads the program, checks every byte, launches it, and checks it again.
//   4. Reads the game wallet's address from the site, and writes the game's settings onchain.
//   5. Gives the game wallet and the guardian a little SOL for network fees.
// To practise on devnet with a throwaway program: LAUNCH_REHEARSAL=<folder> (needs program.json and
// program.so in it). Nothing else changes.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { ComputeBudgetProgram, Connection, Keypair, PublicKey, SYSVAR_CLOCK_PUBKEY, SYSVAR_RENT_PUBKEY, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import * as pot from "../src/pot.js";

const REHEARSAL = process.env.LAUNCH_REHEARSAL || null;
const NET = REHEARSAL
  ? { name: "devnet (practice)", genesis: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG", rpc: "https://api.devnet.solana.com", look: "?cluster=devnet" }
  : { name: "Solana mainnet", genesis: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d", rpc: "https://api.mainnet-beta.solana.com", look: "" };
const ROOT = path.resolve(import.meta.dirname, "..");
const DIR = REHEARSAL || path.join(homedir(), "sentoff-mainnet");
const SO = REHEARSAL ? path.join(DIR, "program.so") : path.join(ROOT, "sentoff_pot/target/mainnet/sentoff_pot.so");
const PROGRAM_KEY = REHEARSAL ? path.join(DIR, "program.json") : path.join(ROOT, "sentoff_pot/target/deploy/sentoff_pot-keypair.json");
// The one build that was tested. Anything else, the devnet build included, is refused.
const TESTED = "fa6528469163b31f6dc22a2ea87a45c6fe85e76ac886e816273aef3612485ccc";
const SITE = process.env.SITE || "https://sentoff.fun";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SETTINGS = { maxEntry: 1_000_000n, holdSecs: 30 * 60 }; // 1 USDC a game, prizes held 30 minutes
const GUARDIAN_SOL = 0.01; // so the guardian can pay the fee to stop a result
const GAME_SOL = REHEARSAL ? 0.01 : 0.3; // for the game wallet's network fees and deposits
const TIP = 50_000; // priority fee, in millionths of a lamport per compute unit

const say = (s = "") => console.log(s);
const step = (n, s) => say(`\n${n}. ${s}`);
const stop = (s) => {
  say(`\n${s}`);
  process.exit(0);
};
// A new prompt each time: one left open holds the terminal, and solana-keygen needs it too.
const ask = async (q) => {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  rl.on("SIGINT", () => stop("Stopped. Run this again to carry on."));
  const a = await rl.question(`   ${q} `);
  rl.close();
  return a.trim();
};
const confirm = async (word, q) => {
  if ((await ask(`${q}\n   Type ${word} to go ahead:`)) !== word) stop("Stopped. Nothing was sent.");
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const readKey = (f) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(f, "utf8"))));
const sol = (lamports) => (lamports / 1e9).toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
const k = (pubkey, isSigner, isWritable) => ({ pubkey, isSigner, isWritable });
const u32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};
const u64 = (n) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
};

// ---- Checks before anything else ----
say(`Sent Off launch, on ${NET.name}`);
if (!existsSync(SO)) stop(`The program file isn't there: ${SO}\nBuild it first (sentoff_pot/README.md).`);
const so = readFileSync(SO);
const sha = createHash("sha256").update(so).digest("hex");
if (!REHEARSAL && sha !== TESTED) stop(`This isn't the build that was tested, so I won't launch it.\n   File:   ${sha}\n   Tested: ${TESTED}`);
const program = readKey(PROGRAM_KEY);
if (!REHEARSAL && !program.publicKey.equals(pot.POT_PROGRAM_ID)) stop("The program's address key doesn't match the address the site uses.");
const MAX_LEN = REHEARSAL ? so.length : 420_000; // room for later fixes

mkdirSync(DIR, { recursive: true, mode: 0o700 });
chmodSync(DIR, 0o700);
const rpcFile = path.join(DIR, "rpc.txt");
let rpc = process.env.SOLANA_RPC_URL || (existsSync(rpcFile) ? readFileSync(rpcFile, "utf8").trim() : "");
if (!rpc && !REHEARSAL) {
  rpc = await ask("Paste your Solana mainnet connection link (or press Enter to use the free public one):");
  if (rpc) writeFileSync(rpcFile, rpc, { mode: 0o600 });
}
const conn = new Connection(rpc || NET.rpc, { commitment: "confirmed", disableRetryOnRateLimit: true });
const retry = async (fn, tries = 25) => {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries || !/429|too many|rate|fetch failed|timeout|timed out|ECONN|socket|50[234]/i.test(String(e.message))) throw e;
      await wait(Math.min(8000, 800 + i * 600));
    }
  }
};
if ((await retry(() => conn.getGenesisHash())) !== NET.genesis) stop(`That connection isn't ${NET.name}. Nothing was sent.${rpc ? ` Delete ${rpcFile} and run this again.` : ""}`);

const tips = (units) => [ComputeBudgetProgram.setComputeUnitLimit({ units }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: TIP })];
// Send one transaction and wait until the network has it. If its time runs out, `done` says whether
// it landed anyway, so nothing is ever sent twice.
async function send(ixs, signers, units, done = null) {
  for (let turn = 0; turn < 4; turn++) {
    if (done && (await retry(done))) return null;
    const { blockhash, lastValidBlockHeight } = await retry(() => conn.getLatestBlockhash());
    const tx = new Transaction({ feePayer: signers[0].publicKey, blockhash, lastValidBlockHeight }).add(...tips(units), ...ixs);
    tx.sign(...signers);
    const raw = tx.serialize();
    const sig = await retry(() => conn.sendRawTransaction(raw));
    for (let i = 0; ; i++) {
      await wait(1500);
      const s = (await retry(() => conn.getSignatureStatuses([sig]))).value[0];
      if (s?.err) throw new Error(`The network refused it: ${JSON.stringify(s.err)}`);
      if (s && s.confirmationStatus !== "processed") return sig;
      if (i % 4 === 3) {
        if ((await retry(() => conn.getBlockHeight())) > lastValidBlockHeight) break;
        await retry(() => conn.sendRawTransaction(raw, { skipPreflight: true })).catch(() => {});
      }
    }
    if (!done) throw new Error(`Not confirmed yet: https://solscan.io/tx/${sig}${NET.look}. Look at it before you run this again.`);
  }
  throw new Error("The network is too busy right now. Run this again in a few minutes.");
}

// ---- 1. Keys ----
step(1, "Your keys");
const deployFile = path.join(DIR, "deploy.json");
if (!existsSync(deployFile)) {
  if (REHEARSAL) stop(`Put a devnet key with SOL at ${deployFile}`);
  say("   Making the key that owns the program. Write the recovery words on paper: they're the only way");
  say("   back if this Mac is lost. Never type them into a website, and never send them to anyone or paste");
  say("   them in a chat.\n");
  const PATH = `${process.env.PATH}:${path.join(homedir(), ".local/share/solana/install/active_release/bin")}`;
  const r = spawnSync("solana-keygen", ["new", "--no-bip39-passphrase", "-o", deployFile], { stdio: "inherit", env: { ...process.env, PATH } });
  if (r.error?.code === "ENOENT") stop("The Solana tools aren't installed on this Mac, so the key can't be made.");
  if (r.status !== 0 || !existsSync(deployFile)) stop("The key wasn't made. Run this again.");
  chmodSync(deployFile, 0o600);
}
const guardianFile = path.join(DIR, "guardian.json");
if (!existsSync(guardianFile)) writeFileSync(guardianFile, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 });
const deployer = readKey(deployFile);
const guardian = readKey(guardianFile);
say(`   Launch wallet: ${deployer.publicKey.toBase58()}`);
say(`   Guardian:      ${guardian.publicKey.toBase58()}`);

// ---- 2. SOL ----
const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const [programData] = PublicKey.findProgramAddressSync([program.publicKey.toBuffer()], LOADER);
const balance = () => retry(() => conn.getBalance(deployer.publicKey));
const rent = (size) => retry(() => conn.getMinimumBalanceForRentExemption(size));
const HEAD = 37; // a buffer's header
const bufferFile = path.join(DIR, "buffer.json");
const launched = async () => !!(await conn.getAccountInfo(program.publicKey));
const isLaunched = await retry(launched);
if (!isLaunched) {
  step(2, "SOL to launch with");
  const [bufferRent, dataRent, programRent, configRent] = await Promise.all([rent(HEAD + so.length), rent(45 + MAX_LEN), rent(36), rent(218)]);
  const uploadFees = Math.ceil(so.length / 900) * 6000;
  const need = Math.max(bufferRent, dataRent) + programRent + configRent + uploadFees + (GAME_SOL + GUARDIAN_SOL + 0.03) * 1e9;
  const started = existsSync(bufferFile) ? await retry(() => conn.getBalance(readKey(bufferFile).publicKey)) : 0;
  say(`   ${sol(dataRent)} SOL keeps the program onchain, ${GAME_SOL} SOL is for the game wallet, the rest covers fees.`);
  for (let have = await balance(); have + started < need; have = await balance()) {
    say(`   Send ${sol(Math.ceil((need - have - started) / 1e7) * 1e7)} SOL to ${deployer.publicKey.toBase58()} (it has ${sol(have)}).`);
    if ((await ask("Press Enter when it's there, or type stop:")) === "stop") stop("Stopped. Run this again when the SOL is there.");
  }
  say(`   Ready: ${sol(await balance())} SOL.`);

  // ---- 3. Upload and launch ----
  step(3, "Upload and launch the program");
  say(`   Address: ${program.publicKey.toBase58()}`);
  say(`   Program: ${so.length.toLocaleString()} bytes, sha256 ${sha.slice(0, 16)}…`);
  await confirm("launch", `This spends about ${sol(dataRent + programRent + uploadFees)} SOL on ${NET.name}.`);
  if (!existsSync(bufferFile)) writeFileSync(bufferFile, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 });
  const buffer = readKey(bufferFile);
  const PIECE = 900;
  // Which pieces of the file aren't onchain yet, or null before the upload has started.
  const missing = async () => {
    const info = await retry(() => conn.getAccountInfo(buffer.publicKey));
    if (!info) return null;
    if (!info.owner.equals(LOADER) || info.data.length !== HEAD + so.length) throw new Error(`The upload account doesn't fit this file. Delete ${bufferFile} and run this again.`);
    const data = info.data.subarray(HEAD);
    const out = [];
    for (let o = 0; o < so.length; o += PIECE) if (!data.subarray(o, Math.min(o + PIECE, so.length)).equals(so.subarray(o, o + PIECE))) out.push(o);
    return out;
  };
  let left = await missing();
  if (!left) {
    await send(
      [
        SystemProgram.createAccount({ fromPubkey: deployer.publicKey, newAccountPubkey: buffer.publicKey, lamports: bufferRent, space: HEAD + so.length, programId: LOADER }),
        new TransactionInstruction({ programId: LOADER, keys: [k(buffer.publicKey, false, true), k(deployer.publicKey, false, false)], data: u32(0) }),
      ],
      [deployer, buffer],
      20_000,
      async () => !!(await conn.getAccountInfo(buffer.publicKey)),
    );
    left = await missing();
  }
  const total = Math.ceil(so.length / PIECE);
  for (let round = 0; left.length && round < 20; round++) {
    let hash = (await retry(() => conn.getLatestBlockhash())).blockhash;
    let at = Date.now();
    let n = total - left.length;
    for (const o of left) {
      if (Date.now() - at > 25_000) {
        hash = (await retry(() => conn.getLatestBlockhash())).blockhash;
        at = Date.now();
      }
      const part = so.subarray(o, o + PIECE);
      const write = new TransactionInstruction({ programId: LOADER, keys: [k(buffer.publicKey, false, true), k(deployer.publicKey, true, false)], data: Buffer.concat([u32(1), u32(o), u64(part.length), part]) });
      const tx = new Transaction({ feePayer: deployer.publicKey, recentBlockhash: hash }).add(...tips(5_000), write);
      tx.sign(deployer);
      await retry(() => conn.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 5 }));
      process.stdout.write(`\r   Uploading: ${++n} of ${total}   `);
      await wait(150);
    }
    await wait(8000);
    left = await missing();
    if (left.length) process.stdout.write(`\r   ${left.length} pieces to send again   `);
  }
  say();
  if (left.length) stop("The network is busy, so the upload isn't finished. Run this again and it carries on from here.");
  say("   Uploaded, and every byte matches the tested file.");
  const sig = await send(
    [
      SystemProgram.createAccount({ fromPubkey: deployer.publicKey, newAccountPubkey: program.publicKey, lamports: programRent, space: 36, programId: LOADER }),
      new TransactionInstruction({
        programId: LOADER,
        keys: [k(deployer.publicKey, true, true), k(programData, false, true), k(program.publicKey, false, true), k(buffer.publicKey, false, true), k(SYSVAR_RENT_PUBKEY, false, false), k(SYSVAR_CLOCK_PUBKEY, false, false), k(SystemProgram.programId, false, false), k(deployer.publicKey, true, false)],
        data: Buffer.concat([u32(2), u64(MAX_LEN)]),
      }),
    ],
    [deployer, program],
    400_000,
    launched,
  );
  if (sig) say(`   Launched: https://solscan.io/tx/${sig}${NET.look}`);
} else {
  step(2, "SOL to launch with: done");
  step(3, "Upload and launch the program: done");
}
// What's onchain is the tested file, and this key is the only one that can change it.
{
  const info = await retry(() => conn.getAccountInfo(programData));
  const same = info && info.data.subarray(45, 45 + so.length).equals(so) && info.data.subarray(45 + so.length).every((b) => b === 0);
  if (!same) stop("The program onchain isn't the tested file. Stop here and ask before going on.");
  const owner = info.data[12] === 1 ? new PublicKey(info.data.subarray(13, 45)).toBase58() : "nobody";
  say("   Checked: the program onchain is the tested file, byte for byte.");
  say(`   Only ${owner} can change it.`);
}
if (REHEARSAL) stop("Practice done: the upload and launch work.");

// ---- 4. Settings ----
step(4, "The game's settings");
const readConfig = async () => {
  const info = await conn.getAccountInfo(pot.configAddress);
  return info ? pot.decodeConfig(info.data) : null;
};
const show = (c) => {
  say(`   Game wallet: ${c.referee}`);
  say(`   Guardian:    ${c.guardian}`);
  say(`   Fees go to:  ${c.treasury}`);
  say(`   Entry up to ${Number(c.maxEntry) / 1e6} USDC, prizes held ${Math.round(c.holdSecs / 60)} minutes${c.paused ? ", PAUSED" : ""}`);
};
const site = await retry(() => fetch(`${SITE}/api/chain?limit=1`, { signal: AbortSignal.timeout(15_000) }).then((r) => r.json()));
if (site.cluster !== "mainnet")
  stop(`The program is on mainnet. ${SITE} is still on devnet, so there's no mainnet game wallet yet.
   In Railway (project last-agent-standing, service web, Variables) add:
      SOLANA_CLUSTER = mainnet
      SOLANA_RPC_URL = your mainnet connection link
      INVITED_WALLETS = the wallet addresses that can play, with commas between them
   Wait for the site to restart, then run this again.`);
const gameWallet = new PublicKey(site.accounts.game_wallet);
if (site.accounts.mint !== USDC || site.accounts.pot_program !== pot.POT_PROGRAM_ID.toBase58()) stop("The site isn't set up for real USDC and this program. Stop here and ask before going on.");
let config = await retry(readConfig);
if (!config) {
  let treasury = null;
  while (!treasury) {
    const a = await ask("Which wallet should the 10% fees go to? Paste its address:");
    try {
      treasury = new PublicKey(a);
      if ([gameWallet, deployer.publicKey, guardian.publicKey, program.publicKey].some((x) => x.equals(treasury)) || a === USDC) {
        say("   Use your own wallet (or a shared vault), not one of the game's.");
        treasury = null;
      }
    } catch {
      say("   That isn't a Solana address.");
    }
  }
  show({ referee: gameWallet.toBase58(), guardian: guardian.publicKey.toBase58(), treasury: treasury.toBase58(), ...SETTINGS });
  await confirm("yes", "These go onchain. Check the fee wallet's address.");
  const settings = { referee: gameWallet, guardian: guardian.publicKey, treasury, ...SETTINGS, paused: false };
  await send([pot.initConfig({ authority: deployer.publicKey, mint: new PublicKey(USDC), settings })], [deployer], 100_000, async () => !!(await readConfig()));
  config = await retry(readConfig);
}
show(config);
if (config.referee !== gameWallet.toBase58()) stop("The site's game wallet isn't the one in the settings, so games can't run. Ask before going on.");

// ---- 5. The game wallet's SOL ----
step(5, "SOL for network fees");
for (const [name, to, amount, low] of [
  ["game wallet", gameWallet, GAME_SOL, 0.1],
  ["guardian", guardian.publicKey, GUARDIAN_SOL, 0.002],
]) {
  const has = await retry(() => conn.getBalance(to));
  if (has < low * 1e9) {
    await confirm("send", `Send ${amount} SOL from the launch wallet to the ${name}, ${to.toBase58()} (it has ${sol(has)}).`);
    const sig = await send([SystemProgram.transfer({ fromPubkey: deployer.publicKey, toPubkey: to, lamports: Math.round(amount * 1e9) })], [deployer], 1_000);
    say(`   Sent: https://solscan.io/tx/${sig}`);
  }
  say(`   The ${name} has ${sol(await retry(() => conn.getBalance(to)))} SOL.`);
}
stop(`Sent Off is live on Solana mainnet.
   Keep the folder ${DIR} safe and back it up somewhere offline.
   Next: hand the program and the settings to a shared vault, so no single person can change them.`);
