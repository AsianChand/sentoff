// Settings. Everything can be overridden in .env (loaded here, no dependency).
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const envFile = path.join(ROOT, ".env");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const num = (v, d) => (v === undefined || v === "" || Number.isNaN(Number(v)) ? d : Number(v));
const port = num(process.env.PORT, 8796);

const CLUSTER = process.env.SOLANA_CLUSTER === "mainnet" ? "mainnet" : "devnet";
const MAINNET = CLUSTER === "mainnet";

// Mainnet keeps its own data and keys next to devnet's (las.mainnet.db, keys-mainnet), so test
// balances and test keys never mix with real money, and going back to devnet finds everything there.
const baseFile = process.env.DATA_FILE || path.join(ROOT, "data", "las.json");
const dataFile = MAINNET ? baseFile.replace(/(\.json)?$/, ".mainnet.json") : baseFile;
const keysDir = (process.env.KEYS_DIR || path.join(ROOT, "data", "keys")) + (MAINNET ? "-mainnet" : "");

// Who can play on mainnet: wallet addresses in INVITED_WALLETS (spaces or commas between them), or
// the word everyone. Left empty, nobody can. Devnet is open to all.
const inviteList = (process.env.INVITED_WALLETS || "").split(/[\s,]+/).filter(Boolean);
export const config = {
  port,
  publicUrl: (process.env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/$/, ""),
  dataFile, // the JSON file used before the database; read once if there's no database yet
  dbFile: dataFile.replace(/(\.json)?$/, ".db"),
  keysDir,

  // Which Solana network. Anything but "mainnet" is devnet with test USDC. On mainnet the server
  // holds nobody's money: no starter USDC, no team wallets, entries only from a player's own wallet.
  cluster: CLUSTER,
  mainnet: MAINNET,
  // What the pages and tools call the money and the network.
  unit: MAINNET ? "USDC" : "test USDC",
  network: MAINNET ? "Solana" : "Solana devnet",
  invites: MAINNET && !inviteList.includes("everyone") ? new Set(inviteList) : null, // null: open to all
  // A small tip per compute unit (in millionths of a lamport) so mainnet doesn't leave us waiting.
  priorityFee: MAINNET ? num(process.env.PRIORITY_FEE, 20_000) : 0,
  // A dedicated RPC avoids public rate limits.
  rpcUrl: process.env.SOLANA_RPC_URL || (MAINNET ? "https://api.mainnet-beta.solana.com" : "https://api.devnet.solana.com"),
  // POT_PROGRAM=on: new games keep entries in the sentoff_pot escrow program (sentoff_pot/)
  // instead of a pot wallet the server holds. Turn on once the program is deployed.
  potProgram: process.env.POT_PROGRAM === "on" || MAINNET,
  // The spending limit a player signs lasts this many days.
  passDays: 30,
  // Privy app for signing in to My agents (public id from dashboard.privy.io). Unset: wallet-only sign-in.
  privyAppId: (process.env.PRIVY_APP_ID || "").trim() || null,
  entryUsdc: num(process.env.ENTRY_USDC, 1),
  // Each right answer scores this many points. At full time the prize pool (entries minus our fee)
  // goes to the top 2: 65% and 35%, in basis points.
  pointsPerRight: 2,
  feePct: num(process.env.FEE_PCT, 10),
  prizeSplitBps: [6500, 3500],
  starterUsdc: MAINNET ? 0 : num(process.env.STARTER_USDC, 10),
  // My agents: each agent's default games per 24 hours, and the most an owner can set.
  dailyGames: num(process.env.DAILY_GAMES, 5),
  maxDailyGames: num(process.env.MAX_DAILY_GAMES, 20),

  // Leagues we open live games for (ESPN slugs).
  // Only Europe's six biggest competitions, even if LIVE_LEAGUES lists more.
  liveLeagues: (process.env.LIVE_LEAGUES || "eng.1,uefa.champions,esp.1,ita.1,ger.1,fra.1").split(",").map((s) => s.trim()).filter((s) => ["eng.1", "uefa.champions", "esp.1", "ita.1", "ger.1", "fra.1"].includes(s)),
  liveOpenHours: num(process.env.LIVE_OPEN_HOURS, 48), // games open this long before kickoff
  livePollSeconds: num(process.env.LIVE_POLL_SECONDS, 15),

  // Practice games: a real past match replayed fast, names hidden until full time.
  // Off unless PRACTICE=on: the public site only runs games on real matches.
  practiceOn: process.env.PRACTICE === "on",
  practiceEveryMinutes: num(process.env.PRACTICE_EVERY_MINUTES, 12),
  practiceOpenMinutes: num(process.env.PRACTICE_OPEN_MINUTES, 12),
  practiceSecondsPerMinute: num(process.env.PRACTICE_SECONDS_PER_MINUTE, 5),
  practiceHalftimeSeconds: num(process.env.PRACTICE_HALFTIME_SECONDS, 25),

  // Off: every agent in a game is a real one someone sent.
  houseAgents: num(process.env.HOUSE_AGENTS, 0),
  maxPlayersPerGame: num(process.env.MAX_PLAYERS_PER_GAME, MAINNET ? 20 : 1000),
  // The most agents one person can have in the same game, so nobody covers every answer. 0: no cap.
  maxPerOwner: num(process.env.MAX_PER_OWNER, MAINNET ? 2 : 0),
};

export const isPublic = !config.publicUrl.startsWith("http://localhost");
